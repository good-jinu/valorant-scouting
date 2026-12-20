import { fetchMaps } from '../../../api/valorant'
import { useFetch } from '../../../hooks/useFetch'
import { mapName } from '../labels'

export interface MapPoint { x: number; y: number; count: number; color: string; title: string }

// Points on the valorant-api.com minimap (displayIcon). Coordinates are 0-1 ratios of that image,
// x to the right and y down. Points outside the image are dropped and counted, never moved.
export function OperatorMap({ map, points }: { map: string; points: MapPoint[] }) {
  const maps = useFetch('valorant:maps', fetchMaps)
  const icon = maps.status === 'success'
    ? maps.data.find((m) => m.displayName.toLowerCase() === map.toLowerCase())?.displayIcon ?? null
    : null
  const inside = points.filter((p) => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)
  const dropped = points.length - inside.length
  const maxCount = Math.max(1, ...inside.map((p) => p.count))

  return (
    <div>
      <div className="op-map">
        {icon ? <img src={icon} alt={`${mapName(map)} minimap`} draggable={false} /> : (
          <span className="op-map-fallback">
            {maps.status === 'loading' ? 'Loading map image…' : 'Map image unavailable (needs valorant-api.com); positions are still drawn to scale.'}
          </span>
        )}
        <svg viewBox="0 0 1 1" preserveAspectRatio="none" aria-label="Operator kill positions">
          {inside.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={0.009 + 0.012 * Math.sqrt(p.count / maxCount)} fill={p.color} fillOpacity={0.8} stroke="#0f1923" strokeWidth={0.002}>
              <title>{p.title}</title>
            </circle>
          ))}
        </svg>
      </div>
      {dropped > 0 && <p className="hint">{dropped} position(s) fell outside the map image and are not drawn.</p>}
    </div>
  )
}
