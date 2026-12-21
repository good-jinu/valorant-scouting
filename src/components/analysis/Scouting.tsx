import { useEffect, useState } from 'react'
import { fetchApiJson } from '../../api/errors'
import { fetchMaps } from '../../api/valorant'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading, NoData } from '../Status'
import { UtilityByBuyPanel } from './ScoutPanels'
import type { PreferredSelection } from './scout/model'
import { mapName } from './labels'
import { MapHeatmap } from './MapHeatmap'
import { Card } from './ui'

type Side = 'all' | 'attacker' | 'defender'
type Coverage = { team: string; map: string; rounds: number; casts: number }
type Options = { teams: { id: string; name: string }[]; maps: string[]; coverage?: Coverage[] }
type Insight = {
  ability: string
  player: string
  agent: string
  cellX: number
  cellY: number
  rounds: number
  matches: number
  casts: number
  grid: number[][]
}
type Report = { team: string; map: string; side: Side; rounds: number; matches: number; insights: Insight[] }
type State<T> = { status: 'loading' } | { status: 'error'; error: Error } | { status: 'success'; data: T }

function useLocalFetch<T>(url: string): State<T> {
  const [state, setState] = useState<State<T>>({ status: 'loading' })

  useEffect(() => {
    const controller = new AbortController()
    fetchApiJson<T>(url, controller.signal)
      .then((data) => setState({ status: 'success', data }))
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setState({ status: 'error', error: error instanceof Error ? error : new Error(String(error)) })
      })
    return () => controller.abort()
  }, [url])

  return state
}

// Opponent scouting: sentinel cast locations from event-level data, then utility and tactics by
// buy type (VAL-14). The buy-type section follows the selection above when its data has the same
// team and map; otherwise it keeps its own selector and says so.
export function ScoutingPanel() {
  const [preferred, setPreferred] = useState<PreferredSelection | undefined>(undefined)
  return (
    <div className="analysis">
      <CastScouting onSelection={setPreferred} />
      <section className="buy-section">
        <header>
          <h3>Utility and tactics by buy type</h3>
          <p>Tactic tags per economic state, with the observed values behind each tag.</p>
        </header>
        <UtilityByBuyPanel key={preferred ? `${preferred.team}|${preferred.map}|${preferred.side ?? ''}` : 'none'} preferred={preferred} />
      </section>
    </div>
  )
}

function CastScouting({ onSelection }: { onSelection: (s: PreferredSelection | undefined) => void }) {
  const options = useLocalFetch<Options>('/api/scouting/options')
  const [team, setTeam] = useState('')
  const [map, setMap] = useState('')
  const [side, setSide] = useState<Side>('all')
  const resolved = resolveSelection(options.status === 'success' ? options.data : null, team, map)
  const teamName = resolved && options.status === 'success' ? options.data.teams.find((t) => t.id === resolved.team)?.name : undefined
  const buySide = side === 'attacker' ? 'attack' : side === 'defender' ? 'defense' : undefined
  const resolvedMap = resolved?.map
  useEffect(() => {
    onSelection(teamName && resolvedMap ? { team: teamName, map: resolvedMap, side: buySide } : undefined)
  }, [onSelection, teamName, resolvedMap, buySide])

  if (options.status === 'loading') return <Loading />
  if (options.status === 'error') return <ErrorMessage error={options.error} />
  // Only teams and maps with rounds are offered; the default is the most covered pair
  // (coverage arrives sorted: pairs with report-eligible casts first, then by rounds).
  const coverage = (options.data.coverage ?? []).filter((c) => c.rounds > 0)
  const teams = coverage.length
    ? options.data.teams.filter((t) => coverage.some((c) => c.team === t.id))
    : options.data.teams
  if (!teams.length || !options.data.maps.length) return <NoData />

  const currentTeam = teams.some((t) => t.id === team) ? team : (coverage[0]?.team ?? teams[0].id)
  const teamMaps = coverage.length ? coverage.filter((c) => c.team === currentTeam) : options.data.maps.map((m) => ({ team: currentTeam, map: m, rounds: 0, casts: 0 }))
  const currentMap = teamMaps.some((m) => m.map === map) ? map : teamMaps[0].map
  const query = new URLSearchParams({ team: currentTeam, map: currentMap, side }).toString()

  return (
    <>
      <Card title="Opponent scouting" note="Choose a team, map and side to explore recurring sentinel deployable cast locations.">
        <div className="toolbar">
          <label>Team <select className="select" value={currentTeam} onChange={(e) => { setTeam(e.target.value); setMap('') }}>
            {teams.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Map <select className="select" value={currentMap} onChange={(e) => setMap(e.target.value)}>
            {teamMaps.map((m) => <option key={m.map} value={m.map}>{mapName(m.map)}{coverage.length ? ` (${m.rounds} rounds)` : ''}</option>)}
          </select></label>
          <label>Side <select className="select" value={side} onChange={(e) => setSide(e.target.value as Side)}>
            <option value="all">All sides</option>
            <option value="attacker">Attack</option>
            <option value="defender">Defense</option>
          </select></label>
        </div>
      </Card>
      <ScoutingReport key={query} query={query} />
    </>
  )
}

// The same defaults the panel uses, without rendering, so the buy-type section can follow them.
function resolveSelection(data: Options | null, team: string, map: string) {
  if (!data) return null
  const coverage = (data.coverage ?? []).filter((c) => c.rounds > 0)
  const teams = coverage.length ? data.teams.filter((t) => coverage.some((c) => c.team === t.id)) : data.teams
  if (!teams.length || !data.maps.length) return null
  const currentTeam = teams.some((t) => t.id === team) ? team : (coverage[0]?.team ?? teams[0].id)
  const teamMaps = coverage.length ? coverage.filter((c) => c.team === currentTeam).map((c) => c.map) : data.maps
  return { team: currentTeam, map: teamMaps.includes(map) ? map : teamMaps[0] }
}

function ScoutingReport({ query }: { query: string }) {
  const state = useLocalFetch<Report>(`/api/scouting/report?${query}`)
  const maps = useFetch('valorant:maps', fetchMaps)
  const [selected, setSelected] = useState(0)

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const report = state.data
  const insight = report.insights[selected]
  const radar = maps.status === 'success' ? maps.data.find((item) => item.displayName.toLowerCase() === report.map)?.displayIcon : null
  return (
    <>
      <Card title="Report sample">
        <p>{report.rounds.toLocaleString()} eligible rounds · {report.matches.toLocaleString()} matches</p>
        {report.rounds < 10 && <p className="hint">Low sample: fewer than 10 eligible rounds. Interpret frequencies cautiously.</p>}
        <p className="hint">Locations show where the player stood when casting, not where the ability was placed or landed. Frequencies use all selected team rounds, including rounds where the player or agent may not have played.</p>
        <p className="hint">Only matched casts with reliable position samples are included; missing data can make frequencies lower than actual use. Results exclude ambiguous sessions and may not cover all matches.</p>
      </Card>
      {!insight ? <p className="status">No scouting insights for these filters.</p> : (
        <div className="split">
          <Card title={`${mapName(report.map)}: cast location`} note="Brightness indicates casts in each grid cell for the selected insight.">
            {radar ? <MapHeatmap map={report.map} imageUrl={radar} layers={[{ key: 'casts', label: 'Casts', color: [240, 80, 80], grid: insight.grid }]} /> : <p className="hint">Map image unavailable. The map service requires an internet connection.</p>}
          </Card>
          <Card title="Scouting insight" note="Each insight represents one ability, player, agent and grid cell.">
            <p>{insight.player} ({insight.agent}) cast {insight.ability} in this grid cell in {insight.rounds} of {report.rounds} selected team rounds.</p>
            <label>Insight <select className="select" value={selected} onChange={(e) => setSelected(Number(e.target.value))}>
              {report.insights.map((item, index) => (
                <option key={`${item.ability}:${item.player}:${item.agent}:${item.cellX}:${item.cellY}`} value={index}>
                  {item.player} · {item.agent} · {item.ability} · cell {item.cellX}, {item.cellY}
                </option>
              ))}
            </select></label>
            <dl className="stat-list">
              <dt>Frequency per eligible round</dt>
              <dd>{report.rounds ? `${(100 * insight.rounds / report.rounds).toFixed(1)}%` : 'N/A'} ({insight.rounds.toLocaleString()} / {report.rounds.toLocaleString()} rounds)</dd>
              <dt>Matches with this insight</dt><dd>{insight.matches.toLocaleString()}</dd>
              <dt>Casts</dt><dd>{insight.casts.toLocaleString()}</dd>
            </dl>
          </Card>
        </div>
      )}
    </>
  )
}