import { useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import type { Answer, Brief, BriefSide, History, Insight, Lead, RoundRef, Tally, UtilityCategory } from '../../api/brief-types'
import { fetchApiJson } from '../../api/errors'
import { fetchMaps } from '../../api/valorant'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading, NoData } from '../Status'
import { mapName } from './labels'
import { MapHeatmap } from './MapHeatmap'
import { LOW_SAMPLE, SharedPickContext, defaultPick, type ScoutingOptions, type SharedPick } from './scout/model'
import { OperatorMap } from './scout/OperatorMap'
import { SetupMaps, type LeadSpot } from './scout/SetupMaps'
import { Legend, LowTag, RoundList, Stack } from './scout/shared'
import { Card, Chips } from './ui'

// The one-page Match brief (VAL-16): pick the next opponent and see their usual setup on both sides of
// the map, then the one habit to prepare for, how to answer it, and which rounds to open in the VOD.
// Everything else is folded below. The same page works on Cloud9 for self-scouting.

const SIDES = ['defender', 'attacker', 'all'] as const
const SIDE_LABEL: Record<BriefSide, string> = { defender: 'Defense', attacker: 'Attack', all: 'Both sides' }
type Period = 'all' | '2026' | 'last90'
const PERIODS: readonly Period[] = ['all', '2026', 'last90']
const PERIOD_LABEL: Record<Period, string> = { all: 'All dates', '2026': '2026 only', last90: 'Last 90 days' }
const TIME_LABEL = ['0-20s', '20-40s', '40-60s', '60s+']
const TIME_COLOR = ['#ff4655', '#f5a623', '#4fc3c8', '#7f8cff']
const CATEGORY_LABEL: Record<UtilityCategory, string> = {
  placeable: 'Traps and placeables', recon: 'Recon', smoke: 'Smokes', stall: 'Stall', flash: 'Flashes',
}
const HEAT: [number, number, number] = [255, 90, 80]

const label = (s: string) => s.split('-').map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(' ')
const share = (t: Tally) => (t.n ? `${Math.round((100 * t.k) / t.n)}%` : '-')

const fetchOptions = (signal: AbortSignal) => fetchApiJson<ScoutingOptions>('/api/scouting/options', signal)

export function MatchBriefPanel() {
  const options = useFetch('scouting:options', fetchOptions)
  if (options.status === 'loading') return <Loading />
  if (options.status === 'error') return <ErrorMessage error={options.error} />
  if (options.data.coverage.length === 0) return <NoData />
  return <BriefPage options={options.data} />
}

// The shared selection in this page's terms. Another tab names the team only, and two teams can share
// a name, so take the one with rounds on that map.
function resolvePick(options: ScoutingOptions, shared: SharedPick): { team: string; map: string } {
  const ids = options.teams.filter((t) => t.name === shared.team).map((t) => t.id)
  const rows = options.coverage.filter((c) => ids.includes(c.team))
  const onMap = rows.filter((c) => c.map === shared.map)
  const row = onMap.find((c) => c.team === shared.teamId) ?? onMap[0] ?? rows.find((c) => c.team === shared.teamId) ?? rows[0]
  if (row) return { team: row.team, map: row.map }
  const { teamId, map } = defaultPick(options)
  return { team: teamId, map }
}

function BriefPage({ options }: { options: ScoutingOptions }) {
  const local = useState<SharedPick>({})
  const shared = useContext(SharedPickContext)
  const [selected, setSelected] = shared ? [shared.pick, shared.setPick] : local
  const pick = resolvePick(options, selected)
  const side = selected.side ?? 'defender'
  const [period, setPeriod] = useState<Period>('all')
  // Null lets the server decide: 1 Hz rounds fill in only where full-rate ones are too few.
  const [lowRate, setLowRate] = useState<boolean | null>(null)
  const [leadSpot, setLeadSpot] = useState<LeadSpot | null>(null)
  const maps = options.coverage.filter((c) => c.team === pick.team)
  const team = options.teams.find((t) => t.id === pick.team)!
  const choose = (next: { team: string; map: string; side: BriefSide }) => {
    setSelected({ team: options.teams.find((t) => t.id === next.team)!.name, teamId: next.team, map: next.map, side: next.side })
    setLowRate(null)
  }
  const pickTeam = (id: string) => choose({ team: id, map: options.coverage.find((c) => c.team === id)!.map, side })
  const own = options.teams.filter((t) => t.cloud9)
  const met = options.teams.filter((t) => !t.cloud9 && t.metCloud9).sort((a, b) => b.metCloud9!.localeCompare(a.metCloud9!))
  const others = options.teams.filter((t) => !t.cloud9 && !t.metCloud9)
  const group = (name: string, teams: ScoutingOptions['teams']) => teams.length > 0 && (
    <optgroup label={name}>{teams.map((t) => <option key={t.id} value={t.id}>{t.name} ({t.rounds} rounds)</option>)}</optgroup>
  )
  const since = period === '2026' ? '2026-01-01' : period === 'last90' && options.latestMatchDate ? options.last90Since : null
  const periodUnavailable = period === 'last90' && (!options.latestMatchDate || !since)
  const params = new URLSearchParams({ team: pick.team, map: pick.map })
  if (lowRate !== null) params.set('lowRate', lowRate ? '1' : '0')
  if (since) params.set('since', since)
  const setupQuery = params.toString()
  params.set('side', side)
  const query = params.toString()
  const self = Boolean(team.cloud9)

  return (
    <div className="analysis brief">
      <div className="scout-filters no-print">
        <label className="scout-field">
          <span>Opponent</span>
          <select value={pick.team} onChange={(e) => pickTeam(e.target.value)}>
            {group('Cloud9 (self-scouting)', own)}
            {group('Opponents Cloud9 has met', met)}
            {group('All other teams', others)}
          </select>
        </label>
        <label className="scout-field">
          <span>Map</span>
          <select value={pick.map} onChange={(e) => choose({ ...pick, map: e.target.value, side })}>
            {maps.map((m) => <option key={m.map} value={m.map}>{mapName(m.map)} ({m.rounds} rounds)</option>)}
          </select>
        </label>
        <details className="brief-options">
          <summary>{PERIOD_LABEL[period]} · print</summary>
          <div>
            <Chips items={PERIODS} value={period} onChange={setPeriod} labelOf={(p) => PERIOD_LABEL[p]} />
            <button className="chip" onClick={() => window.print()}>Print / save PDF</button>
          </div>
          <p className="hint">The PDF holds the habit at the top and every section you have open.</p>
          <p className="hint">
            Team and map round counts show all-date coverage. {options.last90Since && options.latestMatchDate
              ? `Last 90 days includes matches from ${options.last90Since} through ${options.latestMatchDate}, anchored to the newest database date.`
              : 'Last 90 days is unavailable because scouting data has no usable newest match date.'}
          </p>
        </details>
      </div>
      {periodUnavailable
        ? <p className="status">Last 90 days is unavailable because no usable newest match date is available. Choose All dates or 2026 only.</p>
        : <>
          <h3 className="brief-title print-only">{self ? 'Self-scout: ' : ''}{team.name} <span>{mapName(pick.map)}</span></h3>
          <SetupMaps key={setupQuery} query={setupQuery} map={pick.map} self={self} lead={leadSpot} />
          <div className="brief-side">
            <h3>{self ? 'What to hide first' : 'What to prepare for first'}</h3>
            <div className="no-print"><Chips items={SIDES} value={side} onChange={(s) => choose({ ...pick, side: s })} labelOf={(s) => SIDE_LABEL[s]} /></div>
          </div>
          <BriefBody key={query} query={query} self={self} period={period} onLowRate={setLowRate} onLead={setLeadSpot} />
        </>}
    </div>
  )
}

// What the maps need to mark the leading habit. Null when that habit has no single place.
function leadSpotOf(brief: Brief): LeadSpot | null {
  const insight = brief.lead && brief.insights.find((i) => i.id === brief.lead!.insight)
  if (!brief.lead || !insight?.spot) return null
  return { ...insight.spot, side: brief.side, tally: brief.lead.tally, old: brief.lead.status === 'old', refs: insight.rounds }
}

function BriefBody({ query, self, period, onLowRate, onLead }: {
  query: string; self: boolean; period: Period; onLowRate: (include: boolean) => void; onLead: (lead: LeadSpot | null) => void
}) {
  const fetcher = useMemo(() => (signal: AbortSignal) => fetchApiJson<Brief>(`/api/scouting/brief?${query}`, signal), [query])
  const state = useFetch(`brief:${query}`, fetcher)
  useEffect(() => {
    onLead(state.status === 'success' ? leadSpotOf(state.data) : null)
    return () => onLead(null)
  }, [state, onLead])
  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />
  const brief = state.data
  const { sample } = brief
  const lead = brief.lead && brief.insights.find((i) => i.id === brief.lead!.insight)
  const leadAnswer = brief.answers.find((a) => a.id === brief.lead?.answer)
  const insights = brief.insights.filter((i) => i !== lead)
  const answers = brief.answers.filter((a) => a !== leadAnswer)
  if (sample.rounds === 0) return <p className="status">
    No rounds found for {brief.team.name} on {mapName(brief.map)} ({SIDE_LABEL[brief.side]}, {PERIOD_LABEL[period]}). Change the team, map, side or period filters and try again.
  </p>
  return (
    <>
      <header className="brief-head">
        <p>
          {SIDE_LABEL[brief.side]}:{' '}
          <span className="n-pill">n = {sample.rounds} rounds</span> {sample.matches} maps played · {sample.from} to {sample.to} · won {sample.won} of {sample.rounds}
          {sample.rounds < LOW_SAMPLE && <LowTag />}
        </p>
        {period !== 'last90' && sample.recentRounds === 0 && (
          <p className="hint">No rounds here in the last 90 days of data. The newest is from {sample.to}, so check that the roster is still the same.</p>
        )}
      </header>

      {lead && brief.lead
        ? <LeadHabit lead={brief.lead} insight={lead} answer={leadAnswer} self={self} period={period} />
        : <p className="hint">{brief.insights.length === 0
          ? `No tendency reaches ${LOW_SAMPLE} observations here. Try another map, both sides or all dates.`
          : 'No single habit stands out here. The counts are below.'}</p>}

      {insights.length > 0 && (
        <More title={self ? 'What else opponents can read about us' : lead ? 'Other habits' : 'Habits'} count={insights.length}>
          <ul className="insights">{insights.map((i) => <InsightCard key={i.id} insight={i} />)}</ul>
        </More>
      )}

      {answers.length > 0 && (
        <More title={self ? 'What else to vary' : leadAnswer ? 'Other responses' : 'Possible responses'} count={answers.length}>
          <section className="answers">
          <p>{ANSWER_NOTE}</p>
          <ol>
            {answers.map((a) => (
              <li key={a.id}><b>{answerText(a, self)}</b><p>{a.evidence} <span className="n-pill">n = {a.n}</span></p>{a.history && <Recency history={a.history} unit={a.history.unit} />}</li>
            ))}
          </ol>
          </section>
        </More>
      )}

      <More title="Operator"><OperatorSection brief={brief} /></More>
      <More title="Utility"><UtilitySection brief={brief} /></More>
      <More title="Results by buy and spike sites"><RoundsSection brief={brief} /></More>
      <More title="Method and data limits">
        {sample.lowRateRounds > 0 && <>
          <p className="hint">
            {sample.lowRateRounds} of {sample.rounds} rounds come from feeds sampled once per second. {sample.includesLowRate
              ? 'They are included, so a position can be up to 1 second old.'
              : 'They count for possession and economy, but not for positions or timing.'}
          </p>
          <label className="toggle no-print">
            <input type="checkbox" checked={sample.includesLowRate} onChange={(e) => onLowRate(e.target.checked)} />
            Use them for positions and timing
          </label>
        </>}
        <p className="hint">
          The habit at the top is picked from those with {LOW_SAMPLE} or more recent chances to show: first the ones that differ most from other teams, then the ones with a response.
          Responses whose habit no longer shows in the last 90 days are left out.
        </p>
        <p className="hint">
          Positions are where the player stood, named by the nearest map callout; abilities can land elsewhere. Operator hits and kills use the weapon recorded in the GRID feed.
          A tendency is written only from {LOW_SAMPLE} or more observations. Rounds the feed cannot confirm are left out.
        </p>
      </More>
    </>
  )
}

const ANSWER_NOTE = 'A suggestion for the coach. The evidence is observed; the outcome is not guaranteed.'
const answerText = ({ text }: Answer, self: boolean) =>
  self ? `Expect opponents to: ${text.charAt(0).toLowerCase()}${text.slice(1)}` : text

function More({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return <details className="more"><summary>{title}{count !== undefined && <span> {count}</span>}</summary>{children}</details>
}

// The answer the page opens on: one habit, whether it is current, and what to do about it.
function LeadHabit({ lead, insight, answer, self, period }: { lead: Lead; insight: Insight; answer?: Answer; self: boolean; period: Period }) {
  const { tally, status } = lead
  const { recent, lastSeen } = insight.history
  const current = status === 'current'
  return (
    <section className={`lead-habit ${status}`}>
      <div>
      <p className="lead-label">{current ? (self ? 'Opponents can read this now' : 'They still do this') : 'Old habit: check it before you use it'}</p>
      <h4>{insight.claim}</h4>
      <div className="lead-figure">
        <b>{share(tally)}</b>
        <p>
          <strong>{tally.k} of {tally.n} {insight.unit}{current && ' in the last 90 days'}</strong>
          {current && period !== 'last90' && <span>{PERIOD_LABEL[period]}: {share(insight.tally)} ({insight.tally.k}/{insight.tally.n})</span>}
          {!current && <span>{recent?.n ? `Only ${recent.n} recent chances to show it (${recent.k}/${recent.n})` : 'No recent rounds to compare'}. Last seen {lastSeen}</span>}
          {insight.baseline && insight.baseline.n >= LOW_SAMPLE && <span>Other teams: {share(insight.baseline)} ({insight.baseline.k}/{insight.baseline.n})</span>}
        </p>
      </div>
      {!insight.spot && <p className="hint">This habit is not tied to one spot, so it is not on the maps.</p>}
      {answer && (
        <div className="lead-answer">
          <h5>{self ? 'What to vary' : 'How Cloud9 could respond'}</h5>
          <p>{answerText(answer, self)}</p>
          <small>{ANSWER_NOTE}</small>
        </div>
      )}
      </div>
      {insight.rounds.length > 0 && (
        <div className="lead-rounds">
          <h5>Rounds to watch{insight.tally.k > insight.rounds.length && ' (most recent)'}</h5>
          <RoundList refs={insight.rounds} />
        </div>
      )}
    </section>
  )
}

function InsightCard({ insight }: { insight: Insight }) {
  const { tally } = insight
  return (
    <li className={`insight ${insight.topic}`}>
      <div className="insight-figure"><b>{share(tally)}</b><span>{tally.k}/{tally.n} {insight.unit}</span></div>
      <p>{insight.text}</p>
      <Recency history={insight.history} unit={insight.unit} />
      <Rounds refs={insight.rounds} total={tally.k} />
    </li>
  )
}

// All dates mixes rosters and patches, so each habit says when it was last seen and whether the last
// 90 days still show it.
function Recency({ history: { lastSeen, recent, trend }, unit }: { history: History; unit: string }) {
  if (!lastSeen) return null
  return (
    <div className="recency">
      {trend === 'changed' && recent && <b>Changed: {share(recent)} in the last 90 days ({recent.k}/{recent.n})</b>}
      {trend === 'absent' && <b>No {unit.split(',')[0]} in the last 90 days</b>}
      <span>Last seen {lastSeen}</span>
    </div>
  )
}

function Rounds({ refs, total }: { refs: RoundRef[]; total?: number }) {
  if (refs.length === 0) return null
  return (
    <details className="evidence">
      <summary>Rounds to watch ({refs.length}{total && total > refs.length ? ' most recent' : ''})</summary>
      <RoundList refs={refs} />
    </details>
  )
}

function OperatorSection({ brief }: { brief: Brief }) {
  const op = brief.operator
  const [bucket, setBucket] = useState('all')
  const [player, setPlayer] = useState('all')
  const total = op.buckets.reduce((a, b) => a + b, 0)
  const players = [...new Set(op.hits.map((h) => h.player))]
  const hits = op.hits.filter((h) => (bucket === 'all' || h.bucket === Number(bucket)) && (player === 'all' || h.player === player))
  const shown = hits.reduce((n, h) => n + h.count, 0)
  const opRounds = op.holders.reduce((n, h) => n + h.rounds, 0)
  if (opRounds === 0 && total === 0) {
    return <Card title="Operator profile"><p className="hint">No Operator in these {brief.sample.rounds} rounds.</p></Card>
  }
  return (
    <div className="split">
      <Card title="Operator: where the shots come from" note={`Each dot is where the player stood when an Operator shot hit. n = ${shown} of ${total} hits shown.`}>
        <div className="toolbar no-print">
          <Chips items={['all', '0', '1', '2', '3']} value={bucket} onChange={setBucket}
            labelOf={(b) => (b === 'all' ? 'Whole round' : `${TIME_LABEL[Number(b)]} · ${op.buckets[Number(b)]}`)} />
          {players.length > 1 && <Chips items={['all', ...players]} value={player} onChange={setPlayer} labelOf={(p) => (p === 'all' ? 'All players' : p)} />}
        </div>
        <OperatorMap map={brief.map} points={hits.map((h) => ({
          x: h.x, y: h.y, count: h.count, color: TIME_COLOR[h.bucket], title: `${h.player}: ${h.count} hit(s) near ${h.zone}, ${TIME_LABEL[h.bucket]}`,
        }))} />
        <Legend items={TIME_LABEL.map((t, i) => ({ label: t, color: TIME_COLOR[i] }))} />
      </Card>
      <Card title="Operator profile" note="Who holds it, when it fires, and what stops it.">
        <h5 className="sub-head">Who holds it</h5>
        <table className="table compact">
          <thead><tr><th>Player</th><th>Agent</th><th className="num">This selection</th><th className="num">All maps, both sides</th></tr></thead>
          <tbody>{op.holders.slice(0, 5).map((h) => (
            <tr key={`${h.player}${h.agent}`}><td>{h.player}</td><td>{label(h.agent)}</td><td className="num">{h.rounds} rounds</td><td className="num">{h.allMaps} rounds</td></tr>
          ))}</tbody>
        </table>
        {op.zones.length > 0 && <>
          <h5 className="sub-head">Spots by round time {total < LOW_SAMPLE && <LowTag />}</h5>
          <ul className="zone-list">{op.zones.slice(0, 6).map((z) => (
            <li key={z.zone}>
              <span>{z.zone}</span>
              <Stack parts={z.buckets.map((n, i) => ({ key: TIME_LABEL[i], label: String(n), value: n, color: TIME_COLOR[i], detail: `${TIME_LABEL[i]}` }))} />
              <small>{z.hits}/{total}</small>
              <Rounds refs={z.refs} total={z.rounds} />
            </li>
          ))}</ul>
        </>}
        <dl className="stat-list">
          {op.byBuy.map((b) => <Fact key={b.buy} name={`Operator in ${b.buy.toLowerCase()} rounds`} tally={b.presence} />)}
          <Fact name="Wins when a holder dies in the first 40s" tally={op.winHolderDiedEarly} />
          <Fact name="Wins in other Operator rounds" tally={op.winOtherwise} />
        </dl>
      </Card>
    </div>
  )
}

const Fact = ({ name, tally }: { name: string; tally: Tally }) => (
  <>
    <dt>{name}</dt>
    <dd>{share(tally)} <small className="muted">{tally.k}/{tally.n}</small>{tally.n < LOW_SAMPLE && <LowTag />}</dd>
  </>
)

function UtilitySection({ brief }: { brief: Brief }) {
  const maps = useFetch('valorant:maps', fetchMaps)
  const categories = [...new Set(brief.utility.map((u) => u.category))]
  const [category, setCategory] = useState<UtilityCategory>(categories[0] ?? 'placeable')
  const items = brief.utility.filter((u) => u.category === category)
  const [selected, setSelected] = useState('')
  // Open on the most repeated spot, not the most cast ability.
  const best = [...items].sort((a, b) => (b.zones[0]?.rounds ?? 0) - (a.zones[0]?.rounds ?? 0))[0]
  const current = items.find((u) => `${u.agent}|${u.ability}` === selected) ?? best
  const radar = maps.status === 'success' ? maps.data.find((m) => m.displayName.toLowerCase() === brief.map)?.displayIcon : null
  if (!current) return <Card title="Utility"><p className="hint">No utility casts with a reliable position for this selection.</p></Card>
  return (
    <div className="split">
      <Card title={`${label(current.agent)}: ${label(current.ability)}`} note={`Brighter cells mean more casts. ${current.casts} casts over ${current.agentRounds} rounds with ${label(current.agent)}. Shows where the caster stood, not where the ability landed.`}>
        {radar
          ? <MapHeatmap map={brief.map} imageUrl={radar} layers={[{ key: 'casts', label: 'Casts', color: HEAT, grid: current.grid }]} />
          : <p className="hint">{maps.status === 'loading' ? 'Loading the map image.' : 'Map image unavailable (needs valorant-api.com). The table still lists every spot.'}</p>}
      </Card>
      <Card title="Utility habits" note="Pick a type, then an ability. Shares are rounds with at least one cast from that spot, out of rounds with the agent.">
        <div className="toolbar no-print">
          <Chips items={categories} value={category} onChange={setCategory} labelOf={(c) => CATEGORY_LABEL[c]} />
        </div>
        <label className="no-print">
          <select className="select" value={`${current.agent}|${current.ability}`} onChange={(e) => setSelected(e.target.value)} aria-label="Ability">
            {items.map((u) => <option key={`${u.agent}|${u.ability}`} value={`${u.agent}|${u.ability}`}>{label(u.agent)}: {label(u.ability)} ({u.agentRounds} rounds)</option>)}
          </select>
        </label>
        <h5 className="sub-head">Cast from {current.agentRounds < LOW_SAMPLE && <LowTag />}</h5>
        <ul className="zone-list">{current.zones.map((z) => (
          <li key={z.zone}>
            <span>{z.zone}</span>
            <span className="rate-track"><span style={{ width: `${(100 * z.rounds) / current.agentRounds}%`, background: 'var(--accent)' }} /></span>
            <small>{share({ k: z.rounds, n: current.agentRounds })} · {z.rounds}/{current.agentRounds}</small>
            <Rounds refs={z.refs} total={z.rounds} />
          </li>
        ))}</ul>
        <p className="hint">Players: {current.players.join(', ')}. A cast without a reliable position is not counted, so real use can be higher.</p>
      </Card>
    </div>
  )
}

function RoundsSection({ brief }: { brief: Brief }) {
  const planter = brief.side === 'defender' ? 'Opponent plants' : 'Plants'
  return (
    <div className="card-grid">
      <Card title="Results by buy" note="Buy type from the weapons and shields the five players hold and the credits they keep for the next round.">
        <TallyTable head="Buy" rows={brief.economy.map((e) => ({ name: e.buy, tally: { k: e.won, n: e.rounds } }))} />
      </Card>
      <Card title="Spike sites" note={brief.side === 'defender' ? 'How the team holds after a plant on each site.' : 'Where they plant and what they convert.'}>
        {brief.sites.length === 0 ? <p className="hint">{brief.side === 'all' ? 'Choose attack or defense to split plants by side.' : 'No plants in these rounds.'}</p>
          : <TallyTable head={planter} rows={brief.sites.map((s) => ({ name: s.site, tally: { k: s.won, n: s.plants } }))} />}
      </Card>
    </div>
  )
}

const TallyTable = ({ head, rows }: { head: string; rows: { name: string; tally: Tally }[] }) => (
  <table className="table compact">
    <thead><tr><th>{head}</th><th className="num">Rounds</th><th className="num">Won</th><th className="num">Win rate</th></tr></thead>
    <tbody>{rows.map(({ name, tally }) => (
      <tr key={name} className={tally.n < LOW_SAMPLE ? 'low' : undefined}>
        <td>{name}{tally.n < LOW_SAMPLE && <LowTag />}</td><td className="num">{tally.n}</td><td className="num">{tally.k}</td><td className="num">{share(tally)}</td>
      </tr>
    ))}</tbody>
  </table>
)
