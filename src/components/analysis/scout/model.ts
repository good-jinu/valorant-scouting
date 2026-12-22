import { useMemo, useState } from 'react'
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

export function useScoutSelection(sample: Keyed[], preferred?: PreferredSelection) {
  const [pick, setPick] = useState<{ team?: string; map?: string; side?: ScoutSide }>(() => preferred ?? {})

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
  const team = pick.team && teams.includes(pick.team) ? pick.team : teams[0]
  const maps = team
    ? [...new Set(sample.filter((r) => r.team === team).map((r) => r.map))].filter((m) => n(team, m) > 0).sort((a, b) => n(team, b) - n(team, a))
    : []
  const map = pick.map && maps.includes(pick.map) ? pick.map : maps[0]
  const sideN = Object.fromEntries(SIDES.map((s) => [s, team && map ? n(team, map, s) : 0])) as Record<ScoutSide, number>
  const side = pick.side ?? (sideN.defense > sideN.attack ? 'defense' : 'attack')

  return {
    selection: team && map ? ({ team, map, side } as Selection) : null,
    teams, maps, sideN,
    teamN: (t: string) => n(t),
    mapN: (m: string) => (team ? n(team, m) : 0),
    setTeam: (t: string) => setPick({ team: t, side: pick.side }),
    setMap: (m: string) => setPick({ team, map: m, side: pick.side }),
    setSide: (s: ScoutSide) => setPick({ team, map, side: s }),
  }
}

export type ScoutSelectionState = ReturnType<typeof useScoutSelection>
