import { useMemo, useState } from 'react'
import type { HabitSpot, RoundRef, Setup, SetupSide, SetupSpot, Tally } from '../../../api/brief-types'
import { fetchApiJson } from '../../../api/errors'
import { fetchAgents, fetchMaps, type Agent } from '../../../api/valorant'
import { useFetch } from '../../../hooks/useFetch'
import { ErrorMessage, Loading } from '../../Status'
import { mapName } from '../labels'
import { LOW_SAMPLE } from './model'
import { RoundList } from './shared'

// The opponent's usual setup on both sides of one map: where each agent repeatedly casts from.
// The habit that leads the page below is always one of the pins.

/** The leading habit, when it has a place on the map. */
export interface LeadSpot extends HabitSpot { side: 'all' | 'attacker' | 'defender'; tally: Tally; old: boolean; refs: RoundRef[] }

const SIDES = ['attacker', 'defender'] as const
/** From this share on, a spot is called out in red. */
const HOT = 0.6
const plain = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const label = (s: string) => s.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
const rate = (s: SetupSpot) => s.tally.k / s.tally.n
const percent = (s: SetupSpot) => `${Math.round(100 * rate(s))}%`
const idOf = (s: SetupSpot) => `${s.agent}|${s.ability}|${s.zone}`

type Icons = Map<string, { agent: string; abilities: Map<string, string> }>
const iconsOf = (agents: Agent[]): Icons => new Map(agents.map((a) => [plain(a.displayName), {
  agent: a.displayIcon, abilities: new Map(a.abilities.flatMap((b) => (b.displayIcon ? [[plain(b.displayName), b.displayIcon]] : []))),
}]))

/**
 * The pin of the leading habit on one side. The setup nearly always has the same spot. When it has not,
 * because the habit rests on older rounds than the map, the habit's own numbers are drawn.
 */
function leadPin(lead: LeadSpot | null, setup: Setup, side: 'attacker' | 'defender'): SetupSpot | null {
  if (!lead || (lead.side !== 'all' && lead.side !== side)) return null
  const same = (s: SetupSide) => s.spots.find((x) => x.agent === lead.agent && x.ability === lead.ability && x.zone === lead.zone)
  const found = same(setup[side])
  if (found) return found
  // For both sides together, one pin is enough: draw it where the habit shows most.
  if (SIDES.some((s) => (lead.side === 'all' || lead.side === s) && same(setup[s])) || lead.at[0]?.side !== side) return null
  const { agent, ability, zone, tally, refs, at } = lead
  return { agent, ability, zone, tally, refs, x: at[0].x, y: at[0].y }
}

/** The five most played agents, at most two spots each, so the first look stays readable. */
function overview(side: SetupSide) {
  const five = new Set(side.agents.slice(0, 5).map((a) => a.agent))
  const used = new Map<string, number>()
  return side.spots.filter((s) => {
    const n = (used.get(s.agent) ?? 0) + 1
    used.set(s.agent, n)
    return five.has(s.agent) && n <= 2
  })
}

/**
 * Moves pins apart just enough to read them. The true spot stays marked, and the leading habit does not move.
 * A crowded corner can leave no room one way, so three ways are tried and the one with the least overlap,
 * then the shortest moves, is kept. Units are 0-1 of the map.
 */
function spread(spots: SetupSpot[], fixed: SetupSpot | null) {
  const tries = (['short', 'x', 'y'] as const).map((way) => {
    const pins = spots.map((spot) => ({ spot, x: spot.x, y: spot.y }))
    let overlap = 0
    for (let pass = 0; pass < 200; pass++) {
      overlap = 0
      for (let i = 1; i < pins.length; i++) for (let j = 0; j < i; j++) {
        const a = pins[i], b = pins[j]
        const dx = a.x - b.x, dy = a.y - b.y
        const gapX = 0.115 - Math.abs(dx), gapY = 0.135 - Math.abs(dy)
        if (gapX <= 0 || gapY <= 0) continue
        // Under a hundredth of the map is not visible.
        overlap += Math.max(0, Math.min(gapX, gapY) - 0.01)
        const moveA = a.spot === fixed ? 0 : 1, moveB = b.spot === fixed ? 0 : 1
        if (way === 'x' || (way === 'short' && gapX < gapY)) { const m = (gapX / 4) * (dx < 0 ? -1 : 1); a.x += m * moveA; b.x -= m * moveB }
        else { const m = (gapY / 4) * (dy < 0 ? -1 : 1); a.y += m * moveA; b.y -= m * moveB }
        for (const p of [a, b]) { p.x = Math.min(0.95, Math.max(0.05, p.x)); p.y = Math.min(0.93, Math.max(0.05, p.y)) }
      }
    }
    const moved = pins.reduce((n, p) => n + Math.hypot(p.x - p.spot.x, p.y - p.spot.y), 0)
    return { pins, cost: overlap * 100 + moved }
  })
  return tries.reduce((a, b) => (b.cost < a.cost ? b : a)).pins
}

export function SetupMaps({ query, map, self, lead }: { query: string; map: string; self: boolean; lead: LeadSpot | null }) {
  const fetcher = useMemo(() => (signal: AbortSignal) => fetchApiJson<Setup>(`/api/scouting/setup?${query}`, signal), [query])
  const state = useFetch(`setup:${query}`, fetcher)
  const maps = useFetch('valorant:maps', fetchMaps)
  const agents = useFetch('agents', fetchAgents)
  const icons = useMemo(() => (agents.status === 'success' ? iconsOf(agents.data) : new Map() as Icons), [agents])
  const [agent, setAgent] = useState<string | null>(null)
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const setup = state.data
  if (SIDES.every((s) => setup[s].rounds === 0)) return null

  const rounds = new Map<string, number>()
  for (const s of SIDES) for (const a of setup[s].agents) rounds.set(a.agent, (rounds.get(a.agent) ?? 0) + a.rounds)
  const played = [...rounds].sort((a, b) => b[1] - a[1]).map(([a]) => a)
  const dropped = [...new Set(SIDES.flatMap((s) => setup[s].dropped))].filter((a) => !rounds.has(a))
  const minimap = maps.status === 'success' ? maps.data.find((m) => m.displayName.toLowerCase() === map)?.displayIcon ?? null : null

  return (
    <section className="setup" aria-label="Usual setup on both sides">
      <div className="setup-agents no-print" role="group" aria-label="Agent">
        <button className={`chip${agent === null ? ' active' : ''}`} aria-pressed={agent === null} onClick={() => setAgent(null)}>
          {played.length > 5 ? 'Top 5 agents' : 'All agents'}
        </button>
        {played.map((a) => (
          <button key={a} className={`chip${agent === a ? ' active' : ''}`} aria-pressed={agent === a} onClick={() => setAgent(agent === a ? null : a)}>
            {icons.get(plain(a)) && <img src={icons.get(plain(a))!.agent} alt="" />}{label(a)}
          </button>
        ))}
        {dropped.length > 0 && <span>Not played in the last 90 days: {dropped.map(label).join(', ')}</span>}
      </div>
      <div className="setup-sides">
        {SIDES.map((s) => (
          <SideMap key={`${s}|${agent}`} side={setup[s]} lead={leadPin(lead, setup, s)} leadOld={lead?.old ?? false} leadTag={self ? 'Hide first' : 'Prepare first'} agent={agent} icons={icons} minimap={minimap} map={map}
            title={`When ${self ? 'we' : 'they'} ${s === 'attacker' ? 'attack' : 'defend'}`} />
        ))}
      </div>
      <p className="hint">
        {lead && <><b className="setup-key">{self ? 'Hide first' : 'Prepare first'}</b> is the habit explained below. </>}
        Percent of rounds with the agent that had a cast from that spot; red is {100 * HOT}% or more, under 25% is not marked.
        {agent && ' Small dots are single casts.'} Pins show where the caster stood, not where the ability landed.
      </p>
    </section>
  )
}

function SideMap({ side, lead, leadOld, leadTag, agent, icons, minimap, map, title }: {
  side: SetupSide; lead: SetupSpot | null; leadOld: boolean; leadTag: string; agent: string | null; icons: Icons; minimap: string | null; map: string; title: string
}) {
  const [open, setOpen] = useState<string | null>(null)
  const spots = useMemo(() => {
    const shown = agent ? side.spots.filter((s) => s.agent === agent) : overview(side)
    return lead && (!agent || lead.agent === agent) ? [lead, ...shown.filter((s) => s !== lead)] : shown
  }, [side, agent, lead])
  const pins = useMemo(() => spread(spots, lead), [spots, lead])
  const toggle = (id: string) => setOpen(open === id ? null : id)
  const opened = spots.find((s) => idOf(s) === open)
  const agentRounds = side.agents.find((a) => a.agent === agent)?.rounds ?? 0
  const count = agent ? agentRounds : side.rounds
  return (
    <section className={`setup-side ${side.status ?? ''}`}>
      <h4>{title}</h4>
      {side.status === null ? <p className="hint">{side.leftOut > 0 ? `${side.leftOut} rounds left out: positions recorded once per second.` : 'No rounds on this side in this period.'}</p> : <>
        <p className="setup-period">
          {side.status === 'old' && <b>Old rounds: </b>}
          {count} rounds{agent && ` with ${label(agent)}`}, {side.status === 'current' ? 'last 90 days' : `${side.from} to ${side.to}`}
          {!agent && side.leftOut > 0 && <span> · {side.leftOut} more left out, positions recorded once per second</span>}
        </p>
        <div className="setup-body">
          <div className="setup-map">
            {minimap ? <img src={minimap} alt={`${mapName(map)} minimap`} draggable={false} /> : <span className="op-map-fallback">Map image unavailable. Spots are listed by name.</span>}
            <svg viewBox="0 0 1 1" aria-hidden="true">
              {agent && side.casts.filter((c) => c.agent === agent).map((c, i) => <circle key={i} className="cast" cx={c.x} cy={c.y} r={0.007} />)}
              {pins.map(({ spot, x, y }) => <g key={idOf(spot)}><line x1={spot.x} y1={spot.y} x2={x} y2={y} /><circle cx={spot.x} cy={spot.y} r={0.007} /></g>)}
            </svg>
            {pins.map(({ spot, x, y }) => {
              const id = idOf(spot), found = icons.get(plain(spot.agent)), ability = found?.abilities.get(plain(spot.ability))
              const face = agent ? ability : found?.agent
              return (
                <button key={id} className={`setup-pin${rate(spot) >= HOT ? ' hot' : ''}${spot === lead ? ' lead' : ''}${open === id ? ' open' : ''}${agent ? ' solo' : ''}`}
                  style={{ left: `${100 * x}%`, top: `${100 * y}%` }} onClick={() => toggle(id)} aria-expanded={open === id}
                  title={`${label(spot.agent)}: ${label(spot.ability)} from ${spot.zone}, ${spot.tally.k}/${spot.tally.n} rounds`}
                  aria-label={`${label(spot.agent)}: ${label(spot.ability)} from ${spot.zone}, ${percent(spot)}${spot === lead ? `, ${leadTag.toLowerCase()}` : ''}`}>
                  <span>
                    {face ? <img src={face} alt="" /> : label(agent ? spot.ability : spot.agent).slice(0, 2)}
                    {!agent && ability && <img className="ability" src={ability} alt="" />}
                  </span>
                  <b>{percent(spot)}</b>
                </button>
              )
            })}
          </div>
          {spots.length === 0
            ? <p className="hint">{agent && agentRounds < LOW_SAMPLE
              ? `Fewer than ${LOW_SAMPLE} rounds with ${label(agent)} on this side.`
              : 'No spot repeats often enough to mark.'}</p>
            : <ul className={`setup-list${agent ? '' : ' short'}`}>
              {spots.map((s) => {
                const id = idOf(s)
                return (
                  <li key={id} className={s === lead ? 'lead' : undefined}>
                    <button onClick={() => toggle(id)} aria-expanded={open === id}>
                      <span>{!agent && `${label(s.agent)}: `}{label(s.ability)}<small>{s.zone}</small>
                        {s === lead && <em>{leadTag}{leadOld && side.status === 'current' && ' · older'}</em>}</span>
                      <span className="num"><b className={rate(s) >= HOT ? 'hot' : undefined}>{percent(s)}</b><small>{s.tally.k}/{s.tally.n}</small></span>
                    </button>
                  </li>
                )
              })}
            </ul>}
        </div>
        {opened && (
          <div className="setup-rounds">
            <h5>
              {label(opened.agent)}: {label(opened.ability)} from {opened.zone}, {opened.tally.k}/{opened.tally.n} rounds
              <span>Rounds to watch{opened.tally.k > opened.refs.length && ' (most recent)'}</span>
            </h5>
            <RoundList refs={opened.refs} />
          </div>
        )}
      </>}
    </section>
  )
}
