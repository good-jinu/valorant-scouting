import type { ReactNode } from 'react'

export function Card({ title, note, children, wide = false }: { title: string; note?: string; children: ReactNode; wide?: boolean }) {
  return (
    <section className={wide ? 'panel wide' : 'panel'}>
      <header>
        <h3>{title}</h3>
        {note && <p>{note}</p>}
      </header>
      {children}
    </section>
  )
}

export function Kpi({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className={accent ? 'kpi accent' : 'kpi'}>
      <span>{label}</span>
      <b>{value}</b>
    </div>
  )
}

// Single-select chip row
export function Chips<T extends string>({
  items,
  value,
  onChange,
  labelOf,
}: {
  items: readonly T[]
  value: T
  onChange: (v: T) => void
  labelOf?: (v: T) => string
}) {
  return (
    <div className="chips">
      {items.map((i) => (
        <button key={i} className={i === value ? 'chip active' : 'chip'} onClick={() => onChange(i)}>
          {labelOf ? labelOf(i) : i}
        </button>
      ))}
    </div>
  )
}
