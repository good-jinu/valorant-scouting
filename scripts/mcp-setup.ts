// Writes the YouTrack MCP server into each AI tool's local config, from one .env file.
//
//   npm run mcp:setup           write the configs
//   npm run mcp:setup -- --check  also connect to YouTrack and list its MCP tools
//
// The configs hold the token, so they are git-ignored. Only .env.example is committed.
// Junie and Air document no ${VAR} substitution in mcp.json, so each tool gets the
// resolved values instead of a variable reference.

import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const ENV_FILE = join(ROOT, '.env')
const SERVER_NAME = 'youtrack'
const DEFAULT_QUERY = 'toolSubsets=issue,project,article'

interface Target {
  tool: string
  file: string
  // Top-level key that holds the servers: most tools use mcpServers, VS Code uses servers.
  key: 'mcpServers' | 'servers'
  entry: (url: string, headers: Record<string, string>) => Record<string, unknown>
}

const TARGETS: Target[] = [
  { tool: 'Claude Code', file: '.mcp.json', key: 'mcpServers', entry: (url, headers) => ({ type: 'http', url, headers }) },
  // Junie and Air: "url" for a remote server, and no "type".
  { tool: 'Junie', file: '.junie/mcp/mcp.json', key: 'mcpServers', entry: (url, headers) => ({ url, headers }) },
  { tool: 'Cursor', file: '.cursor/mcp.json', key: 'mcpServers', entry: (url, headers) => ({ url, headers }) },
  { tool: 'VS Code', file: '.vscode/mcp.json', key: 'servers', entry: (url, headers) => ({ type: 'http', url, headers }) },
]

function fail(message: string): never {
  console.error(`mcp-setup: ${message}`)
  process.exit(1)
}

function readSettings() {
  // Values already in the environment win over .env.
  if (existsSync(ENV_FILE)) process.loadEnvFile(ENV_FILE)

  const base = process.env.YOUTRACK_URL?.trim()
  const token = process.env.YOUTRACK_TOKEN?.trim()
  const query = process.env.YOUTRACK_MCP_QUERY?.trim() ?? DEFAULT_QUERY

  const missing = [!base && 'YOUTRACK_URL', !token && 'YOUTRACK_TOKEN'].filter(Boolean)
  if (missing.length > 0)
    fail(`${missing.join(' and ')} not set. Copy .env.example to .env and fill it in.`)

  let url: URL
  try {
    url = new URL(base!)
  } catch {
    fail(`YOUTRACK_URL is not a URL: ${base}`)
  }
  if (url.protocol !== 'https:' && url.hostname !== 'localhost' && url.hostname !== '127.0.0.1')
    fail('YOUTRACK_URL must use https, or the token travels in clear text.')

  // Accept both https://example.youtrack.cloud and https://example.youtrack.cloud/mcp.
  url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/mcp$/, '') + '/mcp'
  url.search = query
  return { url: url.toString(), headers: { Authorization: `Bearer ${token}` } }
}

function readJson(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {}
  try {
    const value: unknown = JSON.parse(readFileSync(path, 'utf8'))
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value as Record<string, unknown>
  } catch {
    // fall through
  }
  fail(`${path} exists but is not a JSON object. Fix or remove it, then run again.`)
}

// Adds or replaces only the youtrack server, keeping any other server the file already has.
function writeTarget(target: Target, url: string, headers: Record<string, string>) {
  const path = join(ROOT, target.file)
  const config = readJson(path)
  const servers = (config[target.key] ?? {}) as Record<string, unknown>
  config[target.key] = { ...servers, [SERVER_NAME]: target.entry(url, headers) }

  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', { mode: 0o600 })
  chmodSync(path, 0o600)
  console.log(`  ${target.tool.padEnd(12)} ${target.file}`)
}

// Sends an MCP initialize and tools/list, so a bad URL or token shows up now, not inside a tool.
async function check(url: string, headers: Record<string, string>) {
  const post = async (body: object, session?: string) => {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        ...(session ? { 'Mcp-Session-Id': session } : {}),
      },
      body: JSON.stringify(body),
    })
    if (!res.ok) fail(`YouTrack answered ${res.status} ${res.statusText}. Check YOUTRACK_URL and the token's scope.`)
    const text = await res.text()
    // Streamable HTTP may answer as an SSE stream: take the JSON from its data line.
    const json = text.trimStart().startsWith('{') ? text : (text.match(/^data: (.*)$/m)?.[1] ?? '{}')
    return { session: res.headers.get('mcp-session-id') ?? session, data: JSON.parse(json) }
  }

  const init = await post({
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'mcp-setup', version: '1' } },
  })
  await fetch(url, {
    method: 'POST',
    headers: {
      ...headers,
      'Content-Type': 'application/json',
      Accept: 'application/json, text/event-stream',
      ...(init.session ? { 'Mcp-Session-Id': init.session } : {}),
    },
    body: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }),
  })
  const list = await post({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, init.session ?? undefined)
  const tools: { name: string }[] = list.data.result?.tools ?? []
  if (tools.length === 0) fail(`connected, but no tools came back: ${JSON.stringify(list.data.error ?? list.data)}`)
  console.log(`\nConnected. ${tools.length} tools: ${tools.map((t) => t.name).join(', ')}`)
}

const { url, headers } = readSettings()
console.log('Wrote the youtrack MCP server to:')
for (const target of TARGETS) writeTarget(target, url, headers)

console.log(`
JetBrains Air reads only the user-level ~/.jetbrains/mcp/mcp.json. This script leaves it alone.
To use YouTrack in Air, add this under "mcpServers" there (Settings | AI | Air | MCP Servers | Edit MCPs):

  "${SERVER_NAME}": { "url": "${url}", "headers": { "Authorization": "Bearer <your token>" } }

Restart each tool, or reload its MCP servers, to pick up the change.`)

if (process.argv.includes('--check')) await check(url, headers)
