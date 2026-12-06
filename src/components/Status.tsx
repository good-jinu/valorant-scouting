export function Loading() {
  return <p className="status">Loading…</p>
}

export function ErrorMessage({ error }: { error: Error }) {
  return <p className="status error">Failed to load data: {error.message}</p>
}
