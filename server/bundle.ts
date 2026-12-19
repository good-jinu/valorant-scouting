// Checks an uploaded analysis bundle (written by cloud9-hackathon `mise run publish-bundle`)
// and turns it into the rows stored in `artifacts`.

export const SCHEMA_VERSION = 1
export const DATASET = 'analysis'

export const JSON_VIEWS = ['meta', 'overview', 'teams', 'economy', 'agents', 'loadouts', 'maps'] as const
export type JsonView = (typeof JSON_VIEWS)[number]

// VAL-12: optional views, present only when the exporter ships them.
// A missing optional view is an empty state, never a bundle error.
export const OPTIONAL_JSON_VIEWS = ['econ_scouting', 'buy_tactics', 'operator'] as const
export type OptionalJsonView = (typeof OPTIONAL_JSON_VIEWS)[number]

const MAP_NAME = /^[a-z]+$/
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

export interface Manifest {
  dataset: string
  schema_version: number
  produced_at: string
  source: string
  games: number
  rounds: number
  positions: number
}

export interface ArtifactRow {
  name: string
  contentType: string
  body: Buffer
}

export type ParsedBundle =
  | { ok: true; manifest: Manifest; artifacts: ArtifactRow[] }
  | { ok: false; errors: string[] }

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export function parseBundle(raw: unknown): ParsedBundle {
  const errors: string[] = []
  if (!isObject(raw)) return { ok: false, errors: ['the file must contain a JSON object'] }

  const m = raw.manifest
  if (!isObject(m)) {
    errors.push('manifest is missing')
  } else {
    if (m.dataset !== DATASET) errors.push(`manifest.dataset must be "${DATASET}"`)
    if (m.schema_version !== SCHEMA_VERSION)
      errors.push(`schema_version ${String(m.schema_version)} is not supported (expected ${SCHEMA_VERSION})`)
    for (const key of ['source', 'produced_at'] as const)
      if (typeof m[key] !== 'string') errors.push(`manifest.${key} must be a string`)
    for (const key of ['games', 'rounds', 'positions'] as const)
      if (!Number.isInteger(m[key])) errors.push(`manifest.${key} must be an integer`)
  }

  const views = isObject(raw.views) ? raw.views : undefined
  if (!views) errors.push('views is missing')
  for (const name of JSON_VIEWS) if (views && !isObject(views[name])) errors.push(`views.${name} is missing`)

  // Every map listed in maps.json needs position data and a radar image.
  const mapIndex = views && isObject(views.maps) && Array.isArray(views.maps.maps) ? views.maps.maps : []
  const maps: string[] = []
  for (const entry of mapIndex) {
    const name = isObject(entry) ? entry.map : undefined
    if (typeof name !== 'string' || !MAP_NAME.test(name)) {
      errors.push(`views.maps has an invalid map name: ${JSON.stringify(name)}`)
      continue
    }
    maps.push(name)
  }
  if (views && maps.length === 0) errors.push('views.maps lists no maps')

  const positions = isObject(raw.positions) ? raw.positions : undefined
  const radar = isObject(raw.radar) ? raw.radar : undefined
  if (!positions) errors.push('positions is missing')
  if (!radar) errors.push('radar is missing')

  const radarBytes = new Map<string, Buffer>()
  for (const map of maps) {
    if (positions && !isObject(positions[map])) errors.push(`positions.${map} is missing`)
    const encoded = radar?.[map]
    if (typeof encoded !== 'string') {
      errors.push(`radar.${map} is missing`)
      continue
    }
    const bytes = Buffer.from(encoded, 'base64')
    if (!bytes.subarray(0, 8).equals(PNG_SIGNATURE)) errors.push(`radar.${map} is not a PNG`)
    radarBytes.set(map, bytes)
  }

  if (errors.length > 0 || !isObject(raw.manifest) || !views || !positions) return { ok: false, errors }

  const json = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8')
  const artifacts: ArtifactRow[] = [
    ...JSON_VIEWS.map((name) => ({ name, contentType: 'application/json; charset=utf-8', body: json(views[name]) })),
    ...OPTIONAL_JSON_VIEWS.filter((name) => isObject(views[name])).map((name) => ({
      name,
      contentType: 'application/json; charset=utf-8',
      body: json(views[name]),
    })),
    ...maps.map((map) => ({
      name: `positions/${map}`,
      contentType: 'application/json; charset=utf-8',
      body: json(positions[map]),
    })),
    ...maps.map((map) => ({ name: `radar/${map}.png`, contentType: 'image/png', body: radarBytes.get(map)! })),
  ]

  return { ok: true, manifest: raw.manifest as unknown as Manifest, artifacts }
}
