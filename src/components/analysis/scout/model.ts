import { createContext, useContext, useMemo, useState } from 'react'
import type { BriefSide } from '../../../api/brief-types'
import { cap, type ScoutBuyType, type ScoutSide, type ScoutSite } from '../../../api/analysis'

// Constants, formatting and the team/map/side selection shared by the scouting panels.

export const LOW_SAMPLE = 10
export const BUY_ORDER: ScoutBuyType[] = ['eco', 'force', 'half', 'full']
export const BUY_COLOR: Record<ScoutBuyType, string> = { eco: '#8b97a6', force: '#e0a526', half: '#3fc878', full: '#ff4655' }
export const SITE_ORDER: ScoutSite[] = ['A', 'B', 'C', 'mid', 'spawn', 'none']
export const SITE_COLOR: Record<ScoutSite, string> = { A: '#3fa2f5', B: '#e0a526', C: '#3fc878', mid: '#aa6ee6', spawn: '#8b97a6', none: '#4a5866' }
export const SIDES: ScoutSide[] = ['attack', 'defense']

export const buyLabel = (b: ScoutBuyType) => cap(b)
export const sideLabel = (s: ScoutSide) => (s === 'attack' ? 'Attack' : 'Defense')
export const siteLabel = (s: ScoutSite) => (s === 'mid' ? 'Mid' : s === 'spawn' ? 'Spawn' : s === 'none' ? 'No site' : `${s} site`)
export const fmt = (v: number | null, digits = 1) => (v === null || !Number.isFinite(v) ? '-' : v.toFixed(digits))
export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)

// Weighted mean; null when there is no weight (for example no planted rounds).
export function wmean(items: { v: number | null; w: number }[]): number | null {
  const valid = items.filter((i) => i.v !== null && i.w > 0)
  const w = sum(valid.map((i) => i.w))
  return w > 0 ? sum(valid.map((i) => (i.v as number) * i.w)) / w : null
}

export interface Keyed { team: string; map: string; side: ScoutSide; n: number }
export interface Selection { team: string; map: string; side: ScoutSide }
export const matches = (r: { team: string; map: string; side: ScoutSide }, s: Selection) =>
  r.team === s.team && r.map === s.map && r.side === s.side

// Team -> map -> side selection. `sample` carries one n per distinct round group, so the totals
// are round counts. Defaults go to the team and map with the most rounds, never an empty one.
// MOCK data says so with the word MOCK (capitals) in meta.source, e.g. "MOCK fixture (...)".
export const isMockMeta = (meta: { source: string }) => /\bMOCK\b/.test(meta.source)

// A selection another panel asks for. Used as the starting pick when this data has it.
export interface PreferredSelection { team: string; map: string; side?: ScoutSide }

// The team, map and side that Match brief, Economy scouting and Operator share, so switching tabs keeps them.
// The brief knows teams by id and the views by name; `teamId` tells apart two teams with one name.
export interface SharedPick { team?: string; teamId?: string; map?: string; side?: BriefSide }
export const SharedPickContext = createContext<{ pick: SharedPick; setPick: (pick: SharedPick) => void } | null>(null)

export interface ScoutingOptions {
  teams: { id: string; name: string; rounds: number; cloud9: number; metCloud9: string | null }[]
  coverage: { team: string; map: string; rounds: number; lowRate: number; opRounds: number }[]
  latestMatchDate: string | null
  last90Since: string | null
}

/** Open on the opponent Cloud9 has actually met with the most Operator rounds on one map's defense. */
export function defaultPick({ teams, coverage }: ScoutingOptions) {
  const met = new Set(teams.filter((t) => t.metCloud9).map((t) => t.id))
  const ranked = [...coverage].sort((a, b) => b.opRounds - a.opRounds || b.rounds - a.rounds)
  const { team, map } = ranked.find((c) => met.has(c.team)) ?? ranked[0]
  return { team: teams.find((t) => t.id === team)!.name, teamId: team, map, side: 'defender' as BriefSide }
}

const SCOUT_SIDE: Record<BriefSide, ScoutSide | undefined> = { attacker: 'attack', defender: 'defense', all: undefined }
const BRIEF_SIDE: Record<ScoutSide, BriefSide> = { attack: 'attacker', defense: 'defender' }

/** The selection shared by the tabs. It is kept even where this data has no rounds for it, so the panel can say so. */
export function useSharedScoutSelection(sample: Keyed[], isMock: boolean) {
  const shared = useContext(SharedPickContext)
  const local = useState<SharedPick>({})
  // MOCK teams are fictional, so they never mix with the real selection.
  const [pick, setPick] = shared && !isMock ? [shared.pick, shared.setPick] : local
  return useSelection(sample, { ...pick, side: pick.side && SCOUT_SIDE[pick.side] }, ({ team, map, side }) => setPick({
    team, map, teamId: team === pick.team ? pick.teamId : undefined, side: side ? BRIEF_SIDE[side] : pick.side,
  }), true)
}

/** A selection of the panel's own, falling back to the team and map with the most rounds. */
export function useScoutSelection(sample: Keyed[], preferred?: PreferredSelection) {
  const [pick, setPick] = useState<ScoutPick>(() => preferred ?? {})
  return useSelection(sample, pick, (next) => setPick({ ...next, side: next.side ?? pick.side }), false)
}

interface ScoutPick { team?: string; map?: string; side?: ScoutSide }

// `setPick` gets a side only when the user chose one.
function useSelection(sample: Keyed[], pick: ScoutPick, setPick: (next: ScoutPick) => void, keepMissing: boolean) {

  const totals = useMemo(() => {
    const t = new Map<string, number>()
    const add = (k: string, n: number) => t.set(k, (t.get(k) ?? 0) + n)
    for (const r of sample) {
      add(r.team, r.n)
      add(`${r.team}|${r.map}`, r.n)
      add(`${r.team}|${r.map}|${r.side}`, r.n)
    }
    return t
  }, [sample])
  const n = (...k: string[]) => totals.get(k.join('|')) ?? 0

  const teams = [...new Set(sample.map((r) => r.team))].filter((t) => n(t) > 0).sort((a, b) => n(b) - n(a))
  if (keepMissing && pick.team && !teams.includes(pick.team)) teams.push(pick.team)
  const team = pick.team && teams.includes(pick.team) ? pick.team : teams[0]
  const mapsOf = (t: string) => [...new Set(sample.filter((r) => r.team === t).map((r) => r.map))]
    .filter((m) => n(t, m) > 0).sort((a, b) => n(t, b) - n(t, a))
  const maps = team ? mapsOf(team) : []
  if (keepMissing && pick.map && !maps.includes(pick.map)) maps.push(pick.map)
  const map = pick.map && maps.includes(pick.map) ? pick.map : maps[0]
  const sideN = Object.fromEntries(SIDES.map((s) => [s, team && map ? n(team, map, s) : 0])) as Record<ScoutSide, number>
  const side = pick.side ?? (sideN.defense > sideN.attack ? 'defense' : 'attack')

  return {
    selection: team && map ? ({ team, map, side } as Selection) : null,
    teams, maps, sideN,
    teamN: (t: string) => n(t),
    mapN: (m: string) => (team ? n(team, m) : 0),
    setTeam: (t: string) => setPick({ team: t, map: mapsOf(t)[0] }),
    setMap: (m: string) => setPick({ team, map: m }),
    setSide: (s: ScoutSide) => setPick({ team, map, side: s }),
  }
}

export type ScoutSelectionState = ReturnType<typeof useSelection>
