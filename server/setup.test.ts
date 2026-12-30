import assert from 'node:assert/strict'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { scouting } from './scouting.ts'
import { middle } from './brief.ts'
import { teamSetup } from './setup.ts'

// Synthetic: team "a" defends lotus. 20 old rounds with Cypher, then `recent` new ones with Killjoy.
function fixture(recent: number, lowRate = 0) {
  const db = new Database(':memory:')
  db.exec(`
    CREATE TABLE teams(id TEXT, name TEXT);
    CREATE TABLE rounds(series TEXT, game TEXT, round INTEGER, team TEXT, map TEXT, side TEXT);
    CREATE TABLE casts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, ability TEXT, x REAL, y REAL, zone TEXT);
    CREATE TABLE series_info(series TEXT, event TEXT, date TEXT, low_rate INTEGER);
    CREATE TABLE team_rounds(series TEXT, game TEXT, round INTEGER, team TEXT, won INTEGER);
    CREATE TABLE loadouts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT);
    INSERT INTO teams VALUES ('a', 'Alpha'), ('b', 'Beta');
    INSERT INTO series_info VALUES ('old', 'Old', '2025-01-01', 0), ('new', 'New', '2026-01-01', ${lowRate});
  `)
  const run = (table: string, ...v: unknown[]) => db.prepare(`INSERT INTO ${table} VALUES (${v.map(() => '?').join(',')})`).run(...v)
  for (const [s, count, agent, ability] of [['old', 20, 'cypher', 'trapwire'], ['new', recent, 'killjoy', 'alarmbot']] as const) {
    for (let n = 1; n <= count; n++) {
      run('rounds', s, 'g', n, 'a', 'lotus', 'defender')
      run('rounds', s, 'g', n, 'b', 'lotus', 'attacker')
      run('team_rounds', s, 'g', n, 'a', 1)
      run('loadouts', s, 'g', n, 'a', 'P1', agent)
      // Two charges in one round, plus casts that must not become spots.
      if (n % 2) for (const x of [0.2, 0.3]) run('casts', s, 'g', n, 'a', 'P1', agent, ability, x, 0.4, 'A Main')
      run('casts', s, 'g', n, 'a', 'P1', agent, ability, 0.9, 0.9, 'Defender Side Spawn')
      run('casts', s, 'g', n, 'a', 'P1', agent, 'lockdown', 0.5, 0.5, 'B Site')
      if (n === 1) run('casts', s, 'g', n, 'a', 'P1', agent, ability, 0.6, 0.6, 'C Site')
    }
  }
  return db
}

test('the setup counts rounds in the last 90 days and drops agents no longer played', () => {
  const { defender, attacker } = teamSetup(fixture(12), 'a', 'lotus')
  assert.equal(defender.status, 'current')
  assert.equal(defender.rounds, 12)
  assert.deepEqual(defender.agents, [{ agent: 'killjoy', rounds: 12 }])
  assert.deepEqual(defender.dropped, ['cypher'])
  assert.deepEqual(defender.spots.map((s) => [s.ability, s.zone, s.tally]), [['alarmbot', 'A Main', { k: 6, n: 12 }]])
  // The pin is a real cast, and every listed round shows the habit.
  assert.ok([0.2, 0.3].includes(defender.spots[0].x) && defender.spots[0].y === 0.4)
  assert.ok(defender.spots[0].refs.length === 6 && defender.spots[0].refs.every((r) => r.round % 2 === 1 && r.event === 'New'))
  assert.equal(attacker.status, null)
})

test('too few recent rounds fall back to the whole period, marked as old', () => {
  const db = fixture(9)
  const { defender } = teamSetup(db, 'a', 'lotus')
  assert.equal(defender.status, 'old')
  assert.equal(defender.rounds, 29)
  assert.deepEqual([defender.from, defender.to, defender.dropped], ['2025-01-01', '2026-01-01', []])
  // Nine rounds with Killjoy are too few for a share.
  assert.deepEqual([...new Set(defender.spots.map((s) => s.agent))], ['cypher'])
  // An explicit 90-day period never falls back.
  assert.equal(teamSetup(db, 'a', 'lotus', 'auto', '2025-12-01').defender.rounds, 9)
})

test('1 Hz rounds are left out unless asked for', () => {
  const db = fixture(12, 1)
  assert.deepEqual([teamSetup(db, 'a', 'lotus').defender.status, teamSetup(db, 'a', 'lotus').defender.rounds], ['old', 20])
  assert.equal(teamSetup(db, 'a', 'lotus').defender.leftOut, 12)
  assert.equal(teamSetup(db, 'a', 'lotus', true).defender.status, 'current')
  assert.equal(teamSetup(db, 'a', 'lotus', true).defender.leftOut, 0)
})

test('invalid setup parameters are rejected', async () => {
  for (const q of ['map=lotus', 'team=a', 'team=a&map=lotus&since=yesterday'])
    assert.equal((await scouting.request(`/api/scouting/setup?${q}`)).status, 400)
})

test('the marker of a group is a real cast, even when the group has two halves', () => {
  const casts = [[0.1, 0.1], [0.1, 0.12], [0.9, 0.9], [0.9, 0.88], [0.12, 0.1]].map(([x, y]) => ({ x, y }))
  assert.ok(casts.includes(middle(casts)))
  assert.ok(middle(casts).x < 0.2)
})
