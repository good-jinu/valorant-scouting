// Client for the analysis API (server/index.mjs). The data comes from cloud9-hackathon
// (`mise run export-api`) and is aggregated: no raw match events reach the browser.

const BASE = '/api/analysis'

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}/${path}`, { signal })
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: string } | null
    throw new Error(body?.error ?? `request failed (${res.status}): ${path}`)
  }
  return (await res.json()) as T
}

// ---------- Types (mirror scripts/export_api.py) ----------

export interface Overview {
  kpis: {
    games: number
    series: number
    rounds: number
    attacker_win_rate: number
    c9_games: number
    c9_wins: number
  }
  games_per_map: { map: string; games: number }[]
  c9_map: { map: string; games: number; wins: number }[]
  attacker_by_map: { map: string; att_win: number; rounds: number }[]
  win_types: { win_type: string; side: 'attacker' | 'defender'; share: number; n: number }[]
  plant: { planted: boolean; att_win: number; n: number }[]
  first_kill: { conv: number; n: number }
  pistol: { round: number; won_round: number; lost_round: number; n: number }[]
}

export interface TeamRow {
  team_id: string
  name: string
  games: number
  wins: number
  win_rate: number
  cloud9: boolean
}

export type Teams = Record<'VCT/Masters' | 'Game Changers', TeamRow[]>

export type BuyType = 'Eco' | 'Half' | 'Force' | 'Full'

export interface Economy {
  buy_matrix: { buy: BuyType; opp_buy: BuyType; win_rate: number; n: number }[]
  buy_order: BuyType[]
  force_curve: ({ money_bin: number; n: number } & Record<BuyType, number>)[]
  force_by_team: { name: string; n: number; force_rate: number; cloud9: boolean }[]
}

export interface Agents {
  agents: { agent: string; kills_per_round: number; deaths_per_round: number; kd: number; roster_rounds: number }[]
  picks: { agent: string; picks: number; pick_rate: number; win_rate: number }[]
}

export interface Loadouts {
  buy_order: string[]
  weapon_mix: { buy: string; weapon: string; share: number }[]
  vandal_by_map: { map: string; side: 'attacker' | 'defender'; vandal_share: number; n: number }[]
  kit_vct: { name: string; n: number; heavy_shield: number; vandal_share: number; win_rate: number; cloud9: boolean }[]
}

export interface MapsIndex {
  maps: { map: string; games: number; radar: { x: number; y: number; xa: number; ya: number } }[]
}

export type Grid = number[][]

export const LAYER_KEYS = ['kill_cloud9', 'kill_other', 'death', 'plant_cloud9', 'plant_other'] as const
export type LayerKey = (typeof LAYER_KEYS)[number]

export interface MapPositions {
  map: string
  bins: number
  layers: Record<LayerKey, Grid>
  skills: { id: string; label: string; agent?: string | null; n: number; cloud9: Grid; other: Grid }[]
}

export interface Meta {
  generated_at: string
  games: number
  rounds: number
  positions: number
  note: string
}

// ---------- Fetchers (module-level so useFetch keeps stable references) ----------

export const fetchMeta = (signal?: AbortSignal) => getJson<Meta>('meta', signal)
export const fetchOverview = (signal?: AbortSignal) => getJson<Overview>('overview', signal)
export const fetchTeams = (signal?: AbortSignal) => getJson<Teams>('teams', signal)
export const fetchEconomy = (signal?: AbortSignal) => getJson<Economy>('economy', signal)
export const fetchAgentStats = (signal?: AbortSignal) => getJson<Agents>('agents', signal)
export const fetchLoadouts = (signal?: AbortSignal) => getJson<Loadouts>('loadouts', signal)
export const fetchMapsIndex = (signal?: AbortSignal) => getJson<MapsIndex>('maps', signal)
export const fetchMapPositions = (map: string, signal?: AbortSignal) =>
  getJson<MapPositions>(`positions/${encodeURIComponent(map)}`, signal)

export const radarUrl = (map: string) => `/api/radar/${encodeURIComponent(map)}.png`

// ---------- Display helpers ----------

export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
