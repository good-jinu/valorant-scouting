// Shape of GET /api/scouting/brief. Types only, shared by the server and the client.

export type BriefSide = 'all' | 'attacker' | 'defender'

/** A count over its denominator. Every share in the brief is sent as one, never as a bare percentage. */
export interface Tally { k: number; n: number }

/** One round to open in the VOD. */
export interface RoundRef { date: string; event: string; opponent: string; map: string; round: number; won: boolean }

/** How current a habit is. The cutoff is 90 days before the newest match in the database. */
export interface History {
  /** Date of the newest round that shows the habit. */
  lastSeen: string
  /** The same count over the last 90 days. Null when the team has no such rounds to compare with. */
  recent: Tally | null
  /** `absent`: the situation has not come up in the last 90 days. `changed`: the share moved clearly. */
  trend: 'changed' | 'absent' | null
}

export interface Insight {
  id: string
  topic: 'operator' | 'utility' | 'economy' | 'sites'
  /** What they do, as one sentence with its numbers. */
  text: string
  /** The same without numbers, for habits that can lead the page. */
  claim?: string
  tally: Tally
  /** The same count for every other team on this map and side. */
  baseline?: Tally
  /** What the numbers count. */
  unit: string
  rounds: RoundRef[]
  history: History
  /** Where on the map it happens. Only utility habits have one place. */
  spot?: HabitSpot
}

export interface HabitSpot {
  agent: string; ability: string; zone: string
  /** A real cast in the middle of the group, per side it is cast on, most rounds first. */
  at: { side: 'attacker' | 'defender'; x: number; y: number }[]
}

/** The one habit the page opens on. */
export interface Lead {
  insight: string
  /** The answer that goes with it, if there is one. */
  answer: string | null
  /** `current`: `tally` counts the last 90 days. `old`: too few recent rounds, so it counts the whole period. */
  status: 'current' | 'old'
  tally: Tally
}

export interface Answer {
  id: string; text: string; evidence: string; n: number
  /** The insight it answers. */
  habit?: string
  /** Set when the suggestion rests on one habit; `unit` names what its counts are out of. */
  history?: History & { unit: string }
}

export interface HitPoint { x: number; y: number; zone: string; bucket: number; player: string; count: number }

export interface OperatorBrief {
  /** Rounds that started with at least one Operator, over rounds that are not pistol rounds. */
  presence: Tally
  /** The same for every other team on this map and side. */
  baseline: Tally
  byBuy: { buy: string; presence: Tally }[]
  holders: { player: string; agent: string; rounds: number; allMaps: number }[]
  /** Consecutive Operator rounds of one game in which the holder changed. */
  shifts: Tally
  hits: HitPoint[]
  zones: { zone: string; hits: number; rounds: number; buckets: number[]; refs: RoundRef[] }[]
  buckets: number[]
  /** Defensive hits from closer to the attacker spawn than to the defender spawn (straight line). */
  forward: Tally | null
  /** Rounds won when an Operator holder died in the first 40 seconds, and in all other Operator rounds. */
  winHolderDiedEarly: Tally
  winOtherwise: Tally
  deaths: { zone: string; count: number }[]
  deathWeapons: { weapon: string; count: number }[]
}

export interface UtilityBrief {
  ability: string
  category: UtilityCategory
  agent: string
  /** Rounds in which the team played this agent. */
  agentRounds: number
  casts: number
  players: string[]
  zones: { zone: string; rounds: number; refs: RoundRef[] }[]
  /** 32x32 cast counts in radar space, row 0 at the top. */
  grid: number[][]
}
export type UtilityCategory = 'placeable' | 'recon' | 'smoke' | 'stall' | 'flash'

export interface Brief {
  team: { id: string; name: string }
  map: string
  side: BriefSide
  sample: {
    rounds: number; matches: number; from: string; to: string; won: number
    /** Rounds left out of position and timing metrics because the feed is sampled at 1 Hz. */
    lowRateRounds: number; positionRounds: number; includesLowRate: boolean
    /** Rounds in the last 90 days of the database. */
    recentRounds: number
  }
  lead: Lead | null
  insights: Insight[]
  answers: Answer[]
  operator: OperatorBrief
  utility: UtilityBrief[]
  economy: { buy: string; rounds: number; won: number }[]
  sites: { site: string; plants: number; won: number }[]
}

/** One place an agent repeatedly casts one ability from. */
export interface SetupSpot {
  agent: string; ability: string; zone: string
  /** Rounds with a cast from here, over rounds with the agent. */
  tally: Tally
  /** A real cast in the middle of the group, in 0-1 minimap ratios. */
  x: number; y: number
  refs: RoundRef[]
}

/** Where a team casts from on one side of a map. */
export interface SetupSide {
  /** `current`: the last 90 days. `old`: too few rounds there, so the whole period. Null without rounds. */
  status: 'current' | 'old' | null
  rounds: number
  /** Rounds of the same period left out because the feed is sampled at 1 Hz. */
  leftOut: number
  from: string; to: string
  /** Most played first. */
  agents: { agent: string; rounds: number }[]
  /** Agents of the whole period that the last 90 days no longer show. */
  dropped: string[]
  spots: SetupSpot[]
  casts: { agent: string; x: number; y: number }[]
}

/** Shape of GET /api/scouting/setup. */
export interface Setup { attacker: SetupSide; defender: SetupSide }
