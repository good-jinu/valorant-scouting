import { useEffect } from 'react'
import { fetchApiJson, NoDataError } from '../api/errors'
import { useFetch } from '../hooks/useFetch'

const fetchHealth = (signal: AbortSignal) => fetchApiJson<{ mock?: boolean }>('/api/health', signal)

export function Loading() {
  return <p className="status">Loading…</p>
}

// User-facing text only: the technical detail is logged, not shown.
export function ErrorMessage({ error }: { error: Error }) {
  const noData = error instanceof NoDataError
  useEffect(() => {
    if (!noData) console.error(error)
  }, [error, noData])
  if (noData) return <NoData />
  return <p className="status error">This view could not be loaded. Check your connection and reload the page.</p>
}

export function NoData() {
  const health = useFetch('api:health', fetchHealth)
  const mock = health.status === 'success' && health.data.mock === true
  return (
    <section className="panel empty-panel">
      <header><h3>No data on this deployment</h3></header>
      <p className="hint" style={{ marginTop: 0 }}>
        This view needs licensed match data, which is processed locally and is not shipped with the public demo,
        so there is nothing to show here.
        {mock && ' The Economy scouting, Operator and Utility by buy tabs show how the scouting views work, using clearly labeled MOCK data.'}
      </p>
    </section>
  )
}
