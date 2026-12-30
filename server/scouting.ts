import Database from 'better-sqlite3'
import { existsSync, statSync } from 'node:fs'
import path from 'node:path'
import { Hono } from 'hono'
import type { BriefSide } from '../src/api/brief-types.ts'
import { hasBriefData, matchBrief } from './brief.ts'
import { teamSetup } from './setup.ts'

const sides: readonly BriefSide[] = ['all', 'attacker', 'defender']
const NO_DATA = { code: 'no_data', error: 'Scouting data not found. Run pipeline/ingest.py and pipeline/details.py first; see pipeline/README.md.' }

// Rounds per team and map, most covered first, so the UI only offers selections that have data.
export function scoutingOptions(db: Database.Database) {
  return {
    ...db.prepare(`
      SELECT date(MAX(date)) AS latestMatchDate, date(MAX(date), '-90 days') AS last90Since FROM series_info
    `).get() as { latestMatchDate: string | null; last90Since: string | null },
    teams: db.prepare(`
      SELECT r.team AS id, COALESCE(t.name, r.team) AS name, COUNT(*) AS rounds,
        COALESCE(t.name, r.team) LIKE 'Cloud9%' AS cloud9,
        (SELECT MAX(s.date) FROM rounds x JOIN rounds o ON o.series = x.series AND o.team <> x.team
          JOIN teams ot ON ot.id = o.team AND ot.name LIKE 'Cloud9%' JOIN series_info s ON s.series = x.series
          WHERE x.team = r.team) AS metCloud9
      FROM rounds r LEFT JOIN teams t ON t.id = r.team GROUP BY r.team ORDER BY name, id
    `).all() as { id: string; name: string; rounds: number; cloud9: number; metCloud9: string | null }[],
    coverage: db.prepare(`
      SELECT r.team, r.map, COUNT(*) AS rounds, SUM(s.low_rate) AS lowRate,
        SUM(r.side = 'defender' AND s.low_rate = 0 AND EXISTS (SELECT 1 FROM loadouts l WHERE l.series = r.series
          AND l.game = r.game AND l.round = r.round AND l.team = r.team AND l.has_op = 1)) AS opRounds
      FROM rounds r JOIN series_info s USING (series) GROUP BY r.team, r.map ORDER BY rounds DESC, r.team, r.map
    `).all() as { team: string; map: string; rounds: number; lowRate: number; opRounds: number }[],
  }
}

export const scouting = new Hono()

export function openScoutingDb() {
  const filename = path.resolve(process.env.SCOUTING_DB_PATH ?? 'data/scouting.db')
  if (!existsSync(filename)) return null
  const db = new Database(filename, { readonly: true, fileMustExist: true })
  if (hasBriefData(db)) return db
  db.close()
  return null
}

// The database is read-only while the server runs, so results are kept per file version.
const cache = new Map<string, unknown>()
export function cached<T>(db: Database.Database, name: string, build: () => T): T {
  const key = `${db.name}:${statSync(db.name).mtimeMs}:${name}`
  if (!cache.has(key)) {
    if (cache.size >= 200) cache.delete(cache.keys().next().value!)
    cache.set(key, build())
  }
  return cache.get(key) as T
}

scouting.get('/api/scouting/options', (c) => {
  const db = openScoutingDb()
  if (!db) return c.json(NO_DATA, 503)
  try { return c.json(cached(db, 'options', () => scoutingOptions(db))) } finally { db.close() }
})

const SINCE = /^(\d{4}-\d{2}-\d{2})?$/
const lowRateOf = (v = '') => ({ 0: false, 1: true } as Record<string, boolean>)[v] ?? 'auto'

scouting.get('/api/scouting/setup', (c) => {
  const team = c.req.query('team')?.trim()
  const map = c.req.query('map')?.trim()
  const since = c.req.query('since') ?? ''
  if (!team || !map || !SINCE.test(since)) return c.json({ error: 'team, map and an optional YYYY-MM-DD since are required' }, 400)
  const lowRate = lowRateOf(c.req.query('lowRate'))
  const db = openScoutingDb()
  if (!db) return c.json(NO_DATA, 503)
  try {
    return c.json(cached(db, ['setup', team, map, since, lowRate].join('|'), () => teamSetup(db, team, map, lowRate, since)))
  } finally { db.close() }
})

scouting.get('/api/scouting/brief', (c) => {
  const team = c.req.query('team')?.trim()
  const map = c.req.query('map')?.trim()
  const side = c.req.query('side') ?? 'defender'
  const since = c.req.query('since') ?? ''
  if (!team || !map || !sides.includes(side as BriefSide) || !SINCE.test(since))
    return c.json({ error: 'team, map, a valid side and an optional YYYY-MM-DD since are required' }, 400)
  const lowRate = lowRateOf(c.req.query('lowRate'))
  const db = openScoutingDb()
  if (!db) return c.json(NO_DATA, 503)
  try {
    return c.json(cached(db, ['brief', team, map, side, since, lowRate].join('|'), () => matchBrief(db, team, map, side as BriefSide, lowRate, since)))
  } finally { db.close() }
})
