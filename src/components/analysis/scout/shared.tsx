import type { ReactNode } from 'react'
import { pct, type ScoutBundleMeta } from '../../../api/analysis'
import type { RoundRef } from '../../../api/brief-types'
import { Card, Chips } from '../ui'
import { mapName } from '../labels'
import { LOW_SAMPLE, SIDES, isMockMeta, sideLabel, sum, type ScoutSelectionState, type Selection } from './model'

// Shared pieces for the economy, Operator and utility scouting panels: one team/map/side
// selection, sample-size labels, the MOCK banner and the source rows behind every visual.


export function ScoutFilters({ state, extra }: { state: ScoutSelectionState; extra?: ReactNode }) {
  const { selection, teams, maps, sideN } = state
  if (!selection) return null
  return (
    <div className="scout-filters">
      <label className="scout-field">
        <span>Team</span>
        <select value={selection.team} onChange={(e) => state.setTeam(e.target.value)}>
          {teams.map((t) => (
            <option key={t} value={t}>{t} ({state.teamN(t)} rds)</option>
          ))}
        </select>
      </label>
      <div className="scout-field">
        <span>Map</span>
        <Chips items={maps} value={selection.map} onChange={state.setMap} labelOf={(m) => `${mapName(m)} · ${state.mapN(m)}`} />
      </div>
      <div className="scout-field">
        <span>Side</span>
        <Chips items={SIDES} value={selection.side} onChange={state.setSide} labelOf={(s) => `${sideLabel(s)} · ${sideN[s]}`} />
      </div>
      {extra}
    </div>
  )
}

export function SelectionSummary({ selection, rounds, what = 'rounds' }: { selection: Selection; rounds: number; what?: string }) {
  return (
    <p className="scout-summary">
      <b>{selection.team}</b> · {mapName(selection.map)} · {sideLabel(selection.side)}
      <span className="n-pill">n = {rounds} {what}</span>
      {rounds > 0 && rounds < LOW_SAMPLE && <LowTag />}
    </p>
  )
}

export const LowTag = () => <span className="low-tag" title={`Fewer than ${LOW_SAMPLE} rounds: treat as anecdotal`}>low sample</span>

export const N = ({ n }: { n: number }) => (
  <span className={n < LOW_SAMPLE ? 'n-cell low' : 'n-cell'}>
    {n}
    {n < LOW_SAMPLE && <LowTag />}
  </span>
)

export function MockBanner({ meta }: { meta: ScoutBundleMeta }) {
  if (!isMockMeta(meta)) return null
  return (
    <div className="mock-banner" role="note">
      <b>MOCK</b> Synthetic example numbers for the demo, not match data. Teams named MOCK are fictional.
    </div>
  )
}

export function SourceFooter({ meta }: { meta: ScoutBundleMeta }) {
  return <p className="hint">Source: {meta.source} · generated {meta.generated_at.slice(0, 10)}</p>
}

// The exporter's exclusions, shown up front because they change what timing and position
// numbers cover.
export function Limitations({ meta }: { meta: ScoutBundleMeta }) {
  if (meta.exclusions.length === 0) return null
  return (
    <div className="limitations">
      <b>Data limitations</b>
      <ul>{meta.exclusions.map((e) => <li key={e}>{e}</li>)}</ul>
    </div>
  )
}

export function ScoutEmpty({ title, reason }: { title: string; reason?: string }) {
  return (
    <div className="analysis">
      <Card title={title} note="No data for this view" wide>
        <p className="hint" style={{ marginTop: 0 }}>
          {reason ??
            'This view is neither in the analysis bundle nor in the scouting database. Run the pipeline to fill it in; the rest of the app is unaffected.'}
        </p>
        <p className="hint">To preview the layout with labeled mock data, run <code>npm run dev:mock</code>.</p>
      </Card>
    </div>
  )
}

// Horizontal stacked bar. Segment values are counts or shares; the title shows the exact numbers.
export function Stack({ parts, height = 16 }: { parts: { key: string; label: string; value: number; color: string; detail?: string }[]; height?: number }) {
  const total = sum(parts.map((p) => p.value))
  if (total <= 0) return <span className="muted">-</span>
  return (
    <div className="stack" style={{ height }}>
      {parts.filter((p) => p.value > 0).map((p) => (
        <span
          key={p.key}
          style={{ width: `${(p.value / total) * 100}%`, background: p.color }}
          title={`${p.label}: ${pct(p.value / total, 0)}${p.detail ? ` (${p.detail})` : ''}`}
        >
          {p.value / total >= 0.14 ? p.label : ''}
        </span>
      ))}
    </div>
  )
}

export function Legend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <div className="legend">
      {items.map((i) => (
        <span key={i.label}><i style={{ background: i.color }} />{i.label}</span>
      ))}
    </div>
  )
}

// A single 0..1 rate as a thin bar plus its value.
export function Rate({ v, color = '#ff4655' }: { v: number | null; color?: string }) {
  if (v === null) return <span className="muted">-</span>
  return (
    <span className="rate">
      <span className="rate-track"><span style={{ width: `${Math.max(0, Math.min(1, v)) * 100}%`, background: color }} /></span>
      <span className="rate-value">{pct(v, 0)}</span>
    </span>
  )
}

// The exact exporter rows behind a visual, for the current selection only (so it stays bounded).
export function SourceRows<T>({ rows, columns }: { rows: T[]; columns: { label: string; get: (r: T) => ReactNode; num?: boolean }[] }) {
  return (
    <details className="evidence">
      <summary>Source rows behind this view ({rows.length})</summary>
      {rows.length === 0 ? (
        <p className="hint">No rows for this selection.</p>
      ) : (
        <div className="table-scroll">
          <table className="table compact">
            <thead><tr>{columns.map((c) => <th key={c.label} className={c.num ? 'num' : undefined}>{c.label}</th>)}</tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>{columns.map((c) => <td key={c.label} className={c.num ? 'num' : undefined}>{c.get(r)}</td>)}</tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  )
}

export const RoundList = ({ refs }: { refs: RoundRef[] }) => (
  <ul className="round-refs">
    {refs.map((r) => (
      <li key={`${r.date}${r.opponent}${r.map}${r.round}`}>
        <b>Round {r.round}</b> vs {r.opponent}, {mapName(r.map)} <span className={r.won ? 'won' : 'lost'}>{r.won ? 'won' : 'lost'}</span>
        <small>{r.date} · {r.event}</small>
      </li>
    ))}
  </ul>
)
