import { and, eq } from 'drizzle-orm'
import { Hono } from 'hono'
import { compress } from 'hono/compress'
import type { Context } from 'hono'
import { DATASET, JSON_VIEWS, OPTIONAL_JSON_VIEWS, type OptionalJsonView } from './bundle.ts'
import { db } from './db/client.ts'
import { artifacts } from './db/schema.ts'
import { mockEnabled, mockView } from './mock.ts'
import { cached, openScoutingDb, scouting } from './scouting.ts'
import { scoutingViews } from './views.ts'

export const api = new Hono()
api.use('/api/*', compress())
api.route('/', scouting)

const MAP_NAME = /^[a-z]+$/

function sendArtifact(c: Context, name: string) {
  const row = db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.dataset, DATASET), eq(artifacts.name, name)))
    .get()
  if (!row) return c.json({ code: 'no_data', error: 'no analysis data loaded. Put analysis-bundle.json in data/ and restart.' }, 404)
  c.header('Cache-Control', 'no-cache')
  return c.body(new Uint8Array(row.body), 200, { 'Content-Type': row.contentType })
}

api.get('/api/health', (c) => c.json({ ok: true, dataset: DATASET, mock: mockEnabled() }))

api.get('/api/analysis/positions/:map', (c) => {
  const map = c.req.param('map')
  if (!MAP_NAME.test(map)) return c.json({ error: 'bad map name' }, 400)
  return sendArtifact(c, `positions/${map}`)
})

api.get('/api/analysis/:view', (c) => {
  const view = c.req.param('view')
  const optional = (OPTIONAL_JSON_VIEWS as readonly string[]).includes(view)
  if (!optional && !(JSON_VIEWS as readonly string[]).includes(view))
    return c.json({ error: `unknown view: ${view}` }, 404)
  const row = db
    .select()
    .from(artifacts)
    .where(and(eq(artifacts.dataset, DATASET), eq(artifacts.name, view)))
    .get()
  if (!row && optional) {
    // Not in the bundle: computed from scouting.db, else the labeled mock when SCOUT_MOCK=1, else an empty state.
    const db = openScoutingDb()
    if (db) {
      try { return c.json(cached(db, 'views', () => scoutingViews(db))[view as OptionalJsonView]) } finally { db.close() }
    }
    const mock = mockEnabled() ? mockView(view as OptionalJsonView) : undefined
    return c.json(mock ?? { empty: true, view })
  }
  return sendArtifact(c, view)
})

api.get('/api/radar/:file', (c) => {
  const match = /^([a-z]+)\.png$/.exec(c.req.param('file'))
  if (!match) return c.json({ error: 'bad radar name' }, 400)
  return sendArtifact(c, `radar/${match[1]}.png`)
})
