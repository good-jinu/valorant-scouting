import type Database from 'better-sqlite3'
import type { RoundRef, Setup, SetupSide } from '../src/api/brief-types.ts'
import { MIN_N, middle } from './brief.ts'

// The two maps the Match brief opens on: the spots each agent repeatedly casts from, per side.

/** A spot is repeated when it shows in at least this share of the agent's rounds. */
export const SPOT_SHARE = 0.25
/** Ultimates, movement and self-use. Where they are pressed says little about a setup. */
const NOT_SETUP = new Set([
  'rolling-thunder', 'orbital-strike', 'not-dead-yet', 'neural-theft', 'annihilation', 'nightfall', 'thrash', 'reckoning',
  'kill-contract', 'null-cmd', 'lockdown', 'bassquake', 'from-the-shadows', 'showstopper', 'resurrection', 'seekers',
  "hunter's-fury", 'armageddon', "viper's-pit", 'steel-garden', 'convergent-paths', 'dimensional-drift',
  'high-gear', 'tailwind', 'updraft', 'gatecrash', 'shrouded-step', 'rendezvous', 'light-speed', 'refract', 'blast-pack',
  'headhunter', 'double-tap', 'devour', 'pick-me-up', 'healing-orb', 'stim-beacon', 'regrowth', 'harmonize',
])

interface Row {
  series: string; game: string; round: number; side: 'attacker' | 'defender'
  date: string; event: string; low_rate: number; opponent: string; won: number
}
interface Cast { series: string; game: string; round: number; agent: string; ability: string; x: number; y: number; zone: string }

const key = (r: { series: string; game: string; round: number }) => `${r.series}:${r.game}:${r.round}`

export function teamSetup(db: Database.Database, team: string, map: string, lowRate: boolean | 'auto' = 'auto', since = ''): Setup {
  const { cutoff } = db.prepare("SELECT COALESCE(date(MAX(date), '-90 days'), '') AS cutoff FROM series_info").get() as { cutoff: string }
  const rows = db.prepare(`
    SELECT r.series, r.game, r.round, r.side, s.date, s.event, s.low_rate, COALESCE(t.name, o.team) AS opponent, tr.won
    FROM rounds r JOIN team_rounds tr USING (series, game, round, team) JOIN series_info s USING (series)
    JOIN rounds o ON o.series = r.series AND o.game = r.game AND o.round = r.round AND o.team <> r.team
    LEFT JOIN teams t ON t.id = o.team
    WHERE r.team = ? AND r.map = ? AND s.date >= ? ORDER BY s.date DESC, r.series, r.game, r.round
  `).all(team, map, since) as Row[]
  const picks = db.prepare(`
    SELECT DISTINCT l.series, l.game, l.round, l.agent FROM rounds r JOIN loadouts l USING (series, game, round, team)
    WHERE r.team = ? AND r.map = ?
  `).all(team, map) as { series: string; game: string; round: number; agent: string }[]
  const casts = (db.prepare(`
    SELECT c.series, c.game, c.round, c.agent, c.ability, c.x, c.y, c.zone FROM rounds r JOIN casts c USING (series, game, round, team)
    WHERE r.team = ? AND r.map = ? AND c.zone IS NOT NULL
  `).all(team, map) as Cast[]).filter((c) => !NOT_SETUP.has(c.ability))

  const forSide = (side: 'attacker' | 'defender'): SetupSide => {
    const all = rows.filter((r) => r.side === side)
    // The same rule as the brief: 1 Hz rounds fill in only where full-rate ones are too few.
    const fullRate = all.filter((r) => !r.low_rate)
    const usable = lowRate === true || (lowRate === 'auto' && fullRate.length < MIN_N) ? all : fullRate
    const recent = usable.filter((r) => r.date >= cutoff)
    const current = cutoff !== '' && (since >= cutoff || recent.length >= MIN_N)
    const window = new Map((current ? recent : usable).map((r) => [key(r), r]))
    const leftOut = (current ? all.filter((r) => r.date >= cutoff) : all).length - window.size
    const usableKeys = new Set(usable.map(key))
    if (window.size === 0) return { status: null, rounds: 0, leftOut, from: '', to: '', agents: [], dropped: [], spots: [], casts: [] }

    const agentRounds = new Map<string, number>()
    for (const p of picks) if (window.has(key(p))) agentRounds.set(p.agent, (agentRounds.get(p.agent) ?? 0) + 1)
    const shown = casts.filter((c) => window.has(key(c)))
    const groups = new Map<string, Cast[]>()
    for (const c of shown) {
      const id = `${c.agent}|${c.ability}|${c.zone}`
      const group = groups.get(id)
      if (group) group.push(c)
      else groups.set(id, [c])
    }
    const spots = [...groups.values()].flatMap((group) => {
      const { agent, ability, zone } = group[0]
      const n = agentRounds.get(agent) ?? 0
      const keys = new Set(group.map(key))
      // Casts at a spawn are routine: everyone starts there.
      if (n < MIN_N || keys.size / n < SPOT_SHARE || /spawn/i.test(zone)) return []
      const { x, y } = middle(group)
      const refs: RoundRef[] = [...window].filter(([k]) => keys.has(k)).slice(0, 6).map(([, r]) => (
        { date: r.date, event: r.event, opponent: r.opponent, map, round: r.round, won: Boolean(r.won) }))
      return [{ agent, ability, zone, tally: { k: keys.size, n }, x, y, refs }]
    }).sort((a, b) => b.tally.k / b.tally.n - a.tally.k / a.tally.n || b.tally.n - a.tally.n || a.ability.localeCompare(b.ability))
    const dates = [...window.values()].map((r) => r.date).sort()
    return {
      status: current ? 'current' : 'old', rounds: window.size, leftOut, from: dates[0], to: dates[dates.length - 1],
      agents: [...agentRounds].map(([agent, rounds]) => ({ agent, rounds })).sort((a, b) => b.rounds - a.rounds || a.agent.localeCompare(b.agent)),
      dropped: [...new Set(picks.filter((p) => usableKeys.has(key(p)) && !agentRounds.has(p.agent)).map((p) => p.agent))].sort(),
      spots, casts: shown.map(({ agent, x, y }) => ({ agent, x, y })),
    }
  }
  return { attacker: forSide('attacker'), defender: forSide('defender') }
}
