// valorant-scouting: one process for the API and the web app.
//
//   npm run dev    API + Vite dev server (HMR) on http://127.0.0.1:8787
//   npm start      API + the built app in dist/ on http://127.0.0.1:8787  (run npm run build first)
//
// Environment (read from .env when present):
//   DB_PATH      SQLite file (default: data/app.db)
//
// Data: data/analysis-bundle.json is loaded into the database at start when it changed.
//       Make it with `mise run publish-bundle` in cloud9-hackathon.
//   PORT         listen port (default: 8787)
//   HOST         bind address (default: 127.0.0.1; the container sets 0.0.0.0)

import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getRequestListener } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { Hono, type Context } from 'hono'
import { api } from './app.ts'
import { BUNDLE_FILE, loadBundleFromDisk } from './import.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const projectRoot = path.resolve(here, '..')
const DIST = path.relative(process.cwd(), path.join(projectRoot, 'dist'))
const PORT = Number(process.env.PORT ?? 8787)
const HOST = process.env.HOST ?? '127.0.0.1'
const dev = process.argv.includes('--dev')

const loaded = loadBundleFromDisk()
if (loaded.status === 'missing') console.log(`no ${BUNDLE_FILE}: starting without analysis data`)
else if (loaded.status === 'unchanged') console.log(`analysis data unchanged (import ${loaded.importId})`)
else if (loaded.status === 'imported') console.log(`imported ${loaded.artifactCount} artifacts (import ${loaded.importId})`)
else console.log(`analysis-bundle.json rejected, keeping current data:\n  - ${loaded.errors.join('\n  - ')}`)

const root = new Hono()
root.route('/', api)

const apiListener = getRequestListener(root.fetch)
let vite: import('vite').ViteDevServer | undefined

if (!dev) {
  // Built assets have a content hash in their name, so they never change. Everything else, index.html
  // above all, is checked on every visit; otherwise browsers keep showing the previous deployment.
  const onFound = (file: string, c: Context) => {
    c.header('Cache-Control', file.includes('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache')
  }
  root.use('/*', serveStatic({ root: DIST, onFound }))
  root.get('*', serveStatic({ path: path.join(DIST, 'index.html'), onFound }))
}

const server = http.createServer((req, res) => {
  const url = req.url ?? '/'
  if (dev && !url.startsWith('/api/')) {
    vite!.middlewares(req, res, () => {
      res.statusCode = 404
      res.end('not found')
    })
    return
  }
  apiListener(req, res)
})

if (dev) {
  const { createServer: createViteServer } = await import('vite')
  // Vite attaches its HMR socket to our server, so the app and the API share one port.
  vite = await createViteServer({
    appType: 'spa',
    server: { middlewareMode: true, hmr: { server } },
  })
}

server.listen(PORT, HOST, () => {
  console.log(`valorant-scouting on http://${HOST}:${PORT} (${dev ? 'dev' : 'production'})`)
})
