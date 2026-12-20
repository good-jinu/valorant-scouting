import Database from 'better-sqlite3'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { Hono } from 'hono'

const BINS = 32
const sides = ['all', 'attacker', 'defender'] as const

export function scoutingOptions(db: Database.Database) {
  return {
    teams: db.prepare('SELECT DISTINCT r.team AS id, COALESCE(t.name, r.team) AS name FROM rounds r LEFT JOIN teams t ON t.id = r.team ORDER BY name, id').all() as { id: string; name: string }[],
    maps: (db.prepare('SELECT DISTINCT map FROM rounds ORDER BY map').all() as { map: string }[]).map((r) => r.map),
  }
}

export function scoutingReport(db: Database.Database, team: string, map: string, side: string) {
  const where = "r.team = @team AND r.map = @map AND (@side = 'all' OR r.side = @side)"
  const params = { team, map, side }
  const totals = db.prepare(`SELECT COUNT(*) AS rounds, COUNT(DISTINCT r.series || ':' || r.game) AS matches FROM rounds r WHERE ${where}`).get(params) as { rounds: number; matches: number }
  const rows = db.prepare(`
    SELECT c.ability, c.player, c.agent,
      CAST(c.x * ${BINS} AS INTEGER) AS cellX, CAST(c.y * ${BINS} AS INTEGER) AS cellY,
      COUNT(*) AS casts, COUNT(DISTINCT r.series || ':' || r.game || ':' || r.round) AS rounds,
      COUNT(DISTINCT r.series || ':' || r.game) AS matches
    FROM rounds r JOIN casts c ON c.series = r.series AND c.game = r.game AND c.round = r.round AND c.team = r.team
    WHERE ${where} AND c.x >= 0 AND c.x < 1 AND c.y >= 0 AND c.y < 1
      AND ((lower(c.agent) = 'cypher' AND lower(c.ability) = 'trapwire')
        OR (lower(c.agent) = 'killjoy' AND lower(c.ability) = 'alarmbot')
        OR (lower(c.agent) = 'chamber' AND lower(c.ability) = 'trademark')
        OR (lower(c.agent) = 'vyse' AND lower(c.ability) = 'shear'))
    GROUP BY c.ability, c.player, c.agent, cellX, cellY
    ORDER BY rounds DESC, casts DESC, c.ability, c.player, cellY, cellX LIMIT 20
  `).all(params) as { ability: string; player: string; agent: string; cellX: number; cellY: number; casts: number; rounds: number; matches: number }[]
  return {
    team, map, side, ...totals,
    insights: rows.map((row) => {
      const grid = Array.from({ length: BINS }, () => Array<number>(BINS).fill(0))
      grid[row.cellY][row.cellX] = row.casts
      return { ...row, grid }
    }),
  }
}

export const scouting = new Hono()

function openScoutingDb() {
  const filename = path.resolve(process.env.SCOUTING_DB_PATH ?? 'data/scouting.db')
  if (!existsSync(filename)) return null
  return new Database(filename, { readonly: true, fileMustExist: true })
}

scouting.get('/api/scouting/options', (c) => {
  const db = openScoutingDb()
  if (!db) return c.json({ code: 'no_data', error: 'Scouting data not found. Run the ingestion pipeline first; see pipeline/README.md.' }, 503)
  try { return c.json(scoutingOptions(db)) } finally { db.close() }
})

scouting.get('/api/scouting/report', (c) => {
  const team = c.req.query('team')?.trim()
  const map = c.req.query('map')?.trim()
  const side = c.req.query('side') ?? 'all'
  if (!team || !map || !sides.includes(side as typeof sides[number])) return c.json({ error: 'team, map and a valid side are required' }, 400)
  const db = openScoutingDb()
  if (!db) return c.json({ code: 'no_data', error: 'Scouting data not found. Run the ingestion pipeline first; see pipeline/README.md.' }, 503)
  try { return c.json(scoutingReport(db, team, map, side)) } finally { db.close() }
})