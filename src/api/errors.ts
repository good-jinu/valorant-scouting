// Errors from this app's own API. The server marks "this deployment has no data for the view"
// with code 'no_data'; the UI shows that as an empty state, never as an error.
// Server messages are for developers and go to the console, not into the page.

export class NoDataError extends Error {}

export async function fetchApiJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(url, { signal })
  const body = (await res.json().catch(() => null)) as ({ code?: string; error?: string } & T) | null
  if (res.ok && body !== null) return body as T
  const detail = `${url}: ${body?.error ?? `HTTP ${res.status}`}`
  if (body?.code === 'no_data') throw new NoDataError(detail)
  throw new Error(detail)
}
