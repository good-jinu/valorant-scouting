import { useEffect, useRef } from 'react'
import { radarUrl, type Grid } from '../../api/analysis'

export interface HeatLayer {
  key: string
  label: string
  color: [number, number, number]
  grid: Grid
}

// Draws density grids on top of a radar image. Grids are in radar space (row 0 = top),
// and the cell count sets the alpha. The square root keeps small counts visible.
export function MapHeatmap({
  map,
  layers,
  sharedScale = false,
  imageUrl,
}: {
  map: string
  layers: HeatLayer[]
  // Use one brightness scale for all layers (for direct comparison) instead of one per layer.
  sharedScale?: boolean
  imageUrl?: string
}) {
  const shared = sharedScale ? Math.max(1, ...layers.flatMap((l) => l.grid.flat())) : undefined
  return (
    <div className="heat">
      <img src={imageUrl ?? radarUrl(map)} alt={`${map} radar`} draggable={false} />
      {layers.map((layer) => (
        <HeatCanvas key={layer.key} grid={layer.grid} color={layer.color} max={shared} />
      ))}
    </div>
  )
}

function HeatCanvas({ grid, color, max: maxOverride }: { grid: Grid; color: [number, number, number]; max?: number }) {
  const ref = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = ref.current
    if (!canvas) return
    const n = grid.length
    canvas.width = n
    canvas.height = n
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const max = maxOverride ?? Math.max(1, ...grid.flat())
    const img = ctx.createImageData(n, n)
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const v = grid[r][c]
        const i = (r * n + c) * 4
        img.data[i] = color[0]
        img.data[i + 1] = color[1]
        img.data[i + 2] = color[2]
        img.data[i + 3] = v > 0 ? Math.round(230 * Math.sqrt(v / max)) : 0
      }
    }
    ctx.putImageData(img, 0, 0)
  }, [grid, color, maxOverride])

  return <canvas ref={ref} className="heat-layer" />
}
