import assert from 'node:assert/strict'
import { test } from 'node:test'
import Database from 'better-sqlite3'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { buyType, matchBrief, withBuyType } from './brief.ts'
import { scouting, scoutingOptions } from './scouting.ts'
import { scoutingViews } from './views.ts'

// Synthetic rounds only: team "a" against "b" on lotus. Odd facts are listed where they are made.
function fixture(filename = ':memory:') {
  const db = new Database(filename)
  db.exec(`
    CREATE TABLE teams(id TEXT, name TEXT);
    CREATE TABLE rounds(series TEXT, game TEXT, round INTEGER, team TEXT, map TEXT, side TEXT);
    CREATE TABLE casts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, ability TEXT, x REAL, y REAL, zone TEXT);
    CREATE TABLE series_info(series TEXT, event TEXT, date TEXT, low_rate INTEGER);
    CREATE TABLE spawns(map TEXT, ax REAL, ay REAL, dx REAL, dy REAL);
    CREATE TABLE team_rounds(series TEXT, game TEXT, round INTEGER, team TEXT, won INTEGER, start_money INTEGER, end_money INTEGER, loadout INTEGER, util_uses INTEGER, util_pre_plant INTEGER, full_kits INTEGER, armed INTEGER, banks TEXT);
    CREATE TABLE loadouts(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, primary_weapon TEXT, sidearm TEXT, shield TEXT, has_op INTEGER, carried_op INTEGER, died INTEGER);
    CREATE TABLE kills(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, weapon TEXT, t REAL, x REAL, y REAL, zone TEXT, victim_team TEXT, victim TEXT, victim_agent TEXT, victim_had_op INTEGER, vx REAL, vy REAL, victim_zone TEXT);
    CREATE TABLE op_hits(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, agent TEXT, t REAL, x REAL, y REAL, zone TEXT);
    CREATE TABLE plants(series TEXT, game TEXT, round INTEGER, team TEXT, player TEXT, t REAL, site TEXT);
    INSERT INTO teams VALUES ('a', 'Alpha'), ('b', 'Cloud9 Test');
    INSERT INTO series_info VALUES ('s1', 'Event', '2026-02-01', 0), ('s2', 'Old event', '2025-02-01', 1);
    INSERT INTO spawns VALUES ('lotus', 0.5, 1, 0.5, 0);
  `)
  const run = (table: string, ...v: unknown[]) => db.prepare(`INSERT INTO ${table} VALUES (${v.map(() => '?').join(',')})`).run(...v)
  // s1: rounds 1-12 on defense at full rate. s2: rounds 1-4 on defense at 1 Hz.
  for (const [s, count] of [['s1', 12], ['s2', 4]] as const) for (let n = 1; n <= count; n++) {
    run('rounds', s, 'g', n, 'a', 'lotus', 'defender')
    run('rounds', s, 'g', n, 'b', 'lotus', 'attacker')
    const won = Number(n % 2 === 0)
    run('team_rounds', s, 'g', n, 'a', won, 20_000, 1_000, n === 1 ? 4_000 : 22_000, 5, 3, 5, 5, '[0,0,0,0,0]')
    run('team_rounds', s, 'g', n, 'b', 1 - won, 20_000, 1_000, 22_000, 5, 3, 5, 5, '[0,0,0,0,0]')
    // P1 holds the Operator from round 2; P2 takes over in round 12.
    run('loadouts', s, 'g', n, 'a', 'P1', 'cypher', 'operator', 'ghost', 'heavyshield', Number(n > 1 && n < 12), 0, Number(n === 3))
    run('loadouts', s, 'g', n, 'a', 'P2', 'jett', null, 'classic', 'lightshield', Number(n === 12), 0, 0)
    if (n > 1) run('op_hits', s, 'g', n, 'a', 'P1', 'cypher', n * 5, 0.5, n < 11 ? 0.2 : 0.9, n < 11 ? 'A Site' : 'A Main')
    if (n <= 9) for (const x of [0.1, 0.1]) run('casts', s, 'g', n, 'a', 'P1', 'cypher', 'trapwire', x, 0.2, 'A Main')
  }
  run('kills', 's1', 'g', 3, 'b', 'X', 'sova', 'vandal', 15, 0, 0, 'Mid', 'a', 'P1', 'cypher', 1, 0, 0, 'A Site')
  run('kills', 's1', 'g', 4, 'a', 'P1', 'cypher', 'operator', 20, 0.5, 0.2, 'A Site', 'b', 'X', 'sova', 0, 0, 0, 'Mid')
  run('plants', 's1', 'g', 5, 'b', 'X', 30, 'A')
  return db
}

test('the brief counts rounds, not casts, and keeps 1 Hz series out of positions only', () => {
  const db = fixture()
  try {
    const brief = matchBrief(db, 'a', 'lotus', 'defender')
    assert.equal(brief.sample.rounds, 16)
    assert.equal(brief.sample.positionRounds, 12)
    assert.equal(brief.sample.lowRateRounds, 4)
    // Possession uses every non-pistol round (11 + 3); hits use the 11 full-rate ones.
    assert.deepEqual(brief.operator.presence, { k: 14, n: 14 })
    assert.deepEqual(brief.operator.buckets.reduce((x, y) => x + y, 0), 11)
    assert.deepEqual(brief.operator.forward, { k: 2, n: 11 })
    assert.equal(brief.operator.zones[0].zone, 'A Site')
    // Two charges per round in the same zone count as one round, over rounds with the agent.
    assert.equal(brief.utility[0].casts, 18)
    assert.equal(brief.utility[0].zones[0].rounds, 9)
    assert.equal(brief.utility[0].agentRounds, 12)
    // The habit carries its place, for the maps above it.
    assert.deepEqual(brief.insights.find((i) => i.id === 'util-cypher-trapwire')?.spot,
      { agent: 'cypher', ability: 'trapwire', zone: 'A Main', at: [{ side: 'defender', x: 0.1, y: 0.2 }] })
    assert.equal(matchBrief(db, 'a', 'lotus', 'defender', true).sample.positionRounds, 16)
    assert.equal(matchBrief(db, 'a', 'lotus', 'defender', false, '2026-01-01').sample.rounds, 12)
  } finally { db.close() }
})

test('Operator holder, hand-over and early-death counts', () => {
  const db = fixture()
  try {
    const { operator } = matchBrief(db, 'a', 'lotus', 'defender', false, '2026-01-01')
    assert.deepEqual(operator.holders.map((h) => [h.player, h.rounds]), [['P1', 10], ['P2', 1]])
    assert.deepEqual(operator.shifts, { k: 1, n: 10 })
    assert.deepEqual(operator.winHolderDiedEarly, { k: 0, n: 1 })
    assert.deepEqual(operator.winOtherwise, { k: 6, n: 10 })
  } finally { db.close() }
})

test('every insight has evidence, and thin samples produce none', () => {
  const db = fixture()
  try {
    const brief = matchBrief(db, 'a', 'lotus', 'defender')
    assert.ok(brief.insights.some((i) => i.id === 'op-zone'))
    for (const i of brief.insights) {
      assert.ok(i.tally.n >= 10 && i.tally.k <= i.tally.n, i.id)
      assert.ok(['op-depth', 'op-time'].includes(i.id) || i.rounds.length > 0, i.id)
    }
    const empty = matchBrief(db, 'a', 'haven', 'attacker')
    assert.equal(empty.sample.rounds, 0)
    assert.ok(empty.insights.every((i) => i.unit.includes('all maps')))
    assert.deepEqual(empty.answers, [])
  } finally { db.close() }
})

test('trap advice fits the side the opponent plays, and never points at a spawn', () => {
  const db = fixture()
  try {
    const advice = (side: 'attacker' | 'defender' | 'all') => matchBrief(db, 'a', 'lotus', side).answers.find((a) => a.id === 'clear-cypher')?.text
    assert.match(advice('defender')!, /find the Trapwire around A Main with an Initiator's drone\. Break it/)
    assert.equal(advice('all'), undefined)
    db.exec("UPDATE rounds SET side = CASE team WHEN 'a' THEN 'attacker' ELSE 'defender' END")
    assert.match(advice('attacker')!, /Before flanking through A Main, break Cypher's Trapwire/)
    // Only devices known to break get that advice.
    db.exec("UPDATE casts SET ability = 'razorvine'")
    assert.match(advice('attacker')!, /Check for Cypher's Razorvine around A Main before flanking/)
    db.exec("UPDATE casts SET zone = 'Attacker Side Spawn'")
    assert.equal(advice('attacker'), undefined)
  } finally { db.close() }
})

test('Operator advice is tied to full buys and offers another site only on defense', () => {
  const db = fixture()
  try {
    const advice = (side: 'attacker' | 'defender') => matchBrief(db, 'a', 'lotus', side).answers.find((a) => a.id === 'op-buy')
    assert.equal(advice('defender'), undefined)
    // Ten eco rounds without an Operator give the full buys something to compare with.
    db.exec(`
      WITH RECURSIVE n(i) AS (SELECT 13 UNION ALL SELECT i + 1 FROM n WHERE i < 24)
      INSERT INTO rounds SELECT 's1', 'g', i, t.id, 'lotus', CASE t.id WHEN 'a' THEN 'defender' ELSE 'attacker' END FROM n, teams t;
      WITH RECURSIVE n(i) AS (SELECT 13 UNION ALL SELECT i + 1 FROM n WHERE i < 24)
      INSERT INTO team_rounds SELECT 's1', 'g', i, t.id, 0, 9000, 8000, 1000, 0, 0, 0, 0, '[0,0,0,0,0]' FROM n, teams t;
    `)
    assert.match(advice('defender')!.text, /spend utility on the Operator: .* Or attack the site it is not on\.$/)
    const order = () => matchBrief(db, 'a', 'lotus', 'defender').answers.map((a) => a.id).filter((id) => ['clear-cypher', 'op-buy'].includes(id))
    assert.deepEqual(order(), ['clear-cypher', 'op-buy'])
    db.exec("UPDATE rounds SET side = CASE team WHEN 'a' THEN 'attacker' ELSE 'defender' END")
    assert.match(advice('attacker')!.text, /swing with two or more\.$/)
    db.exec("UPDATE rounds SET side = CASE team WHEN 'a' THEN 'defender' ELSE 'attacker' END")
    addNewerGame(db) // Neither Cypher nor an Operator in the last 90 days: both suggestions go.
    assert.deepEqual(order(), [])
  } finally { db.close() }
})

// A newer game in which Cypher is not played and nobody holds an Operator.
function addNewerGame(db: ReturnType<typeof fixture>) {
  db.exec("INSERT INTO series_info VALUES ('s3', 'New event', '2026-08-01', 0)")
  for (let n = 1; n <= 12; n++) {
    db.prepare("INSERT INTO rounds VALUES ('s3','g',?,'a','lotus','defender'), ('s3','g',?,'b','lotus','attacker')").run(n, n)
    db.prepare("INSERT INTO team_rounds VALUES ('s3','g',?,'a',1,20000,1000,22000,5,3,5,5,'[0,0,0,0,0]'), ('s3','g',?,'b',0,20000,1000,22000,5,3,5,5,'[0,0,0,0,0]')").run(n, n)
    db.prepare("INSERT INTO loadouts VALUES ('s3','g',?,'a','P3','sova',NULL,'classic',NULL,0,0,0)").run(n)
  }
}

test('habits report when they were last seen and what the last 90 days show', () => {
  const db = fixture()
  try {
    const history = (id: string, since = '') => matchBrief(db, 'a', 'lotus', 'defender', false, since).insights.find((i) => i.id === id)!.history
    assert.deepEqual(history('util-cypher-trapwire'), { lastSeen: '2026-02-01', recent: { k: 9, n: 12 }, trend: null })

    addNewerGame(db)
    assert.deepEqual(history('util-cypher-trapwire'), { lastSeen: '2026-02-01', recent: { k: 0, n: 0 }, trend: 'absent' })
    assert.deepEqual(history('op-presence'), { lastSeen: '2026-02-01', recent: { k: 0, n: 11 }, trend: 'changed' })

    // What the last 90 days had no rounds for comes last.
    const brief = matchBrief(db, 'a', 'lotus', 'defender')
    const absent = brief.insights.map((i) => i.history.trend === 'absent')
    assert.ok(absent.includes(true) && absent.includes(false))
    assert.deepEqual(absent, [...absent].sort((a, b) => Number(a) - Number(b)))

    // When the newest matches belong to other teams there is nothing recent to compare with.
    db.exec("INSERT INTO series_info VALUES ('s4', 'Other teams', '2027-06-01', 0)")
    assert.deepEqual(history('op-presence'), { lastSeen: '2026-02-01', recent: null, trend: null })
    assert.equal(matchBrief(db, 'a', 'lotus', 'defender').sample.recentRounds, 0)
  } finally { db.close() }
})

test('the page leads with a current habit that other teams do not share, and its answer', () => {
  const db = fixture()
  try {
    // Another team plays Cypher in 12 rounds and uses the same spot in 3 of them.
    db.exec("INSERT INTO teams VALUES ('c', 'Charlie')")
    for (let n = 1; n <= 12; n++) {
      db.prepare("INSERT INTO rounds VALUES ('s1','h',?,'c','lotus','defender')").run(n)
      db.prepare("INSERT INTO loadouts VALUES ('s1','h',?,'c','P9','cypher',NULL,'classic',NULL,1,0,0)").run(n)
      if (n <= 3) db.prepare("INSERT INTO casts VALUES ('s1','h',?,'c','P9','cypher','trapwire',0.1,0.2,'A Main')").run(n)
    }
    const brief = (since = '') => matchBrief(db, 'a', 'lotus', 'defender', false, since)
    const { lead, insights } = brief()
    assert.deepEqual(insights.find((i) => i.id === 'util-cypher-trapwire')!.baseline, { k: 3, n: 12 })
    // The Operator is in every round too, but every other team also has it, so it does not lead.
    assert.deepEqual(insights.find((i) => i.id === 'op-presence')!.tally, { k: 14, n: 14 })
    assert.deepEqual(lead, { insight: 'util-cypher-trapwire', answer: 'clear-cypher', status: 'current', tally: { k: 9, n: 12 } })
    // Inside the last 90 days every round is recent.
    db.exec("UPDATE series_info SET date = '2026-01-30' WHERE series = 's1'")
    assert.equal(brief('2026-01-01').lead!.status, 'current')

    // Once the habit stops, it no longer leads and its answer is gone.
    addNewerGame(db)
    const later = brief()
    assert.notEqual(later.lead?.insight, 'util-cypher-trapwire')
    assert.ok(later.answers.every((a) => a.habit !== 'util-cypher-trapwire'))

    // With no recent rounds at all it can lead again, marked as old and counted over the whole period.
    db.exec("DELETE FROM rounds WHERE series = 's3'; UPDATE series_info SET date = '2027-06-01' WHERE series = 's3'")
    assert.deepEqual(brief().lead, { insight: 'util-cypher-trapwire', answer: 'clear-cypher', status: 'old', tally: { k: 9, n: 12 } })
    assert.equal(matchBrief(db, 'a', 'haven', 'attacker').lead?.answer ?? null, null)
  } finally { db.close() }
})

test('1 Hz rounds fill in only when full-rate rounds are too few', () => {
  const db = fixture()
  try {
    assert.equal(matchBrief(db, 'a', 'lotus', 'defender').sample.includesLowRate, false)
    db.exec("UPDATE series_info SET low_rate = 1")
    const auto = matchBrief(db, 'a', 'lotus', 'defender')
    assert.deepEqual([auto.sample.includesLowRate, auto.sample.positionRounds], [true, 16])
    assert.ok(auto.utility.length > 0)
    assert.equal(matchBrief(db, 'a', 'lotus', 'defender', false).sample.positionRounds, 0)
  } finally { db.close() }
})

test('contract views are computed with n and low-sample flags', () => {
  const db = fixture()
  try {
    // 16 rounds is under the 20-round listing threshold.
    assert.equal(scoutingViews(db).operator.rows.length, 0)
    for (let n = 13; n <= 17; n++) {
      db.prepare("INSERT INTO rounds VALUES ('s1','g',?,'a','lotus','defender')").run(n)
      db.prepare("INSERT INTO team_rounds VALUES ('s1','g',?,'a',1,20000,1000,3000,5,3,0,0,'[0,0,0,0,0]')").run(n)
    }
    const { operator, econ_scouting } = scoutingViews(db)
    const full = operator.rows.find((r) => r.buy_type === 'full')!
    assert.equal(full.n, 14)
    assert.equal(full.operator_round_rate, 1)
    assert.equal(full.kill_positions.length, 1)
    assert.equal(operator.rows.find((r) => r.buy_type === 'eco')!.low_sample, true)
    assert.equal(econ_scouting.rows.filter((r) => r.buy_type === 'full').reduce((n, r) => n + r.n, 0), 14)
  } finally { db.close() }
})

test('retention follows the next buy phase, pistol spend is per player, unknown sites stay plants', () => {
  const db = fixture()
  try {
    // Attack side of the fixture is team b; make it 24 rounds so rounds 12 and 24 are both present.
    db.exec("INSERT INTO teams VALUES ('d', 'Delta')")
    for (let n = 1; n <= 25; n++) {
      db.prepare("INSERT INTO rounds VALUES ('s1','h',?,'d','bind','attacker')").run(n)
      db.prepare("INSERT INTO team_rounds VALUES ('s1','h',?,'d',?,20000,1000,22000,5,3,5,5,'[0,0,0,0,0]')").run(n, Number(n === 1))
      // The holder dies every round; a teammate brings the Operator into rounds 5, 13 and 25.
      db.prepare("INSERT INTO loadouts VALUES ('s1','h',?,'d','P1','jett','operator','sheriff','lightshield',?,0,1)").run(n, Number([2, 4, 6, 12, 24].includes(n)))
      db.prepare("INSERT INTO loadouts VALUES ('s1','h',?,'d','P2','sova',NULL,'classic',NULL,0,?,0)").run(n, Number([5, 13, 25].includes(n)))
    }
    db.exec("INSERT INTO plants VALUES ('s1','h',3,'d',NULL,30,NULL), ('s1','h',4,'d','P2',20,'B')")
    const { operator, econ_scouting, buy_tactics } = scoutingViews(db)
    const mine = <T extends { team: string }>(rows: T[]) => rows.filter((r) => r.team === 'Delta')
    const [op] = mine(operator.rows)
    // 25 rounds less two pistols, overtime and the Bonus round 2.
    assert.equal(op.n, 21)
    assert.deepEqual([op.next_round.kept.n, op.next_round.lost.n], [1, 1])
    assert.equal(op.operator_survival_rate, 0.5)
    assert.deepEqual(op.next_round.kept.buys, { full: 1 })
    const [pistol] = mine(econ_scouting.pistol)
    assert.deepEqual([pistol.avg_weapon_spend, pistol.avg_shield_spend, pistol.sheriff_rate], [400, 200, 0.5])
    assert.equal(mine(econ_scouting.rows).find((r) => r.site === 'none')!.plant_rate, 1 / 20)
    assert.equal(mine(buy_tactics.rows)[0].evidence.plant_rate, 2 / 21)
  } finally { db.close() }
})

test('buy types come from what five players hold, then from the next full buy', () => {
  const buy = (round: number, full_kits: number, armed: number, bank: number, losses = 0, wonPistol?: boolean) =>
    buyType({ round, full_kits, armed, banks: JSON.stringify(Array(5).fill(bank)) }, losses, wonPistol)
  assert.deepEqual([buy(13, 5, 5, 0), buy(25, 5, 5, 0), buy(2, 0, 5, 0, 1), buy(2, 0, 5, 0, 0, true), buy(2, 0, 5, 0, 1, false)],
    ['Pistol', 'Overtime', 'Unknown', 'Bonus', 'Force'])
  assert.deepEqual([buy(3, 4, 5, 0), buy(3, 3, 5, 0), buy(3, 0, 3, 0), buy(3, 0, 2, 0)], ['Full', 'Force', 'Force', 'Eco'])
  // 1,900 + 2,000 pays for the next full kit; a longer losing streak needs less in the bank.
  assert.deepEqual([buy(3, 0, 5, 1_999), buy(3, 0, 5, 2_000), buy(3, 0, 5, 1_500, 1), buy(3, 0, 5, 1_000, 2), buy(12, 0, 5, 9_000)],
    ['Force', 'Half', 'Half', 'Half', 'Force'])
  // Four players who can rebuy are enough, three are not.
  assert.equal(buyType({ round: 3, full_kits: 0, armed: 5, banks: '[0,2000,2000,2000,2000]' }, 0), 'Half')
  assert.equal(buyType({ round: 3, full_kits: 0, armed: 5, banks: '[0,0,2000,2000,2000]' }, 0), 'Force')
  assert.equal(buyType({ round: 3, full_kits: null, armed: null, banks: null }, 0), 'Unknown')
})

test('the loss streak behind Half and Force restarts at the half', () => {
  const rows = Array.from({ length: 16 }, (_, i) => ({ series: 's', game: 'g', team: 'a', round: i + 1, won: 0, full_kits: 0, armed: 5, banks: '[1500,1500,1500,1500,1500]' }))
  const typed = withBuyType(rows)
  assert.deepEqual([typed[1].buy, typed[10].buy, typed[11].buy, typed[13].buy], ['Half', 'Half', 'Force', 'Half'])
  // A win resets the income to 1,900, so 1,500 in the bank no longer reaches 3,900.
  rows[4].won = 1
  assert.deepEqual([withBuyType(rows)[5].buy, withBuyType(rows)[6].buy], ['Force', 'Half'])
})

test('options flag Cloud9 teams and the opponents they met', () => {
  const db = fixture()
  try {
    const { teams, coverage } = scoutingOptions(db)
    assert.deepEqual(teams.map((t) => [t.name, t.cloud9, t.metCloud9]), [['Alpha', 0, '2026-02-01'], ['Cloud9 Test', 1, null]])
    assert.deepEqual(coverage[0], { team: 'a', map: 'lotus', rounds: 16, lowRate: 4, opRounds: 11 })
  } finally { db.close() }
})

test('options calculate a calendar-based cutoff and report unavailable dates', () => {
  const db = fixture()
  try {
    db.exec(`DELETE FROM series_info;
      INSERT INTO series_info VALUES ('newest', 'New year', '2024-03-01', 0);`)
    let options = scoutingOptions(db)
    assert.deepEqual([options.latestMatchDate, options.last90Since], ['2024-03-01', '2023-12-02'])

    db.exec('UPDATE series_info SET date = NULL')
    options = scoutingOptions(db)
    assert.deepEqual([options.latestMatchDate, options.last90Since], [null, null])
  } finally { db.close() }
})

test('options and brief routes use the global inclusive cutoff and return empty selections', async () => {
  const directory = mkdtempSync(path.join(tmpdir(), 'scouting-synthetic-'))
  const filename = path.join(directory, 'scouting.db')
  const previousDbPath = process.env.SCOUTING_DB_PATH
  try {
    const db = fixture(filename)
    try {
      db.exec(`DELETE FROM series_info;
        INSERT INTO series_info VALUES
          ('s1', 'At cutoff', '2024-02-29', 0),
          ('s2', 'Day before', '2024-02-28', 1),
          ('s3', 'Unrelated newest series', '2024-05-29', 0);
        INSERT INTO teams VALUES ('c', 'Charlie'), ('d', 'Delta');
        INSERT INTO rounds VALUES ('s3', 'g', 1, 'c', 'lotus', 'defender'), ('s3', 'g', 1, 'd', 'lotus', 'attacker');
        INSERT INTO team_rounds VALUES
          ('s3', 'g', 1, 'c', 1, 20000, 1000, 22000, 5, 3, 5, 5, '[0,0,0,0,0]'),
          ('s3', 'g', 1, 'd', 0, 20000, 1000, 22000, 5, 3, 5, 5, '[0,0,0,0,0]');`)
    } finally { db.close() }

    process.env.SCOUTING_DB_PATH = filename

    const optionsResponse = await scouting.request('/api/scouting/options')
    assert.equal(optionsResponse.status, 200)
    const options = await optionsResponse.json() as { latestMatchDate: string; last90Since: string }
    assert.deepEqual([options.latestMatchDate, options.last90Since], ['2024-05-29', '2024-02-29'])

    const cutoffResponse = await scouting.request('/api/scouting/brief?team=a&map=lotus&side=defender&since=2024-02-29')
    assert.equal(cutoffResponse.status, 200)
    assert.equal((await cutoffResponse.json() as { sample: { rounds: number } }).sample.rounds, 12)

    const beforeCutoffResponse = await scouting.request('/api/scouting/brief?team=a&map=lotus&side=defender&since=2024-02-28')
    assert.equal(beforeCutoffResponse.status, 200)
    assert.equal((await beforeCutoffResponse.json() as { sample: { rounds: number } }).sample.rounds, 16)

    for (const query of [
      'team=a&map=lotus&side=attacker&since=2024-02-29',
      'team=a&map=haven&side=defender&since=2024-02-29',
      'team=b&map=lotus&side=defender&since=2024-02-29',
    ]) {
      const response = await scouting.request(`/api/scouting/brief?${query}`)
      assert.equal(response.status, 200, query)
      assert.equal((await response.json() as { sample: { rounds: number } }).sample.rounds, 0, query)
    }
  } finally {
    if (previousDbPath === undefined) delete process.env.SCOUTING_DB_PATH
    else process.env.SCOUTING_DB_PATH = previousDbPath
    rmSync(directory, { recursive: true, force: true })
  }
})

test('invalid brief parameters are rejected', async () => {
  for (const q of ['map=lotus', 'team=a&map=lotus&side=invalid', 'team=a&map=lotus&since=yesterday'])
    assert.equal((await scouting.request(`/api/scouting/brief?${q}`)).status, 400)
})
