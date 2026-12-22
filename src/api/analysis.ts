// Client for the analysis API (server/index.mjs). The data comes from cloud9-hackathon
// (`mise run export-api`) and is aggregated: no raw match events reach the browser.

import { fetchApiJson } from './errors.ts'

const BASE = '/api/analysis'

async function getJson<T>(path: string, signal?: AbortSignal): Promise<T> {
  return fetchApiJson<T>(`${BASE}/${path}`, signal)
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

// ---------- VAL-12 optional scouting views (mock contract, VAL-6 pending) ----------
// A missing view resolves to null (empty state), never throws.
// Field meanings the panels rely on (the exporter must match them):
// - n: rounds in the group. EconScoutingRow is one buy type x site cell, so its n values add up per
//   buy type; OperatorRow and BuyTacticsRow carry the whole buy type's n.
// - site: on attack, the site of the team's round; on defense, the site the opponent hit
//   (plant_rate on defense = opponent planted). 'none' = no plant, or a plant without a known site.
// - Buy types leave out pistols, overtime and Bonus (the round after a won pistol).
// - avg_weapon_spend and avg_shield_spend are per player: list prices of what they held.
// - avg_pre_plant_utility is null when every round came from a 1 Hz feed.
// - operator_survival_rate: the team still has an Operator when the next buy phase opens. Rounds
//   12 and 24 have no next round. next_round splits the same rounds; buys are shares of its n.
// - first_contact: area of the round's first kill, where the victim stood. Full-rate feeds only.
// - operator_kills_per_round: Operator kills per round in which the team had an Operator.
// - kill_positions x/y: 0-1 ratios of the valorant-api.com map displayIcon, x right and y down.

export type ScoutBuyType = 'eco' | 'force' | 'half' | 'full'
export type ScoutSide = 'attack' | 'defense'
export type ScoutSite = 'A' | 'B' | 'C' | 'mid' | 'spawn' | 'none'

export interface ScoutBundleMeta {
  schema_version: 1
  generated_at: string
  source: string
  exclusions: string[]
  // Operator view only: 'verified' when every kill in kill_positions is attributed to the
  // Operator by the source's weapon field. Anything else hides the position map.
  weapon_attribution?: 'verified' | 'unverified'
}

interface Sampled { n: number; low_sample: boolean }

export interface EconScoutingRow extends Sampled {
  team: string; map: string; side: ScoutSide; buy_type: ScoutBuyType; site: ScoutSite
  plant_rate: number; round_win_rate: number
  avg_plant_time_sec: number | null; avg_pre_plant_utility: number | null
}
export interface CreditBucketRow extends Sampled {
  team: string; map: string; side: ScoutSide
  starting_credit_min: number; starting_credit_max: number
  force_rate: number; eco_rate: number
}
export interface PistolRow extends Sampled {
  team: string; map: string; side: ScoutSide
  avg_weapon_spend: number; avg_shield_spend: number
  avg_ability_charges_used: number
  sheriff_rate: number; light_shield_rate: number
}
export interface EconScouting {
  meta: ScoutBundleMeta; rows: EconScoutingRow[]
  credit_buckets: CreditBucketRow[]; pistol: PistolRow[]
}
export interface BuyTacticsRow extends Sampled {
  team: string; map: string; side: ScoutSide; buy_type: ScoutBuyType
  tactic_tag: string; tag_rate: number
  evidence: { site: ScoutSite; plant_rate: number; avg_pre_plant_utility: number | null; avg_plant_time_sec: number | null }
  first_contact?: Sampled & { rates: Partial<Record<ScoutSite, number>> }
  counter: string
}
export interface BuyTactics { meta: ScoutBundleMeta; rows: BuyTacticsRow[] }
export interface NextRound { n: number; win_rate: number; buys?: Partial<Record<ScoutBuyType, number>> }
export interface OperatorRow extends Sampled {
  team: string; map: string; side: ScoutSide; buy_type: ScoutBuyType
  operator_round_rate: number; operator_kills_per_round: number
  operator_survival_rate: number
  first_engagement_site_rates: Partial<Record<ScoutSite, number>>
  kill_positions: { x: number; y: number; site: ScoutSite; count: number }[]
  /** Absent in older bundles; the panel then omits the table. */
  next_round?: { kept: NextRound; lost: NextRound }
}
export interface OperatorScouting { meta: ScoutBundleMeta; rows: OperatorRow[] }

async function getOptional<T>(path: string, signal?: AbortSignal): Promise<T | null> {
  const body = await getJson<T | { empty: true }>(path, signal)
  return body && typeof body === 'object' && 'empty' in body ? null : (body as T)
}

export const fetchEconScouting = (signal?: AbortSignal) => getOptional<EconScouting>('econ_scouting', signal)
export const fetchBuyTactics = (signal?: AbortSignal) => getOptional<BuyTactics>('buy_tactics', signal)
export const fetchOperatorScouting = (signal?: AbortSignal) => getOptional<OperatorScouting>('operator', signal)

// ---------- Display helpers ----------

export const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)
