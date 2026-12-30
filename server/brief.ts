import type Database from 'better-sqlite3'
import type {
  Answer, Brief, BriefSide, HabitSpot, History, HitPoint, Insight, Lead, OperatorBrief, RoundRef, Tally, UtilityBrief, UtilityCategory,
} from '../src/api/brief-types.ts'

// The one-page Match brief: what an opponent repeats on one map and side, how often, and the
// rounds that show it. Tables come from pipeline/ingest.py and pipeline/details.py.

const BINS = 32
/** An Operator holder's death counts as early before this many seconds. */
export const EARLY_DEATH = 40
/** Sentences are only written when their denominator reaches this. */
export const MIN_N = 10
/** Two win rates are only contrasted when they differ by at least this much. */
export const MIN_GAP = 0.15
export const TIME_BUCKETS = ['0-20s', '20-40s', '40-60s', '60s+']
const bucketOf = (t: number) => Math.min(3, Math.floor(t / 20))

export const UTILITY: Record<string, UtilityCategory> = {
  trapwire: 'placeable', spycam: 'placeable', alarmbot: 'placeable', turret: 'placeable', trademark: 'placeable',
  shear: 'placeable', razorvine: 'placeable', 'sonic-sensor': 'placeable', 'barrier-mesh': 'placeable',
  crosscut: 'placeable', interceptor: 'placeable', chokehold: 'placeable',
  'recon-bolt': 'recon', 'owl-drone': 'recon', haunt: 'recon', prowler: 'recon', 'stealth-drone': 'recon', trailblazer: 'recon',
  'cyber-cage': 'smoke', 'dark-cover': 'smoke', 'sky-smoke': 'smoke', stars: 'smoke', ruse: 'smoke',
  'poison-cloud': 'smoke', 'toxic-screen': 'smoke', cove: 'smoke', 'high-tide': 'smoke', waveform: 'smoke',
  nanoswarm: 'stall', incendiary: 'stall', 'snake-bite': 'stall', 'hot-hands': 'stall', 'paint-shells': 'stall',
  gravnet: 'stall', 'slow-orb': 'stall', 'barrier-orb': 'stall', 'shock-bolt': 'stall', 'mosh-pit': 'stall', 'frag-ment': 'stall',
  flashpoint: 'flash', 'flash-drive': 'flash', curveball: 'flash', blindside: 'flash', paranoia: 'flash',
  leer: 'flash', 'guiding-light': 'flash', dizzy: 'flash', 'arc-rose': 'flash',
}
/** Devices of Cypher, Killjoy and Chamber that damage destroys, so "break it" is sound advice. */
const BREAKABLE = new Set(['trapwire', 'spycam', 'alarmbot', 'turret', 'trademark'])
const CATEGORY_ORDER: UtilityCategory[] = ['placeable', 'recon', 'smoke', 'stall', 'flash']

interface RoundRow {
  series: string; game: string; round: number; team: string; map: string; side: 'attacker' | 'defender'; buy: BuyType
  won: number; start_money: number | null; end_money: number | null; loadout: number | null
  full_kits: number | null; armed: number | null; banks: string | null
  date: string; event: string; low_rate: number; opponent: string
}
interface LoadoutRow { series: string; game: string; round: number; map: string; player: string; agent: string; has_op: number; died: number }

const key = (r: { series: string; game: string; round: number }) => `${r.series}:${r.game}:${r.round}`
const gameKey = (r: { series: string; game: string }) => `${r.series}:${r.game}`
const percent = (t: Tally) => `${Math.round((100 * t.k) / t.n)}%`
const title = (s: string) => s.replace(/(^|[\s/-])([a-z])/g, (_, a: string, b: string) => (a === '-' ? ' ' : a) + b.toUpperCase())

export type BuyType = 'Pistol' | 'Bonus' | 'Eco' | 'Force' | 'Half' | 'Full' | 'Overtime' | 'Unknown'

/** What pipeline/details.py records about a team's buy. Null when a player is missing from the feed. */
export interface BuyState { round: number; full_kits: number | null; armed: number | null; banks: string | null }

/** Credits for a lost round after 0, 1 and 2 or more losses in a row. */
const LOSS_INCOME = [1_900, 2_400, 2_900]
/** A Vandal or Phantom with a heavy shield. */
const FULL_KIT_COST = 3_900
const MAX_CREDITS = 9_000

/**
 * The buy type comes from what the five players hold, then from what they can afford next (VAL-7).
 * - Full: at least 4 full kits (Vandal, Phantom, Operator or Odin with a heavy or regen shield).
 * - Eco: at most 2 armed players (a primary weapon, or a paid sidearm with a shield).
 * - Half: in between, and at least 4 players could still pay for a full kit after losing this round.
 * - Force: in between, but the next full buy is given up. Nothing carries over from rounds 12 and
 *   24, so there is no Half there.
 * Ability spending is not a condition of its own: it already lowers the credits left.
 *
 * Bonus is the round after a won pistol. Its winners have little money but face an eco, so counting
 * it as a force or half buy would make those look far stronger than they are.
 */
export function buyType(r: BuyState, losses: number, wonPistol?: boolean): BuyType {
  if (r.round === 1 || r.round === 13) return 'Pistol'
  if (r.round >= 25) return 'Overtime'
  if (r.round === 2 || r.round === 14) {
    if (wonPistol === undefined) return 'Unknown'
    if (wonPistol) return 'Bonus'
  }
  if (r.full_kits === null || r.armed === null || r.banks === null) return 'Unknown'
  if (r.full_kits >= 4) return 'Full'
  if (r.armed <= 2) return 'Eco'
  const income = LOSS_INCOME[Math.min(losses, 2)]
  const ready = (JSON.parse(r.banks) as number[]).filter((credits) => Math.min(MAX_CREDITS, credits + income) >= FULL_KIT_COST)
  return ready.length >= 4 && r.round !== 12 && r.round !== 24 ? 'Half' : 'Force'
}

function counts<T>(rows: T[], by: (r: T) => string | null) {
  const out = new Map<string, number>()
  for (const r of rows) {
    const k = by(r)
    if (k) out.set(k, (out.get(k) ?? 0) + 1)
  }
  return [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}

/** Adds the buy type to team rounds. The rows must include every round of each game, for the pistols and the loss streak. */
export function withBuyType<T extends { series: string; game: string; round: number; team: string; won: number } & BuyState>(rows: T[]): (T & { buy: BuyType })[] {
  const id = (r: T, round: number) => `${key({ ...r, round })}:${r.team}`
  const won = new Map(rows.map((r) => [id(r, r.round), Boolean(r.won)]))
  // Losses in a row before this round. The streak restarts with each half and after a missing round.
  const losses = (r: T) => {
    let n = 0
    for (let round = r.round - 1; round >= (r.round >= 13 ? 13 : 1) && n < 2 && won.get(id(r, round)) === false; round--) n++
    return n
  }
  return rows.map((r) => ({ ...r, buy: buyType(r, losses(r), won.get(id(r, r.round - 1))) }))
}

export function hasBriefData(db: Database.Database) {
  // `banks` is the newest column: a database built before it cannot be buy-typed and must be rebuilt.
  return Boolean(db.prepare("SELECT 1 FROM pragma_table_info('team_rounds') WHERE name = 'banks'").get())
}

export function matchBrief(db: Database.Database, team: string, map: string, side: BriefSide, lowRate: boolean | 'auto' = 'auto', since = ''): Brief {
  const name = (db.prepare('SELECT name FROM teams WHERE id = ?').get(team) as { name: string } | undefined)?.name ?? team
  const all: RoundRow[] = withBuyType(db.prepare(`
    SELECT r.series, r.game, r.round, r.team, r.map, r.side, tr.won, tr.start_money, tr.end_money, tr.loadout,
      tr.full_kits, tr.armed, tr.banks,
      s.date, s.event, s.low_rate, COALESCE(t.name, o.team) AS opponent
    FROM rounds r JOIN team_rounds tr USING (series, game, round, team) JOIN series_info s USING (series)
    JOIN rounds o ON o.series = r.series AND o.game = r.game AND o.round = r.round AND o.team <> r.team
    LEFT JOIN teams t ON t.id = o.team
    WHERE r.team = ? AND s.date >= ? ORDER BY s.date DESC, r.series, r.game, r.round
  `).all(team, since) as Omit<RoundRow, 'buy'>[])
  const selected = all.filter((r) => r.map === map && (side === 'all' || r.side === side))
  // Positions and timing leave out the 1 Hz series; possession and economy keep them. When the
  // full-rate rounds are too few to say anything, `auto` uses the 1 Hz ones instead of an empty page.
  const lowRateRounds = selected.filter((r) => r.low_rate).length
  const includeLowRate = lowRate === 'auto' ? lowRateRounds > 0 && selected.length - lowRateRounds < MIN_N : lowRate
  const positioned = selected.filter((r) => includeLowRate || !r.low_rate)
  const inSelection = new Map(selected.map((r) => [key(r), r]))
  const inPosition = new Map(positioned.map((r) => [key(r), r]))
  const byKey = new Map(all.map((r) => [key(r), r]))

  const loadouts = db.prepare(`
    SELECT l.series, l.game, l.round, r.map, l.player, l.agent, l.has_op, l.died
    FROM rounds r JOIN loadouts l USING (series, game, round, team) JOIN series_info s USING (series)
    WHERE r.team = ? AND s.date >= ?
  `).all(team, since) as LoadoutRow[]

  const refs = (rows: { series: string; game: string; round: number }[]): RoundRef[] => {
    const seen = new Set<string>()
    const out: RoundRef[] = []
    for (const r of [...new Set(rows.map(key))].map((k) => byKey.get(k)!).sort((a, b) => b.date.localeCompare(a.date) || a.round - b.round)) {
      if (seen.has(key(r)) || out.length === 6) continue
      seen.add(key(r))
      out.push({ date: r.date, event: r.event, opponent: r.opponent, map: r.map, round: r.round, won: Boolean(r.won) })
    }
    return out
  }

  const { cutoff } = db.prepare("SELECT COALESCE(date(MAX(date), '-90 days'), '') AS cutoff FROM series_info").get() as { cutoff: string }
  const isRecent = (k: string) => byKey.get(k)!.date >= cutoff
  // Recounts a habit over the last 90 days. `pool` holds the rounds that could have shown it: without
  // recent rounds there, silence means missing data, not a dropped habit.
  const historyIn = (pool: RoundRow[]): Track => (shown, of) => {
    const lastSeen = shown.reduce((d, k) => (byKey.get(k)!.date > d ? byKey.get(k)!.date : d), '')
    if (since >= cutoff || !pool.some((r) => r.date >= cutoff)) return { lastSeen, recent: null, trend: null }
    const recent = { k: shown.filter(isRecent).length, n: of.filter(isRecent).length }
    const moved = recent.n >= MIN_N && Math.abs(recent.k / recent.n - shown.length / of.length) >= MIN_GAP
    return { lastSeen, recent, trend: recent.n === 0 ? 'absent' : moved ? 'changed' : null }
  }
  const track = historyIn(selected), trackPosition = historyIn(positioned)

  const { operator, hits } = operatorBrief(db, team, map, side, since, selected, inSelection, inPosition, loadouts, refs)
  const { utility, histories, spots } = utilityBrief(db, team, map, positioned, inPosition, loadouts, refs, trackPosition)

  const economy = ['Pistol', 'Bonus', 'Eco', 'Force', 'Half', 'Full', 'Overtime'].map((buy) => {
    const rows = selected.filter((r) => r.buy === buy)
    return { buy, rounds: rows.length, won: rows.filter((r) => r.won).length }
  }).filter((r) => r.rounds > 0)

  // Plants in these rounds: by this team on attack, by its opponents on defense.
  const plants = (db.prepare(`
    SELECT p.series, p.game, p.round, p.team, p.site, r.side FROM rounds r JOIN plants p USING (series, game, round)
    WHERE r.team = ? AND r.map = ? AND p.site IS NOT NULL
  `).all(team, map) as { series: string; game: string; round: number; team: string; site: string; side: string }[])
    .filter((p) => inPosition.has(key(p)))
  const sitesFor = (s: string) => counts(plants.filter((p) => p.side === s), (p) => p.site).map(([site, n]) => ({
    site, plants: n, won: plants.filter((p) => p.side === s && p.site === site && inPosition.get(key(p))!.won).length,
  }))
  const sites = side === 'all' ? [] : sitesFor(side)

  const insights = [
    ...operatorInsights(operator, hits, map, side, selected, loadouts, refs, track, trackPosition),
    ...utilityInsights(utility, histories, spots, utilityBaseline(db, team, map, side, since, includeLowRate)),
    ...siteInsights(sites, side, plants, refs, trackPosition),
    ...economyInsights(all, refs, historyIn(all)),
  ].sort(currentFirst)
  const dates = selected.map((r) => r.date).sort()
  const opKeys = new Set(loadouts.filter((l) => l.has_op).map(key))
  const fullBuys = selected.filter((r) => r.buy === 'Full').map(key)
  const answerHistory: AnswerHistory = {
    utility: histories,
    fullBuyOperator: track(fullBuys.filter((k) => opKeys.has(k)), fullBuys),
    openingHits: trackPosition(hits.filter((h) => bucketOf(h.t) === 0).map(key), hits.map(key)),
  }
  const suggestions = answers(operator, utility, sites, side, answerHistory)
  return {
    team: { id: team, name }, map, side,
    sample: {
      rounds: selected.length, matches: new Set(selected.map(gameKey)).size,
      from: dates[0] ?? '', to: dates[dates.length - 1] ?? '', won: selected.filter((r) => r.won).length,
      lowRateRounds, positionRounds: positioned.length, includesLowRate: includeLowRate,
      recentRounds: selected.filter((r) => r.date >= cutoff).length,
    },
    lead: leadHabit(insights, suggestions, Boolean(cutoff) && since >= cutoff), insights, answers: suggestions, operator, utility, economy, sites,
  }
}

/** A habit leads only when it shows in at least this share of its rounds, or stands out from other teams. */
const LEAD_SHARE = 0.5
const rate = (t: Tally) => t.k / t.n

/**
 * Picks the one habit to prepare for first: still current, unlike other teams, and with an answer,
 * in that order. Without enough recent rounds the best older habit is used and marked as old.
 */
function leadHabit(insights: Insight[], suggestions: Answer[], allRecent: boolean): Lead | null {
  const candidates = insights.flatMap((i) => {
    if (!i.claim || i.history.trend === 'absent') return []
    const recent = allRecent ? i.tally : i.history.recent
    const current = recent !== null && recent.n >= MIN_N
    const tally = current ? recent : i.tally
    const gap = i.baseline && i.baseline.n >= MIN_N ? rate(tally) - rate(i.baseline) : 0
    if (rate(tally) < LEAD_SHARE && gap < MIN_GAP) return []
    const answer = suggestions.find((a) => a.habit === i.id)?.id ?? null
    const lead: Lead = { insight: i.id, answer, status: current ? 'current' : 'old', tally }
    return [{ lead, order: [Number(current), Number(gap >= MIN_GAP), Number(answer !== null), gap, rate(tally)] }]
  })
  candidates.sort((a, b) => {
    const at = a.order.findIndex((v, n) => v !== b.order[n])
    return at < 0 ? 0 : b.order[at] - a.order[at]
  })
  return candidates[0]?.lead ?? null
}

/** Puts what the last 90 days had no rounds for after everything else; the order otherwise stays. */
const currentFirst = (a: { history?: History }, b: { history?: History }) =>
  Number(a.history?.trend === 'absent') - Number(b.history?.trend === 'absent')

type Refs = (rows: { series: string; game: string; round: number }[]) => RoundRef[]
/** Takes the round keys behind a tally: those that show the habit, and all it is counted over. */
type Track = (shown: string[], of: string[]) => History
interface HitRow { series: string; game: string; round: number; player: string; t: number; x: number; y: number; zone: string | null; forward: boolean }
interface AnswerHistory { utility: Map<string, History>; fullBuyOperator: History; openingHits: History }

function operatorBrief(
  db: Database.Database, team: string, map: string, side: BriefSide, since: string, selected: RoundRow[],
  inSelection: Map<string, RoundRow>, inPosition: Map<string, RoundRow>, loadouts: LoadoutRow[], refs: Refs,
): { operator: OperatorBrief; hits: HitRow[] } {
  const holds = loadouts.filter((l) => l.has_op)
  const here = holds.filter((l) => inSelection.has(key(l)))
  const opRounds = new Set(here.map(key))
  const gun = selected.filter((r) => r.buy !== 'Pistol')
  const baseline = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(EXISTS (SELECT 1 FROM loadouts l WHERE l.series = r.series AND l.game = r.game
      AND l.round = r.round AND l.team = r.team AND l.has_op = 1)), 0) AS k
    FROM rounds r JOIN series_info s USING (series) WHERE s.date >= @since AND r.map = @map AND r.team <> @team AND r.round NOT IN (1, 13) AND (@side = 'all' OR r.side = @side)
  `).get({ map, team, side, since }) as Tally

  const holderOf = new Map<string, Set<string>>()
  for (const l of here) holderOf.set(key(l), (holderOf.get(key(l)) ?? new Set()).add(l.player))
  // Consecutive Operator rounds within a game: did the set of holders change?
  const shifts: Tally = { k: 0, n: 0 }
  const ordered = [...opRounds].map((k) => inSelection.get(k)!).sort((a, b) => gameKey(a).localeCompare(gameKey(b)) || a.round - b.round)
  for (let i = 1; i < ordered.length; i++) {
    if (gameKey(ordered[i]) !== gameKey(ordered[i - 1])) continue
    shifts.n++
    const [a, b] = [holderOf.get(key(ordered[i - 1]))!, holderOf.get(key(ordered[i]))!]
    if (![...b].some((p) => a.has(p))) shifts.k++
  }

  const spawn = db.prepare('SELECT ax, ay, dx, dy FROM spawns WHERE map = ?').get(map) as { ax: number; ay: number; dx: number; dy: number } | undefined
  const hits: HitRow[] = (db.prepare(`
    SELECT h.series, h.game, h.round, h.player, h.t, h.x, h.y, h.zone
    FROM rounds r JOIN op_hits h USING (series, game, round, team) WHERE r.team = ? AND r.map = ?
  `).all(team, map) as Omit<HitRow, 'forward'>[])
    .filter((h) => inPosition.has(key(h)) && h.zone !== null)
    .map((h) => ({ ...h, forward: Boolean(spawn) && Math.hypot(h.x - spawn!.ax, h.y - spawn!.ay) < Math.hypot(h.x - spawn!.dx, h.y - spawn!.dy) }))
  const binned = new Map<string, HitPoint>()
  for (const h of hits) {
    const x = (Math.floor(h.x * 64) + 0.5) / 64, y = (Math.floor(h.y * 64) + 0.5) / 64
    const id = `${x}:${y}:${bucketOf(h.t)}:${h.player}`
    const point = binned.get(id) ?? { x, y, zone: h.zone!, bucket: bucketOf(h.t), player: h.player, count: 0 }
    point.count++
    binned.set(id, point)
  }
  const buckets = [0, 0, 0, 0]
  for (const h of hits) buckets[bucketOf(h.t)]++
  const zones = counts(hits, (h) => h.zone).map(([zone, n]) => {
    const rows = hits.filter((h) => h.zone === zone)
    const b = [0, 0, 0, 0]
    for (const h of rows) b[bucketOf(h.t)]++
    return { zone, hits: n, rounds: new Set(rows.map(key)).size, buckets: b, refs: refs(rows) }
  })
  const forward = spawn && side === 'defender' ? { k: hits.filter((h) => h.forward).length, n: hits.length } : null

  const outcome = (keys: string[]): Tally => ({ k: keys.filter((k) => inSelection.get(k)!.won).length, n: keys.length })
  const deaths = (db.prepare(`
    SELECT k.series, k.game, k.round, k.t, k.weapon, k.victim_zone FROM rounds r JOIN kills k USING (series, game, round)
    WHERE r.team = ? AND r.map = ? AND k.victim_team = r.team AND k.victim_had_op = 1
  `).all(team, map) as { series: string; game: string; round: number; t: number; weapon: string | null; victim_zone: string | null }[])
    .filter((k) => inPosition.has(key(k)))
  // Only early deaths: a holder who dies late often dies because the round is already lost.
  const early = new Set(deaths.filter((d) => d.t < EARLY_DEATH).map(key))
  const timed = [...opRounds].filter((k) => inPosition.has(k))

  const allMaps = new Map(counts(holds, (l) => `${l.player}|${l.agent}`))
  const operator: OperatorBrief = {
    presence: { k: gun.filter((r) => opRounds.has(key(r))).length, n: gun.length }, baseline,
    byBuy: ['Bonus', 'Eco', 'Force', 'Half', 'Full', 'Overtime'].map((buy) => {
      const rows = selected.filter((r) => r.buy === buy)
      return { buy, presence: { k: rows.filter((r) => opRounds.has(key(r))).length, n: rows.length } }
    }).filter((b) => b.presence.n > 0),
    holders: counts(here, (l) => `${l.player}|${l.agent}`).map(([id, rounds]) => {
      const [player, agent] = id.split('|')
      return { player, agent, rounds, allMaps: allMaps.get(id) ?? rounds }
    }),
    shifts, hits: [...binned.values()], zones, buckets, forward,
    winHolderDiedEarly: outcome(timed.filter((k) => early.has(k))),
    winOtherwise: outcome(timed.filter((k) => !early.has(k))),
    deaths: counts(deaths, (d) => d.victim_zone).map(([zone, count]) => ({ zone, count })),
    deathWeapons: counts(deaths, (d) => d.weapon).map(([weapon, count]) => ({ weapon, count })),
  }
  return { operator, hits }
}

function utilityBrief(
  db: Database.Database, team: string, map: string, positioned: RoundRow[], inPosition: Map<string, RoundRow>,
  loadouts: LoadoutRow[], refs: Refs, track: Track,
): { utility: UtilityBrief[]; histories: Map<string, History>; spots: Map<string, HabitSpot> } {
  // Per ability, where its most used spot is.
  const spots = new Map<string, HabitSpot>()
  // Per ability, how current its most used spot is.
  const histories = new Map<string, History>()
  const agentRounds = new Map<string, Set<string>>()
  for (const l of loadouts) {
    if (!inPosition.has(key(l))) continue
    if (!agentRounds.has(l.agent)) agentRounds.set(l.agent, new Set())
    agentRounds.get(l.agent)!.add(key(l))
  }
  if (positioned.length === 0) return { utility: [], histories, spots }
  const casts = (db.prepare(`
    SELECT c.series, c.game, c.round, c.player, c.agent, c.ability, c.x, c.y, c.zone
    FROM rounds r JOIN casts c USING (series, game, round, team) WHERE r.team = ? AND r.map = ?
  `).all(team, map) as { series: string; game: string; round: number; player: string; agent: string; ability: string; x: number; y: number; zone: string | null }[])
    .filter((c) => c.ability in UTILITY && c.zone !== null && inPosition.has(key(c)))
  const groups = new Map<string, typeof casts>()
  for (const c of casts) groups.set(`${c.agent}|${c.ability}`, [...(groups.get(`${c.agent}|${c.ability}`) ?? []), c])
  const utility = [...groups.values()].map((rows) => {
    const grid = Array.from({ length: BINS }, () => Array<number>(BINS).fill(0))
    for (const c of rows) if (c.x < 1 && c.y < 1) grid[Math.floor(c.y * BINS)][Math.floor(c.x * BINS)]++
    // One round counts once per zone, however many charges were used there.
    const perRound = [...new Map(rows.map((c) => [`${key(c)}|${c.zone}`, c])).values()]
    const [topZone] = counts(perRound, (c) => c.zone)[0]
    histories.set(utilityId(rows[0]), track(perRound.filter((c) => c.zone === topZone).map(key), [...(agentRounds.get(rows[0].agent) ?? [])]))
    const bySide = (['attacker', 'defender'] as const).flatMap((side) => {
      const here = rows.filter((c) => c.zone === topZone && inPosition.get(key(c))!.side === side)
      if (here.length === 0) return []
      const { x, y } = middle(here)
      return [{ side, x, y, rounds: new Set(here.map(key)).size }]
    }).sort((a, b) => b.rounds - a.rounds)
    spots.set(utilityId(rows[0]), {
      agent: rows[0].agent, ability: rows[0].ability, zone: topZone, at: bySide.map(({ side, x, y }) => ({ side, x, y })),
    })
    return {
      ability: rows[0].ability, category: UTILITY[rows[0].ability], agent: rows[0].agent,
      agentRounds: agentRounds.get(rows[0].agent)?.size ?? 0, casts: rows.length,
      players: counts(rows, (c) => c.player).map(([p]) => p),
      zones: counts(perRound, (c) => c.zone).slice(0, 6).map(([zone, rounds]) => ({
        zone, rounds, refs: refs(perRound.filter((c) => c.zone === zone)),
      })),
      grid,
    }
  }).filter((u) => u.agentRounds > 0).sort((a, b) =>
    CATEGORY_ORDER.indexOf(a.category) - CATEGORY_ORDER.indexOf(b.category) || b.agentRounds - a.agentRounds || b.casts - a.casts)
  return { utility, histories, spots }
}
/** The cast closest to the middle of a group, so a marker never lands between two real places. */
export function middle<T extends { x: number; y: number }>(casts: T[]): T {
  const median = (v: number[]) => v.sort((a, b) => a - b)[v.length >> 1]
  const mx = median(casts.map((c) => c.x)), my = median(casts.map((c) => c.y))
  const far = (c: T) => (c.x - mx) ** 2 + (c.y - my) ** 2
  return casts.reduce((a, b) => (far(b) < far(a) ? b : a))
}

const utilityId = (u: { agent: string; ability: string }) => `util-${u.agent}-${u.ability}`

const sideText = (side: BriefSide) => (side === 'attacker' ? 'on attack' : side === 'defender' ? 'on defense' : 'on both sides')

function operatorInsights(
  op: OperatorBrief, hits: HitRow[], map: string, side: BriefSide, selected: RoundRow[], loadouts: LoadoutRow[], refs: Refs,
  track: Track, trackPosition: Track,
): Insight[] {
  const out: Insight[] = []
  const chosen = new Set(selected.map(key))
  const opRows = loadouts.filter((l) => l.has_op && chosen.has(key(l)))
  const opKeys = [...new Set(opRows.map(key))]
  const hitHistory = (shows: (h: HitRow) => boolean) => trackPosition(hits.filter(shows).map(key), hits.map(key))
  if (op.presence.n >= MIN_N && op.presence.k > 0) {
    const usual = op.baseline.n >= MIN_N ? ` Other teams here: ${percent(op.baseline)}.` : ''
    const gun = selected.filter((r) => r.buy !== 'Pistol').map(key)
    out.push({
      id: 'op-presence', topic: 'operator', tally: op.presence, unit: 'non-pistol rounds',
      text: `They start ${percent(op.presence)} of non-pistol rounds ${sideText(side)} with an Operator.${usual}`, rounds: refs(opRows),
      claim: `They start non-pistol rounds ${sideText(side)} with an Operator`, baseline: op.baseline,
      history: track(gun.filter((k) => opKeys.includes(k)), gun),
    })
  }
  const opRounds = opKeys.length
  const top = op.holders[0]
  if (top && opRounds >= MIN_N) {
    const byPlayer = counts(opRows, (l) => l.player)
    const [player, rounds] = byPlayer[0]
    const tally = { k: rounds, n: opRounds }
    const agents = op.holders.filter((h) => h.player === player).map((h) => title(h.agent)).slice(0, 2).join(' / ')
    const players = byPlayer.length
    // Below this share there is no primary Operator player to prepare for; say that instead.
    const primary = rounds / opRounds >= 0.4
    const shift = op.shifts.n >= MIN_N ? ` The Operator changes hands in ${op.shifts.k} of ${op.shifts.n} back-to-back Operator rounds.` : ''
    out.push({
      id: 'op-holder', topic: 'operator', tally, unit: 'Operator rounds',
      text: primary
        ? `${player} (${agents}) holds the Operator in ${percent(tally)} of their Operator rounds.${shift}`
        : `No fixed Operator player: ${players} players have held it, ${player} (${agents}) most often.${shift}`,
      claim: `${player} (${agents}) holds the Operator`,
      rounds: refs(opRows.filter((l) => l.player === player)),
      history: track(opRows.filter((l) => l.player === player).map(key), opKeys),
    })
  }
  const total = op.buckets.reduce((a, b) => a + b, 0)
  const zone = op.zones[0]
  // A spot with fewer than a quarter of the hits is no habit; the Operator profile still lists it.
  if (zone && total >= MIN_N && zone.hits >= 3 && zone.hits / total >= 0.25) {
    const tally = { k: zone.hits, n: total }
    const peak = zone.buckets.indexOf(Math.max(...zone.buckets))
    out.push({
      id: 'op-zone', topic: 'operator', tally, unit: 'Operator hits',
      text: `Their most common Operator spot is ${zone.zone}: ${percent(tally)} of hits.${
        zone.hits >= MIN_N && zone.buckets[peak] * 2 >= zone.hits ? ` ${zone.buckets[peak]} of those ${zone.hits} came ${TIME_BUCKETS[peak]} into the round.` : ''}`,
      rounds: zone.refs, history: hitHistory((h) => h.zone === zone.zone),
    })
  }
  // When the team as a whole shoots, which is the larger sample behind the example "80% between 0-20s".
  if (total >= MIN_N) {
    const peak = op.buckets.indexOf(Math.max(...op.buckets))
    const tally = { k: op.buckets[peak], n: total }
    if (tally.k / tally.n >= 0.4) out.push({
      id: 'op-time', topic: 'operator', tally, unit: 'Operator hits', rounds: [], history: hitHistory((h) => bucketOf(h.t) === peak),
      text: `${percent(tally)} of their Operator hits come ${TIME_BUCKETS[peak]} into the round; ${op.buckets.map((n, i) => `${TIME_BUCKETS[i]}: ${n}`).filter((_, i) => i !== peak).join(', ')}.`,
    })
  }
  if (op.forward && op.forward.n >= MIN_N) {
    const passive = { k: op.forward.n - op.forward.k, n: op.forward.n }
    const lead = op.forward.k * 2 >= op.forward.n ? op.forward : passive
    out.push({
      id: 'op-depth', topic: 'operator', tally: lead, unit: 'defensive Operator hits', rounds: [],
      history: hitHistory((h) => h.forward === (lead === op.forward)),
      text: lead === op.forward
        ? `Aggressive Operator: ${percent(lead)} of defensive hits come from the attacker half of ${title(map)}.`
        : `Passive Operator: ${percent(lead)} of defensive hits come from their own half of ${title(map)}.`,
    })
  }
  return out
}

/** How often the other teams on this map and side cast an ability from a zone, over their rounds with the agent. */
function utilityBaseline(db: Database.Database, team: string, map: string, side: BriefSide, since: string, lowRate: boolean) {
  const others = `FROM rounds r JOIN series_info s USING (series) WHERE r.map = @map AND r.team <> @team AND s.date >= @since
    AND (@side = 'all' OR r.side = @side) AND (@lowRate = 1 OR s.low_rate = 0)`
  const same = 'x.series = r.series AND x.game = r.game AND x.round = r.round AND x.team = r.team AND x.agent = @agent'
  const query = db.prepare(`
    SELECT COUNT(*) AS n, COALESCE(SUM(EXISTS (SELECT 1 FROM casts x WHERE ${same} AND x.ability = @ability AND x.zone = @zone)), 0) AS k
    ${others} AND EXISTS (SELECT 1 FROM loadouts x WHERE ${same})
  `)
  return (u: UtilityBrief, zone: string) =>
    query.get({ map, team, side, since, lowRate: Number(lowRate), agent: u.agent, ability: u.ability, zone }) as Tally
}

function utilityInsights(utility: UtilityBrief[], histories: Map<string, History>, spots: Map<string, HabitSpot>, baselineOf: (u: UtilityBrief, zone: string) => Tally): Insight[] {
  return utility
    .filter((u) => u.category === 'placeable' && u.agentRounds >= MIN_N && u.zones.length > 0)
    .map((u) => ({ u, z: u.zones[0] }))
    .filter(({ u, z }) => z.rounds / u.agentRounds >= 0.25)
    .sort((a, b) => b.z.rounds / b.u.agentRounds - a.z.rounds / a.u.agentRounds)
    .slice(0, 3)
    .map(({ u, z }) => {
      const tally = { k: z.rounds, n: u.agentRounds }
      const baseline = baselineOf(u, z.zone)
      const usual = baseline.n >= MIN_N ? ` Other teams here: ${percent(baseline)}.` : ''
      return {
        id: utilityId(u), baseline,
        // A device set up from spawn does not tell where it ended up, so it cannot lead the page.
        claim: /spawn/i.test(z.zone) ? undefined : `${title(u.agent)}'s ${title(u.ability)} is cast from ${z.zone}`, topic: 'utility' as const, tally, unit: `rounds with ${title(u.agent)}`,
        text: `${title(u.agent)}'s ${title(u.ability)} is cast from ${z.zone} in ${percent(tally)} of rounds they play ${title(u.agent)}.${usual}`,
        rounds: z.refs, history: histories.get(utilityId(u))!, spot: spots.get(utilityId(u)),
      }
    })
}

function siteInsights(sites: Brief['sites'], side: BriefSide, plants: { series: string; game: string; round: number; site: string; side: string }[], refs: Refs, track: Track): Insight[] {
  const total = sites.reduce((n, s) => n + s.plants, 0)
  if (total < MIN_N) return []
  const top = sites[0]
  const tally = { k: top.plants, n: total }
  const here = plants.filter((p) => p.side === side)
  return [{
    id: 'site', topic: 'sites', tally, unit: 'plants',
    text: side === 'attacker'
      ? `When they plant, it is ${top.site} ${percent(tally)} of the time; they win ${top.won} of those ${top.plants} rounds.`
      : `Opponents plant ${top.site} most (${percent(tally)}); this team still wins ${top.won} of those ${top.plants} rounds.`,
    claim: side === 'attacker' ? `When they plant, it is ${top.site}` : undefined,
    rounds: refs(here.filter((p) => p.site === top.site)),
    history: track(here.filter((p) => p.site === top.site).map(key), here.map(key)),
  }]
}

// After a lost pistol the next round is a decision, not a consequence, so it is counted over every
// map to reach a usable sample.
function economyInsights(all: RoundRow[], refs: Refs, track: Track): Insight[] {
  const byKey = new Map(all.map((r) => [key(r), r]))
  const second = all.filter((r) => r.round === 2 || r.round === 14)
    .filter((r) => byKey.get(key({ ...r, round: r.round - 1 }))?.won === 0)
    .filter((r) => r.buy !== 'Unknown')
  if (second.length < MIN_N) return []
  const force = second.filter((r) => ['Force', 'Full'].includes(r.buy))
  const eco = second.filter((r) => r.buy === 'Eco')
  const [rows, verb] = force.length >= eco.length ? [force, 'force'] : [eco, 'save']
  const tally = { k: rows.length, n: second.length }
  return [{
    id: 'after-pistol', topic: 'economy', tally, unit: 'lost pistols, all maps',
    text: `After losing a pistol they ${verb} ${percent(tally)} of the time and win ${rows.filter((r) => r.won).length} of those ${rows.length} rounds.`,
    claim: `After losing a pistol they ${verb}`,
    rounds: refs(rows), history: track(rows.map(key), second.map(key)),
  }]
}

// Suggested responses. Each one restates an observed number; the action is a suggestion for the
// coach, not an outcome the data proves. One whose habit the last 90 days no longer show is left out.
const stillHolds = (h: History, test: (share: number) => boolean) =>
  h.trend !== 'absent' && (h.recent === null || h.recent.n < MIN_N || test(rate(h.recent)))

function answers(op: OperatorBrief, utility: UtilityBrief[], sites: Brief['sites'], side: BriefSide, history: AnswerHistory): Answer[] {
  const out: Answer[] = []
  const { winHolderDiedEarly: early, winOtherwise: rest } = op
  if (early.n >= MIN_N && rest.n >= MIN_N && rest.k / rest.n - early.k / early.n >= MIN_GAP) {
    out.push({
      id: 'trade-op', n: early.n + rest.n,
      text: `Commit utility to an early pick on the Operator player${op.deaths[0]?.count >= 5 ? ` (most often caught at ${op.deaths[0].zone})` : ''}.`,
      evidence: `They win ${early.k}/${early.n} (${percent(early)}) when an Operator holder dies in the first ${EARLY_DEATH} seconds, and ${rest.k}/${rest.n} (${percent(rest)}) of their other Operator rounds. This is an association, not proof of cause.`,
    })
  }
  const deaths = op.deaths.reduce((n, d) => n + d.count, 0)
  if (deaths >= MIN_N && op.deaths[0].count >= 5 && op.deaths[0].count / deaths >= 0.2) {
    const weapon = op.deathWeapons[0]
    out.push({
      id: 'op-death-zone', n: deaths,
      text: `Look for the Operator player around ${op.deaths[0].zone}.`,
      evidence: `${op.deaths[0].count} of ${deaths} recorded Operator-holder deaths happened there${weapon ? `; the most common weapon was the ${title(weapon.weapon)} (${weapon.count})` : ''}.`,
    })
  }
  const total = op.buckets.reduce((a, b) => a + b, 0)
  const opening = { ...history.openingHits, unit: 'Operator hits' }
  if (total >= MIN_N) {
    const share = op.buckets[0] / total
    const zone = op.zones[0]
    if (share >= 0.4 && stillHolds(opening, (s) => s >= 0.4)) out.push({
      id: 'op-early', n: total, text: `Smoke or flash ${zone.zone} before the first peek, or wait out the opening 20 seconds.`,
      evidence: `${op.buckets[0]} of ${total} Operator hits land in the first 20 seconds; ${zone.zone} is the most common spot (${zone.hits}).`, history: opening,
    })
    else if (share <= 0.2 && stillHolds(opening, (s) => s <= 0.2)) out.push({
      id: 'op-late', n: total, text: 'Take space early; expect the Operator to matter later in the round.',
      evidence: `Only ${op.buckets[0]} of ${total} Operator hits land in the first 20 seconds.`, history: opening,
    })
  }
  // The strongest current placeable habit of each agent, at most two agents. What to do
  // depends on the side: on defense a device guards a site Cloud9 wants to enter, on attack it
  // watches a route Cloud9 could flank through. With both sides mixed the spot says neither, and a
  // device set up from spawn does not tell where it ended up.
  const traps = new Map<string, UtilityBrief>()
  for (const u of utility.filter((x) => side !== 'all' && x.category === 'placeable' && x.agentRounds >= MIN_N && x.zones.length > 0 && !/spawn/i.test(x.zones[0].zone))
    .sort((a, b) => b.zones[0].rounds / b.agentRounds - a.zones[0].rounds / a.agentRounds))
    if (u.zones[0].rounds / u.agentRounds >= 0.4 && stillHolds(history.utility.get(utilityId(u))!, (s) => s >= 0.4) && !traps.has(u.agent) && traps.size < 2) traps.set(u.agent, u)
  const trapText = (u: UtilityBrief) => {
    const [agent, device, zone] = [title(u.agent), title(u.ability), u.zones[0].zone]
    if (!BREAKABLE.has(u.ability)) return side === 'attacker'
      ? `Check for ${agent}'s ${device} around ${zone} before flanking through there.`
      : `When they show ${agent}, plan a utility clear for ${zone} or start the round elsewhere.`
    return side === 'attacker'
      ? `Before flanking through ${zone}, break ${agent}'s ${device} so they must leave a player watching their back. If you are short on players or need to stay hidden, leave it and do not flank there.`
      : `When they show ${agent}, find the ${device} around ${zone} with an Initiator's drone. Break it with damage utility and enter, or use the threat to go elsewhere.`
  }
  for (const u of traps.values()) out.push({
    id: `clear-${u.agent}`, habit: utilityId(u), n: u.agentRounds, text: trapText(u),
    history: { ...history.utility.get(utilityId(u))!, unit: `rounds with ${title(u.agent)}` },
    evidence: `${title(u.ability)} is cast from ${u.zones[0].zone} in ${u.zones[0].rounds} of ${u.agentRounds} rounds with ${title(u.agent)}.`,
  })
  const [full, cheap] = [['Full'], ['Eco', 'Force', 'Half']].map((names) => op.byBuy.filter((b) => names.includes(b.buy))
    .reduce((t, b) => ({ k: t.k + b.presence.k, n: t.n + b.presence.n }), { k: 0, n: 0 }))
  if (full.n >= MIN_N && cheap.n >= MIN_N && full.k / full.n >= 0.25 && full.k / full.n - cheap.k / cheap.n >= MIN_GAP
    && stillHolds(history.fullBuyOperator, (s) => s >= 0.25)) out.push({
    id: 'op-buy', habit: 'op-presence', n: full.n + cheap.n,
    text: `On their full buys, spend utility on the Operator: smoke its view to make it move, bait the first shot, then flash and swing with two or more.${side === 'defender' ? ' Or attack the site it is not on.' : ''}`,
    evidence: `They hold an Operator in ${full.k}/${full.n} (${percent(full)}) full-buy rounds and ${cheap.k}/${cheap.n} (${percent(cheap)}) eco, force and half-buy rounds.`,
    history: { ...history.fullBuyOperator, unit: 'full-buy rounds' },
  })
  if (side === 'defender') {
    const weak = sites.filter((s) => s.plants >= MIN_N).sort((a, b) => a.won / a.plants - b.won / b.plants)
    if (weak.length >= 2 && weak[1].won / weak[1].plants - weak[0].won / weak[0].plants >= MIN_GAP) out.push({
      id: 'weak-site', n: weak[0].plants, text: `Prioritize getting the spike down on ${weak[0].site}.`,
      evidence: `They win ${weak[0].won}/${weak[0].plants} rounds after a plant on ${weak[0].site}, against ${weak.slice(1).map((s) => `${s.won}/${s.plants} on ${s.site}`).join(' and ')}.`,
    })
  }
  return out
}
