import type { Grid } from '../../api/analysis'

// Total count in a density grid.
export function layerTotal(grid: Grid): number {
  return grid.reduce((sum, row) => sum + row.reduce((a, b) => a + b, 0), 0)
}
