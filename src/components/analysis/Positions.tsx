import { useState } from 'react'
import { fetchMapsIndex, type LayerKey } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { Card, Chips } from './ui'
import { MapHeatmap, type HeatLayer } from './MapHeatmap'
import { layerTotal } from './grid'
import { LAYER_COLORS, mapName } from './labels'
import { useMapPositions } from './useMapPositions'

const LAYERS: { key: LayerKey; label: string; color: [number, number, number]; defaultOn: boolean }[] = [
  { key: 'kill_cloud9', label: 'Kills (killer) · Cloud9', color: LAYER_COLORS.killCloud9, defaultOn: true },
  { key: 'kill_other', label: 'Kills (killer) · Opponents', color: LAYER_COLORS.killOther, defaultOn: true },
  { key: 'death', label: 'Deaths (victim, all teams)', color: LAYER_COLORS.death, defaultOn: false },
  { key: 'plant_cloud9', label: 'Spike plant · Cloud9', color: LAYER_COLORS.plantCloud9, defaultOn: true },
  { key: 'plant_other', label: 'Spike plant · Opponents', color: LAYER_COLORS.plantOther, defaultOn: true },
]

export function PositionsPanel() {
  const maps = useFetch('analysis:maps', fetchMapsIndex)
  const [map, setMap] = useState<string | null>(null)

  if (maps.status === 'loading') return <Loading />
  if (maps.status === 'error') return <ErrorMessage error={maps.error} />

  const names = maps.data.maps.map((m) => m.map)
  const current = map ?? names[0]

  return (
    <div className="analysis">
      <div className="toolbar">
        <Chips items={names} value={current} onChange={setMap} labelOf={mapName} />
      </div>
      <MapBody key={current} map={current} />
    </div>
  )
}

function MapBody({ map }: { map: string }) {
  const state = useMapPositions(map)
  const [on, setOn] = useState<Record<LayerKey, boolean>>(
    () => Object.fromEntries(LAYERS.map((l) => [l.key, l.defaultOn])) as Record<LayerKey, boolean>,
  )

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const data = state.data
  const heat: HeatLayer[] = LAYERS.filter((l) => on[l.key]).map((l) => ({
    key: l.key,
    label: l.label,
    color: l.color,
    grid: data.layers[l.key],
  }))

  return (
    <div className="split">
      <Card title={`${mapName(map)}: kill, death and spike locations`} note="Brighter means more events at the same spot. Each layer is scaled to its own maximum on this map.">
        <MapHeatmap map={map} layers={heat} />
      </Card>
      <Card title="Layers">
        <ul className="layer-list">
          {LAYERS.map((l) => (
            <li key={l.key}>
              <label>
                <input type="checkbox" checked={on[l.key]} onChange={(e) => setOn({ ...on, [l.key]: e.target.checked })} />
                <i style={{ background: `rgb(${l.color.join(',')})` }} />
                {l.label}
              </label>
              <small>{layerTotal(data.layers[l.key]).toLocaleString()} events</small>
            </li>
          ))}
        </ul>
        <p className="hint">
          Coordinates are mapped onto the map image with the valorant-api radar transform. Kills use the killer's position, deaths the victim's, and spikes the planter's.
        </p>
      </Card>
    </div>
  )
}
