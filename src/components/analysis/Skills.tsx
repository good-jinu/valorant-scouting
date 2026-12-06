import { useState } from 'react'
import { fetchMapsIndex } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'
import { ErrorMessage, Loading } from '../Status'
import { Card, Chips } from './ui'
import { MapHeatmap, type HeatLayer } from './MapHeatmap'
import { layerTotal } from './grid'
import { LAYER_COLORS, mapName } from './labels'
import { useMapPositions } from './useMapPositions'

// Skill usage on the map. Skills are shown as "agent · skill id" (for example "Omen · dark-cover").
export function SkillsPanel() {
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
      <SkillBody key={current} map={current} />
    </div>
  )
}

function SkillBody({ map }: { map: string }) {
  const state = useMapPositions(map)
  const [skillId, setSkillId] = useState('all')

  if (state.status === 'loading') return <Loading />
  if (state.status === 'error') return <ErrorMessage error={state.error} />

  const data = state.data
  const skill = data.skills.find((s) => s.id === skillId) ?? data.skills[0]
  const layers: HeatLayer[] = [
    { key: 'cloud9', label: 'Cloud9', color: LAYER_COLORS.skillCloud9, grid: skill.cloud9 },
    { key: 'other', label: 'Opponents', color: LAYER_COLORS.skillOther, grid: skill.other },
  ]
  const c9 = layerTotal(skill.cloud9)
  const other = layerTotal(skill.other)

  return (
    <div className="split">
      <Card title={`${mapName(map)}: ${skill.label}`} note="Blue is Cloud9, red is opponents. Both layers share one brightness scale.">
        <MapHeatmap map={map} layers={layers} sharedScale />
      </Card>
      <Card title="Select skill" note={`Only skills used 300+ times on this map are shown (${data.skills.length - 1})`}>
        <select className="select" value={skill.id} onChange={(e) => setSkillId(e.target.value)}>
          {data.skills.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label} ({s.n.toLocaleString()} uses)
            </option>
          ))}
        </select>
        <dl className="stat-list">
          <dt>Total uses</dt>
          <dd>{skill.n.toLocaleString()}</dd>
          <dt>Cloud9 uses</dt>
          <dd>{c9.toLocaleString()}</dd>
          <dt>Opponent uses</dt>
          <dd>{other.toLocaleString()}</dd>
        </dl>
        <p className="hint">
          Positions are where the player stood when using the skill. Each use counts once.
        </p>
      </Card>
    </div>
  )
}
