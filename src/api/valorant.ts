// valorant-api.com v1 client (public API, no authentication required)
const BASE_URL = 'https://valorant-api.com/v1'
export const LANGUAGE = 'en-US'

interface ApiResponse<T> {
  status: number
  data: T
  error?: string
}

async function get<T>(path: string, params: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
  const query = new URLSearchParams({ language: LANGUAGE, ...params })
  const res = await fetch(`${BASE_URL}${path}?${query}`, { signal })
  // Preserve the error message from JSON error responses.
  const body = (await res.json().catch(() => null)) as ApiResponse<T> | null
  if (!res.ok || !body || body.status !== 200) {
    throw new Error(body?.error ?? `API request failed (${res.status}): ${path}`)
  }
  return body.data
}

// ---------- Agents ----------
export type AbilitySlot = 'Ability1' | 'Ability2' | 'Grenade' | 'Ultimate' | 'Passive'

export interface Ability {
  slot: AbilitySlot
  displayName: string
  description: string
  displayIcon: string | null
}

export interface Role {
  uuid: string
  displayName: string
  description: string
  displayIcon: string
}

export interface Agent {
  uuid: string
  displayName: string
  description: string
  displayIcon: string
  fullPortrait: string | null
  background: string | null
  backgroundGradientColors: string[]
  role: Role | null
  abilities: Ability[]
}

export const fetchAgents = (signal?: AbortSignal) =>
  get<Agent[]>('/agents', { isPlayableCharacter: 'true' }, signal)

// ---------- Maps ----------
export interface Callout {
  regionName: string
  superRegionName: string
  location: { x: number; y: number; z: number }
}

export interface GameMap {
  uuid: string
  displayName: string
  tacticalDescription: string | null
  coordinates: string | null
  displayIcon: string | null
  listViewIcon: string | null
  splash: string | null
  xMultiplier: number
  yMultiplier: number
  xScalarToAdd: number
  yScalarToAdd: number
  callouts: Callout[] | null
}

export const fetchMaps = (signal?: AbortSignal) => get<GameMap[]>('/maps', {}, signal)

/** Competitive maps have a site (A/B/C) description and a minimap. */
export const isCompetitiveMap = (m: GameMap) => Boolean(m.tacticalDescription && m.displayIcon)

/**
 * Convert world coordinates to minimap (displayIcon) ratios (0–1).
 * This community formula uses each map's multipliers and offsets, with x and y swapped.
 * It is not documented by the API; Lotus callout positions were checked visually.
 */
export function toMinimapRatio(map: GameMap, loc: { x: number; y: number }) {
  return {
    x: loc.y * map.xMultiplier + map.xScalarToAdd,
    y: loc.x * map.yMultiplier + map.yScalarToAdd,
  }
}

// ---------- Weapons ----------
export interface DamageRange {
  rangeStartMeters: number
  rangeEndMeters: number
  headDamage: number
  bodyDamage: number
  legDamage: number
}

export interface WeaponStats {
  fireRate: number
  magazineSize: number
  runSpeedMultiplier: number
  equipTimeSeconds: number
  reloadTimeSeconds: number
  firstBulletAccuracy: number
  wallPenetration: string
  damageRanges: DamageRange[]
}

export interface Weapon {
  uuid: string
  displayName: string
  category: string
  displayIcon: string
  weaponStats: WeaponStats | null
  shopData: { cost: number; categoryText: string } | null
}

export const fetchWeapons = (signal?: AbortSignal) => get<Weapon[]>('/weapons', {}, signal)
