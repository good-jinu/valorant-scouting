// Small, dependency-free chart primitives for the analysis views.

export const C9 = '#3fa2f5'
export const OTHER = '#8b97a6'

export interface BarItem {
  label: string
  value: number
  sub?: string
  cloud9?: boolean
  color?: string
}

// Horizontal bars. The value is a fraction (0..1) when `percent` is set, or a raw number.
export function HBars({
  items,
  max,
  percent = false,
  refLine,
  formatValue,
}: {
  items: BarItem[]
  max?: number
  percent?: boolean
  refLine?: number
  formatValue?: (v: number) => string
}) {
  const top = max ?? Math.max(...items.map((i) => i.value), 1e-9)
  const fmt = formatValue ?? ((v: number) => (percent ? `${(v * 100).toFixed(1)}%` : v.toLocaleString()))
  return (
    <ul className="hbars">
      {items.map((it, i) => {
        const w = Math.max(0, Math.min(1, it.value / top)) * 100
        const color = it.color ?? (it.cloud9 ? C9 : OTHER)
        return (
          <li key={`${i}-${it.label}`} className={it.cloud9 ? 'hbar c9' : 'hbar'}>
            <span className="hbar-label" title={it.sub}>
              {it.label}
              {it.sub && <small> {it.sub}</small>}
            </span>
            <span className="hbar-track">
              <span className="hbar-fill" style={{ width: `${w}%`, background: color }} />
              {refLine !== undefined && <span className="hbar-ref" style={{ left: `${(refLine / top) * 100}%` }} />}
            </span>
            <span className="hbar-value">{fmt(it.value)}</span>
          </li>
        )
      })}
    </ul>
  )
}

export interface LineSeries {
  name: string
  color: string
  points: [number, number][]
}

// Simple SVG line chart with a fixed y range.
export function LineChart({
  series,
  xLabel,
  yLabel,
  yMin,
  yMax,
  xFormat = (v: number) => String(v),
  yFormat = (v: number) => `${(v * 100).toFixed(0)}%`,
  height = 260,
  verticalMarks = [],
}: {
  series: LineSeries[]
  xLabel: string
  yLabel: string
  yMin: number
  yMax: number
  xFormat?: (v: number) => string
  yFormat?: (v: number) => string
  height?: number
  verticalMarks?: number[]
}) {
  const W = 640
  const H = height
  const pad = { l: 56, r: 16, t: 14, b: 40 }
  const xs = series.flatMap((s) => s.points.map((p) => p[0]))
  const xMin = Math.min(...xs)
  const xMax = Math.max(...xs)
  const sx = (x: number) => pad.l + ((x - xMin) / (xMax - xMin || 1)) * (W - pad.l - pad.r)
  const sy = (y: number) => H - pad.b - ((y - yMin) / (yMax - yMin || 1)) * (H - pad.t - pad.b)
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => yMin + f * (yMax - yMin))
  const xTicks = Array.from(new Set(xs)).filter((_, i, a) => i % Math.ceil(a.length / 12) === 0)
  return (
    <div className="line-chart">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} by ${xLabel}`}>
        {yTicks.map((t) => (
          <g key={`y${t}`}>
            <line x1={pad.l} x2={W - pad.r} y1={sy(t)} y2={sy(t)} className="grid-line" />
            <text x={pad.l - 8} y={sy(t) + 4} textAnchor="end" className="axis-text">
              {yFormat(t)}
            </text>
          </g>
        ))}
        {xTicks.map((t) => (
          <text key={`x${t}`} x={sx(t)} y={H - pad.b + 16} textAnchor="middle" className="axis-text">
            {xFormat(t)}
          </text>
        ))}
        {verticalMarks.map((m) => (
          <line key={`m${m}`} x1={sx(m)} x2={sx(m)} y1={pad.t} y2={H - pad.b} className="mark-line" />
        ))}
        {series.map((s) => (
          <polyline
            key={s.name}
            fill="none"
            stroke={s.color}
            strokeWidth={2}
            points={s.points.map((p) => `${sx(p[0])},${sy(p[1])}`).join(' ')}
          />
        ))}
        {series.flatMap((s) =>
          s.points.map((p) => <circle key={`${s.name}${p[0]}`} cx={sx(p[0])} cy={sy(p[1])} r={2.5} fill={s.color} />),
        )}
        <text x={(pad.l + W - pad.r) / 2} y={H - 4} textAnchor="middle" className="axis-title">
          {xLabel}
        </text>
        <text x={12} y={H / 2} textAnchor="middle" transform={`rotate(-90 12 ${H / 2})`} className="axis-title">
          {yLabel}
        </text>
      </svg>
      <div className="legend">
        {series.map((s) => (
          <span key={s.name}>
            <i style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
      </div>
    </div>
  )
}

export interface ScatterPoint {
  label: string
  x: number
  y: number
  cloud9?: boolean
}

export function Scatter({
  points,
  xLabel,
  yLabel,
  xFormat = (v: number) => v.toFixed(2),
  yFormat = (v: number) => v.toFixed(2),
  height = 360,
}: {
  points: ScatterPoint[]
  xLabel: string
  yLabel: string
  xFormat?: (v: number) => string
  yFormat?: (v: number) => string
  height?: number
}) {
  const W = 640
  const H = height
  const pad = { l: 60, r: 20, t: 16, b: 44 }
  // Pad the domain by 8% so points and their labels don't sit on the frame.
  const rawX0 = Math.min(...points.map((p) => p.x))
  const rawX1 = Math.max(...points.map((p) => p.x))
  const rawY0 = Math.min(...points.map((p) => p.y))
  const rawY1 = Math.max(...points.map((p) => p.y))
  const padX = (rawX1 - rawX0) * 0.08 || 0.01
  const padY = (rawY1 - rawY0) * 0.08 || 0.01
  const xMin = rawX0 - padX
  const xMax = rawX1 + padX
  const yMin = rawY0 - padY
  const yMax = rawY1 + padY
  const sx = (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * (W - pad.l - pad.r)
  const sy = (y: number) => H - pad.b - ((y - yMin) / (yMax - yMin)) * (H - pad.t - pad.b)
  return (
    <div className="scatter">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${yLabel} vs ${xLabel}`}>
        {[0, 0.5, 1].map((f) => {
          const xv = xMin + f * (xMax - xMin)
          const yv = yMin + f * (yMax - yMin)
          return (
            <g key={f}>
              <line x1={pad.l} x2={W - pad.r} y1={sy(yv)} y2={sy(yv)} className="grid-line" />
              <line x1={sx(xv)} x2={sx(xv)} y1={pad.t} y2={H - pad.b} className="grid-line" />
              <text x={pad.l - 8} y={sy(yv) + 4} textAnchor="end" className="axis-text">
                {yFormat(yv)}
              </text>
              <text x={sx(xv)} y={H - pad.b + 16} textAnchor="middle" className="axis-text">
                {xFormat(xv)}
              </text>
            </g>
          )
        })}
        {points.map((p) => (
          <g key={p.label}>
            <circle cx={sx(p.x)} cy={sy(p.y)} r={p.cloud9 ? 6 : 4.5} className={p.cloud9 ? 'dot c9' : 'dot'} />
            <text
              x={sx(p.x) > W - pad.r - 90 ? sx(p.x) - 8 : sx(p.x) + 8}
              y={sy(p.y) - 6}
              textAnchor={sx(p.x) > W - pad.r - 90 ? 'end' : 'start'}
              className={p.cloud9 ? 'dot-label c9' : 'dot-label'}
            >
              {p.label}
            </text>
          </g>
        ))}
        <text x={(pad.l + W - pad.r) / 2} y={H - 6} textAnchor="middle" className="axis-title">
          {xLabel}
        </text>
        <text x={14} y={H / 2} textAnchor="middle" transform={`rotate(-90 14 ${H / 2})`} className="axis-title">
          {yLabel}
        </text>
      </svg>
    </div>
  )
}
