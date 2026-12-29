import type Database from 'better-sqlite3'
import { withBuyType } from './brief.ts'

// The three optional scouting views (VAL-6 contract, src/api/analysis.ts) computed from
// scouting.db. Used only when the analysis bundle does not ship the view itself.

const MIN_ROUNDS = 20
const SITES = ['A', 'B', 'C']
const CREDIT_STEPS = [0, 5_000, 10_000, 15_000, 20_000, 25_000]
const EXCLUSIONS = [
  'pistol rounds are excluded from buy-type rows',
  'overtime rounds are excluded',
  'the round after a won pistol (Bonus) is excluded from buy-type rows and credit buckets',
  'VCT Americas 2025 (1-second sampling) is excluded from timing and position metrics only',
  `teams with fewer than ${MIN_ROUNDS} rounds on a map and side are not listed`,
  'site is the plant site; a round without a plant, or with a plant the feed records without a position, counts as "none"',
  'pre-plant utility counts every ability use before the plant, or in the whole round when there is no plant',
]
const SIDEARM_COST: Record<string, number> = { classic: 0, shorty: 300, frenzy: 450, ghost: 500, bandit: 600, sheriff: 800 }
const SHIELD_COST: Record<string, number> = { lightshield: 400, regenshield: 650, heavyshield: 1000 }

interface Row {
  series: string; game: string; round: number; team: string; name: string; map: string; side: string; low: number; date: string
  won: number; start_money: number | null; end_money: number | null; loadout: number | null; uses: number; pre: number
  plant_t: number | null; site: string | null; buy: string
  full_kits: number | null; armed: number | null; banks: string | null
}
type Group = { team: string; map: string; side: 'attack' | 'defense'; rows: Row[] }

const key = (r: { series: string; game: string; round: number; team: string }) => `${r.series}:${r.game}:${r.round}:${r.team}`
function groupBy<T>(rows: T[], by: (r: T) => string) {
  const out = new Map<string, T[]>()
  for (const r of rows) {
    const list = out.get(by(r))
    if (list) list.push(r)
    else out.set(by(r), [r])
  }
  return out
}
const mean = (v: number[]) => (v.length ? v.reduce((a, b) => a + b, 0) / v.length : null)
const share = <T,>(rows: T[], test: (r: T) => unknown) => (rows.length ? rows.filter(test).length / rows.length : 0)
const sampled = (n: number) => ({ n, low_sample: n < 10 })
const zoneSite = (zone: string) => (zone[1] === ' ' ? zone[0] : zone.startsWith('Mid') ? 'mid' : 'spawn')
const AREAS = [...SITES, 'mid', 'spawn']
const rates = (seen: string[], keys: readonly string[]) =>
  Object.fromEntries(keys.map((k) => [k, share(seen, (s) => s === k)]).filter(([, v]) => v))

export function scoutingViews(db: Database.Database) {
  const rows: Row[] = withBuyType(db.prepare(`
    SELECT r.series, r.game, r.round, r.team, t.name, r.map, r.side, s.low_rate AS low, s.date, tr.won, tr.start_money,
      tr.end_money, tr.loadout, tr.full_kits, tr.armed, tr.banks, tr.util_uses AS uses, tr.util_pre_plant AS pre, p.t AS plant_t, p.site
    FROM rounds r JOIN team_rounds tr USING (series, game, round, team) JOIN series_info s USING (series)
    JOIN teams t ON t.id = r.team
    LEFT JOIN (SELECT series, game, round, MIN(t) AS t, site FROM plants GROUP BY series, game, round) p USING (series, game, round)
  `).all() as Omit<Row, 'buy'>[]).map((r) => ({ ...r, buy: r.buy.toLowerCase() }))
  const byKey = new Map(rows.map((r) => [key(r), r]))
  const groups = new Map<string, Group>()
  for (const r of rows) {
    // By name: some teams appear under two GRID ids, and the panels select by name.
    const id = `${r.name}|${r.map}|${r.side}`
    if (!groups.has(id)) groups.set(id, { team: r.name, map: r.map, side: r.side === 'attacker' ? 'attack' : 'defense', rows: [] })
    groups.get(id)!.rows.push(r)
  }
  const kept = [...groups.values()].filter((g) => g.rows.length >= MIN_ROUNDS)
  const dates = rows.map((r) => r.date).sort()
  const meta = {
    schema_version: 1 as const, generated_at: dates[dates.length - 1] ?? '1970-01-01',
    source: 'GRID starter data, aggregated by pipeline/details.py', exclusions: EXCLUSIONS,
  }
  const buys = ['eco', 'force', 'half', 'full'] as const
  return {
    econ_scouting: { meta, ...economy(db, kept, buys, byKey) },
    buy_tactics: { meta, rows: tactics(db, kept, buys) },
    operator: { meta: { ...meta, weapon_attribution: 'verified' as const }, rows: operator(db, kept, buys, byKey) },
  }
}

type Buys = readonly ['eco', 'force', 'half', 'full']

function economy(db: Database.Database, groups: Group[], buys: Buys, byKey: Map<string, Row>) {
  const pistols = new Map<string, { weapon: number; shield: number; sheriff: number; light: number; players: number }>()
  for (const l of db.prepare('SELECT series, game, round, team, sidearm, shield FROM loadouts WHERE round IN (1, 13)').all() as
    { series: string; game: string; round: number; team: string; sidearm: string | null; shield: string | null }[]) {
    if (!byKey.has(key(l))) continue
    const p = pistols.get(key(l)) ?? { weapon: 0, shield: 0, sheriff: 0, light: 0, players: 0 }
    p.weapon += SIDEARM_COST[l.sidearm ?? 'classic'] ?? 0
    p.shield += SHIELD_COST[l.shield ?? ''] ?? 0
    p.sheriff += Number(l.sidearm === 'sheriff')
    p.light += Number(l.shield === 'lightshield')
    p.players++
    pistols.set(key(l), p)
  }
  const id = (g: Group) => ({ team: g.team, map: g.map, side: g.side })
  return {
    rows: groups.flatMap((g) => buys.flatMap((buy) => [...SITES, null].map((site) => {
      const rows = g.rows.filter((r) => r.buy === buy && r.site === site)
      const timed = rows.filter((r) => !r.low)
      return {
        ...id(g), buy_type: buy, site: site ?? 'none', ...sampled(rows.length), plant_rate: share(rows, (r) => r.plant_t !== null),
        round_win_rate: share(rows, (r) => r.won),
        avg_plant_time_sec: mean(timed.flatMap((r) => (r.plant_t === null ? [] : [r.plant_t]))),
        avg_pre_plant_utility: mean(timed.map((r) => r.pre)),
      }
    }).filter((r) => r.n > 0))),
    credit_buckets: groups.flatMap((g) => CREDIT_STEPS.map((min, i) => {
      const max = (CREDIT_STEPS[i + 1] ?? 45_001) - 1
      const rows = g.rows.filter((r) => (buys as readonly string[]).includes(r.buy) && r.start_money !== null && r.start_money >= min && r.start_money <= max)
      return {
        ...id(g), ...sampled(rows.length), starting_credit_min: min, starting_credit_max: max,
        force_rate: share(rows, (r) => r.buy === 'force'), eco_rate: share(rows, (r) => r.buy === 'eco'),
      }
    }).filter((r) => r.n > 0)),
    pistol: groups.flatMap((g) => {
      const rows = g.rows.filter((r) => r.buy === 'pistol' && pistols.has(key(r)))
      if (rows.length === 0) return []
      const p = rows.map((r) => pistols.get(key(r))!)
      const players = p.reduce((n, x) => n + x.players, 0)
      return [{
        ...id(g), ...sampled(rows.length),
        avg_weapon_spend: Math.round(p.reduce((n, x) => n + x.weapon, 0) / players), avg_shield_spend: Math.round(p.reduce((n, x) => n + x.shield, 0) / players),
        avg_ability_charges_used: mean(rows.map((r) => r.uses))!,
        sheriff_rate: p.reduce((n, x) => n + x.sheriff, 0) / players, light_shield_rate: p.reduce((n, x) => n + x.light, 0) / players,
      }]
    }),
  }
}

// Tags describe plant patterns only. The counters are suggestions; the UI labels them that way.
function tactics(db: Database.Database, groups: Group[], buys: Buys) {
  // First contact is the first kill of the round, placed where the victim stood.
  const contact = new Map((db.prepare(`
    SELECT series, game, round, victim_zone AS zone, MIN(t) FROM kills WHERE victim_zone IS NOT NULL GROUP BY series, game, round
  `).all() as { series: string; game: string; round: number; zone: string }[]).map((k) => [`${k.series}:${k.game}:${k.round}`, zoneSite(k.zone)]))
  return groups.flatMap((g) => buys.flatMap((buy) => {
    const rows = g.rows.filter((r) => r.buy === buy)
    const planted = rows.filter((r) => r.plant_t !== null)
    if (planted.length === 0) return []
    const bySite = SITES.map((site) => ({ site, rows: planted.filter((r) => r.site === site) })).sort((a, b) => b.rows.length - a.rows.length)
    const top = bySite[0]
    const timed = top.rows.filter((r) => !r.low && r.plant_t !== null)
    const fast = timed.filter((r) => r.plant_t! < 35)
    const precise = rows.filter((r) => !r.low)
    const met = precise.flatMap((r) => contact.get(`${r.series}:${r.game}:${r.round}`) ?? [])
    const evidence = {
      site: top.site, plant_rate: planted.length / rows.length,
      avg_pre_plant_utility: mean(top.rows.filter((r) => !r.low).map((r) => r.pre)), avg_plant_time_sec: mean(timed.map((r) => r.plant_t!)),
    }
    const base = { team: g.team, map: g.map, side: g.side, buy_type: buy, ...sampled(rows.length), evidence, first_contact: { ...sampled(met.length), rates: rates(met, AREAS) } }
    if (g.side === 'defense') return [{
      ...base, tactic_tag: `Opponents plant ${top.site}`, tag_rate: top.rows.length / rows.length,
      counter: `Compare ${top.site} with the other sites in the Match brief before picking a hit`,
    }]
    return [
      { ...base, tactic_tag: `Plants ${top.site}`, tag_rate: top.rows.length / rows.length, counter: `Keep ${top.site} retake utility for ${buy} rounds` },
      ...(fast.length >= 3 ? [{
        ...base, ...sampled(precise.length), tactic_tag: `Fast ${top.site} plant (under 35s)`, tag_rate: fast.length / precise.length,
        counter: `Expect early contact on ${top.site}; hold a crossfire instead of a solo anchor`,
      }] : []),
    ]
  }))
}

function operator(db: Database.Database, groups: Group[], buys: Buys, byKey: Map<string, Row>) {
  type Event = { series: string; game: string; round: number; team: string }
  const teamRounds = (column: 'has_op' | 'carried_op') => new Set((db.prepare(
    `SELECT DISTINCT series, game, round, team FROM loadouts WHERE ${column} = 1`).all() as Event[]).map(key))
  // carried: the team already had an Operator when the round's buy phase opened. That also covers
  // one a teammate picked up after the holder died.
  const [holds, carried] = [teamRounds('has_op'), teamRounds('carried_op')]
  const kills = groupBy(db.prepare(`
    SELECT series, game, round, team, t, x, y, zone FROM kills WHERE weapon = 'operator' ORDER BY t
  `).all() as (Event & { t: number; x: number | null; y: number | null; zone: string | null })[], key)
  const hits = groupBy(db.prepare('SELECT series, game, round, team, zone FROM op_hits ORDER BY t').all() as (Event & { zone: string })[], key)
  const next = (r: Row) => byKey.get(key({ ...r, round: r.round + 1 }))
  return groups.flatMap((g) => buys.flatMap((buy) => {
    const rows = g.rows.filter((r) => r.buy === buy)
    if (rows.length === 0) return []
    const op = rows.filter((r) => holds.has(key(r)))
    const located = op.filter((r) => !r.low)
    const points = new Map<string, { x: number; y: number; site: string; count: number }>()
    for (const k of located.flatMap((r) => kills.get(key(r)) ?? [])) {
      if (k.x === null || k.y === null) continue
      const x = (Math.floor(k.x * 64) + 0.5) / 64, y = (Math.floor(k.y * 64) + 0.5) / 64
      const site = zoneSite(k.zone!)
      const p = points.get(`${x}:${y}:${site}`) ?? { x, y, site, count: 0 }
      p.count++
      points.set(`${x}:${y}:${site}`, p)
    }
    const first = located.flatMap((r) => hits.get(key(r))?.slice(0, 1) ?? []).map((h) => zoneSite(h.zone))
    // Credits and weapons reset after rounds 12 and 24, so those have no "next round".
    const following = op.filter((r) => r.round !== 12 && r.round !== 24).flatMap((r) => next(r) ?? [])
    const after = (kept: boolean) => {
      const those = following.filter((r) => carried.has(key(r)) === kept)
      return { n: those.length, win_rate: share(those, (r) => r.won), buys: rates(those.map((r) => r.buy), buys) }
    }
    return [{
      team: g.team, map: g.map, side: g.side, buy_type: buy, ...sampled(rows.length),
      operator_round_rate: op.length / rows.length,
      operator_kills_per_round: op.length ? op.reduce((n, r) => n + (kills.get(key(r))?.length ?? 0), 0) / op.length : 0,
      operator_survival_rate: share(following, (r) => carried.has(key(r))),
      next_round: { kept: after(true), lost: after(false) },
      first_engagement_site_rates: rates(first, AREAS),
      kill_positions: [...points.values()],
    }]
  }))
}
