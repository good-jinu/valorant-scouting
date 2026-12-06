import { useCallback } from 'react'
import { fetchMapPositions, type MapPositions } from '../../api/analysis'
import { useFetch } from '../../hooks/useFetch'

// Position grids for one map. The fetcher is memoized per map so useFetch does not refetch
// on every render.
export function useMapPositions(map: string) {
  const fetcher = useCallback((signal: AbortSignal): Promise<MapPositions> => fetchMapPositions(map, signal), [map])
  return useFetch<MapPositions>(`analysis:positions:${map}`, fetcher)
}
