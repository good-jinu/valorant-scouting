// Writes server/fixtures/scouting-mock.json: a synthetic bundle for the three optional scouting
// views (econ_scouting, buy_tactics, operator). Every number comes from a seeded random generator,
// not from match data, so the file is safe to commit. Team names start with "MOCK".
//
//   node scripts/make-scouting-mock.ts
//
// Kill positions are placed near valorant-api.com callouts (public static map data), converted to
// 0-1 ratios of the map's displayIcon image with the same formula as src/api/valorant.ts.

import { writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type {
  BuyTacticsRow, CreditBucketRow, EconScoutingRow, OperatorRow, PistolRow, ScoutBuyType, ScoutSide, ScoutSite,
} from '../src/api/analysis.ts'

const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'server', 'fixtures', 'scouting-mock.json')
const LOW_SAMPLE = 10

// mulberry32: small seeded PRNG so the fixture is reproducible.
let seed = 0x5c0ff7
function rand() {
  seed = (seed + 0x6d2b79f5) | 0
  let t = seed
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const between = (lo: number, hi: number) => lo + rand() * (hi - lo)
const round = (v: number, digits = 3) => Number(v.toFixed(digits))
const normalize = (w: number[]) => {
  const s = w.reduce((a, b) => a + b, 0)
  return w.map((x) => x / s)
}
// Split n into integer parts by weights (largest remainder).
function split(n: number, weights: number[]): number[] {
  const share = normalize(weights).map((w) => w * n)
  const parts = share.map(Math.floor)
  const order = share.map((s, i) => [s - Math.floor(s), i]).sort((a, b) => b[0] - a[0])
  const deficit = n - parts.reduce((a, b) => a + b, 0)
  for (let k = 0; k < deficit; k++) parts[order[k][1]]++
  return parts
}

interface Callout { superRegionName: string; location: { x: number; y: number } }
interface ApiMap {
  displayName: string; xMultiplier: number; yMultiplier: number
  xScalarToAdd: number; yScalarToAdd: number; callouts: Callout[] | null
}

const MAPS = { ascent: ['A', 'B', 'mid'], lotus: ['A', 'B', 'C', 'mid'] } as const satisfies Record<string, ScoutSite[]>
type MapName = keyof typeof MAPS
const TEAMS: { team: string; maps: MapName[]; rounds: [number, number] }[] = [
  { team: 'MOCK Alpha', maps: ['ascent', 'lotus'], rounds: [44, 62] },
  { team: 'MOCK Bravo', maps: ['lotus', 'ascent'], rounds: [36, 54] },
  // Thin coverage on purpose: every row is low-sample and attack on Ascent has no rounds.
  { team: 'MOCK Charlie', maps: ['ascent'], rounds: [6, 9] },
]
const BUYS: ScoutBuyType[] = ['eco', 'force', 'half', 'full']
const SIDES: ScoutSide[] = ['attack', 'defense']

const res = await fetch('https://valorant-api.com/v1/maps')
const apiMaps = ((await res.json()) as { data: ApiMap[] }).data
const anchors = new Map<string, { x: number; y: number }[]>()
for (const name of Object.keys(MAPS)) {
  const m = apiMaps.find((a) => a.displayName.toLowerCase() === name)
  if (!m?.callouts) throw new Error(`valorant-api has no callouts for ${name}`)
  for (const c of m.callouts) {
    const site = c.superRegionName === 'Mid' ? 'mid' : c.superRegionName
    const key = `${name}:${site}`
    const ratio = { x: c.location.y * m.xMultiplier + m.xScalarToAdd, y: c.location.x * m.yMultiplier + m.yScalarToAdd }
    anchors.set(key, [...(anchors.get(key) ?? []), ratio])
  }
}

const rows: EconScoutingRow[] = []
const credit_buckets: CreditBucketRow[] = []
const pistol: PistolRow[] = []
const tactics: BuyTacticsRow[] = []
const operator: OperatorRow[] = []

const BUY_SHARE: Record<ScoutBuyType, [number, number]> = { eco: [0.12, 0.22], force: [0.1, 0.2], half: [0.06, 0.12], full: [0.5, 0.65] }
const OP_RATE: Record<ScoutBuyType, [number, number]> = { eco: [0, 0.04], force: [0.05, 0.15], half: [0.1, 0.25], full: [0.4, 0.7] }
const WIN: Record<ScoutBuyType, [number, number]> = { eco: [0.08, 0.3], force: [0.25, 0.45], half: [0.3, 0.5], full: [0.45, 0.68] }
const UTIL: Record<ScoutBuyType, [number, number]> = { eco: [0.5, 2], force: [2, 4], half: [2.5, 5], full: [5, 9] }
const BUCKETS: [number, number][] = [[0, 9999], [10000, 14999], [15000, 19999], [20000, 24999], [25000, 45000]]

for (const { team, maps, rounds } of TEAMS) {
  for (const map of maps) {
    const sites: ScoutSite[] = [...MAPS[map], 'none']
    for (const side of SIDES) {
      const total = team === 'MOCK Charlie' && side === 'attack' ? 0 : Math.round(between(...rounds))
      if (total === 0) continue
      const perBuy = split(total, BUYS.map((b) => between(...BUY_SHARE[b])))

      BUYS.forEach((buy, bi) => {
        const n = perBuy[bi]
        if (n === 0) return
        // Eco rounds concentrate on one site; bought rounds spread out.
        const favored = Math.floor(rand() * (sites.length - 1))
        const weights = sites.map((s, i) => (s === 'none' ? 0.15 : i === favored ? (buy === 'eco' ? 3 : 1.6) : 1))
        const perSite = split(n, weights)
        const buyRows: EconScoutingRow[] = []
        sites.forEach((site, si) => {
          const sn = perSite[si]
          if (sn === 0) return
          const plant = site === 'none' ? 0 : between(buy === 'eco' ? 0.3 : 0.55, buy === 'eco' ? 0.6 : 0.9)
          const row: EconScoutingRow = {
            team, map, side, buy_type: buy, site, n: sn, low_sample: sn < LOW_SAMPLE,
            plant_rate: round(plant),
            round_win_rate: round(between(...WIN[buy])),
            avg_plant_time_sec: plant === 0 ? null : round(between(buy === 'eco' ? 22 : 35, buy === 'eco' ? 40 : 70), 1),
            avg_pre_plant_utility: round(between(...UTIL[buy]), 1),
          }
          rows.push(row)
          buyRows.push(row)
        })

        // Tactic tags read off the evidence of the most frequent site for this buy.
        const top = buyRows.filter((r) => r.site !== 'none').sort((a, b) => b.n - a.n)[0] ?? buyRows[0]
        const share = top.n / n
        const tags: { tag: string; counter: string }[] = []
        if (side === 'attack') {
          if (top.avg_plant_time_sec !== null && top.avg_plant_time_sec < 40)
            tags.push({ tag: `Fast hit ${top.site}`, counter: `Stack or hold an early off-angle on ${top.site} in ${buy} rounds` })
          if ((top.avg_pre_plant_utility ?? 0) >= 5)
            tags.push({ tag: `Utility-heavy ${top.site} execute`, counter: `Delay with retake utility instead of contesting the execute` })
          if (tags.length === 0) tags.push({ tag: `Default, ${top.site} lean`, counter: `Keep a rotator ready for a late ${top.site} hit` })
        } else {
          tags.push(share >= 0.4
            ? { tag: `Stack ${top.site}`, counter: `Fake ${top.site}, then hit the other site` }
            : { tag: 'Standard spread', counter: 'Win early picks; no stacked site to punish' })
        }
        for (const t of tags) {
          tactics.push({
            team, map, side, buy_type: buy, n, low_sample: n < LOW_SAMPLE,
            tactic_tag: t.tag, tag_rate: round(Math.min(0.95, share + between(0, 0.2))),
            evidence: {
              site: top.site, plant_rate: top.plant_rate,
              avg_pre_plant_utility: top.avg_pre_plant_utility, avg_plant_time_sec: top.avg_plant_time_sec,
            },
            counter: t.counter,
          })
        }

        // Operator rounds and kill positions near the callouts of the sites it fights on.
        const opRate = round(between(...OP_RATE[buy]))
        const opRounds = Math.round(opRate * n)
        const kpr = opRounds === 0 ? 0 : round(between(0.4, 1.3), 2)
        const engageSites = MAPS[map] as readonly ScoutSite[]
        const engage = opRounds === 0 ? [] : normalize(engageSites.map(() => between(0.2, 1)))
        const kills = Math.round(kpr * opRounds)
        const perEngage = opRounds === 0 ? [] : split(kills, engage)
        const kill_positions: OperatorRow['kill_positions'] = []
        engageSites.forEach((site, i) => {
          let left = perEngage[i] ?? 0
          const spots = anchors.get(`${map}:${site}`) ?? []
          while (left > 0 && spots.length > 0) {
            const a = spots[Math.floor(rand() * spots.length)]
            const count = Math.min(left, 1 + Math.floor(rand() * 3))
            kill_positions.push({ x: round(a.x + between(-0.02, 0.02)), y: round(a.y + between(-0.02, 0.02)), site, count })
            left -= count
          }
        })
        const survival = opRounds === 0 ? 0 : round(between(0.3, 0.75))
        const kept = Math.round(opRounds * survival)
        operator.push({
          team, map, side, buy_type: buy, n, low_sample: n < LOW_SAMPLE,
          operator_round_rate: round(opRounds / n),
          operator_kills_per_round: kpr,
          operator_survival_rate: survival,
          next_round: {
            kept: { n: kept, win_rate: kept === 0 ? 0 : round(between(0.5, 0.75)) },
            lost: { n: opRounds - kept, win_rate: opRounds - kept === 0 ? 0 : round(between(0.2, 0.45)) },
          },
          first_engagement_site_rates: Object.fromEntries(engageSites.map((s, i) => [s, round(engage[i] ?? 0)]).filter(([, v]) => v)),
          kill_positions,
        })
      })

      // Buy decision by starting team credits (pistols excluded).
      split(total, [3, 2, 2, 2, 4]).forEach((n, i) => {
        if (n === 0) return
        const [lo, hi] = BUCKETS[i]
        const eco = [0.85, 0.35, 0.15, 0.05, 0][i] * between(0.8, 1.1)
        const force = Math.min(1 - eco, [0.1, 0.5, 0.55, 0.3, 0.05][i] * between(0.8, 1.2))
        credit_buckets.push({
          team, map, side, n, low_sample: n < LOW_SAMPLE,
          starting_credit_min: lo, starting_credit_max: hi,
          force_rate: round(force), eco_rate: round(Math.min(1, eco)),
        })
      })

      const pistols = team === 'MOCK Charlie' ? 2 : Math.round(between(5, 8))
      pistol.push({
        team, map, side, n: pistols, low_sample: pistols < LOW_SAMPLE,
        avg_weapon_spend: Math.round(between(500, 1600)),
        avg_shield_spend: Math.round(between(400, 1500)),
        avg_ability_charges_used: round(between(4, 9), 1),
        sheriff_rate: round(between(0, 0.3)), light_shield_rate: round(between(0.2, 0.8)),
      })
    }
  }
}

const meta = {
  schema_version: 1 as const,
  generated_at: '2026-12-21T00:00:00Z',
  source: 'MOCK fixture (scripts/make-scouting-mock.ts): synthetic numbers, not match data',
  exclusions: [
    'pistol rounds are excluded from buy-type rows',
    'overtime rounds are excluded',
    'VCT Americas 2025 (1-second sampling) is excluded from timing and position metrics only',
  ],
}
const bundle = {
  econ_scouting: { meta, rows, credit_buckets, pistol },
  buy_tactics: { meta, rows: tactics },
  // Synthetic positions: marked verified only so the MOCK layout can show the map.
  operator: { meta: { ...meta, weapon_attribution: 'verified' }, rows: operator },
}
writeFileSync(OUT, JSON.stringify(bundle, null, 1) + '\n')
console.log(`wrote ${OUT}: ${rows.length} econ rows, ${tactics.length} tactic rows, ${operator.length} operator rows`)
