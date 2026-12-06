import { useMemo, useState } from 'react'
import { fetchMaps, isCompetitiveMap, toMinimapRatio, type GameMap } from '../api/valorant'
import { useFetch } from '../hooks/useFetch'
import { ErrorMessage, Loading } from './Status'

export function MapsView() {
  const state = useFetch('maps', fetchMaps)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const maps = useMemo(
    () =>
      state.status === 'success'
        ? state.data.filter(isCompetitiveMap).sort((a, b) => a.displayName.localeCompare(b.displayName, 'en'))
        : [],
    [state],
  )

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const selected = maps.find((m) => m.uuid === selectedId) ?? maps[0]

  return (
    <div className="split">
      <section>
        <ul className="grid wide">
          {maps.map((m) => (
            <li key={m.uuid}>
              <button
                className={m.uuid === selected?.uuid ? 'map-card active' : 'map-card'}
                onClick={() => setSelectedId(m.uuid)}
              >
                {m.listViewIcon && <img src={m.listViewIcon} alt="" loading="lazy" />}
                <span>{m.displayName}</span>
                <small>{m.tacticalDescription}</small>
              </button>
            </li>
          ))}
        </ul>
      </section>
      <aside className="detail">{selected && <MapDetail key={selected.uuid} map={selected} />}</aside>
    </div>
  )
}

function MapDetail({ map }: { map: GameMap }) {
  const [showCallouts, setShowCallouts] = useState(true)
  const [region, setRegion] = useState<string>('All')
  const callouts = map.callouts ?? []
  const regions = ['All', ...new Set(callouts.map((c) => c.superRegionName))]
  const visible = callouts.filter((c) => region === 'All' || c.superRegionName === region)

  return (
    <article>
      <h2>{map.displayName}</h2>
      <p className="desc">
        {map.tacticalDescription}
        {map.coordinates && <span className="muted"> · {map.coordinates}</span>}
      </p>
      <div className="toolbar">
        <label className="toggle">
          <input type="checkbox" checked={showCallouts} onChange={(e) => setShowCallouts(e.target.checked)} />
          Show callouts
        </label>
        <div className="chips">
          {regions.map((r) => (
            <button key={r} className={r === region ? 'chip active' : 'chip'} onClick={() => setRegion(r)}>
              {r}
            </button>
          ))}
        </div>
      </div>
      {map.displayIcon && (
        <div className="minimap">
          <img src={map.displayIcon} alt={`${map.displayName} minimap`} />
          {showCallouts &&
            visible.map((c) => {
              const p = toMinimapRatio(map, c.location)
              return (
                <span
                  key={`${c.superRegionName}-${c.regionName}`}
                  className="callout"
                  style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%` }}
                >
                  {/^[A-C]$/.test(c.superRegionName) ? `${c.superRegionName} ` : ''}
                  {c.regionName}
                </span>
              )
            })}
        </div>
      )}
    </article>
  )
}
