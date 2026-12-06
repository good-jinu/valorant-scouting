import { useEffect, useState } from 'react'

type State<T> =
  | { status: 'loading' }
  | { status: 'error'; error: Error }
  | { status: 'success'; data: T }

// Cache data at module level to avoid refetching when switching tabs.
const cache = new Map<string, unknown>()

export function useFetch<T>(key: string, fetcher: (signal: AbortSignal) => Promise<T>): State<T> {
  const [state, setState] = useState<State<T>>(() =>
    cache.has(key) ? { status: 'success', data: cache.get(key) as T } : { status: 'loading' },
  )

  useEffect(() => {
    if (cache.has(key)) return
    const controller = new AbortController()
    fetcher(controller.signal)
      .then((data) => {
        cache.set(key, data)
        setState({ status: 'success', data })
      })
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ status: 'error', error })
      })
    return () => controller.abort()
    // Pass a module-level fetcher (such as fetchAgents) to keep its reference stable.
  }, [key, fetcher])

  return state
}

