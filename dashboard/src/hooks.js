import { useEffect, useState } from 'react'

export function useDebounced(value, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms)
    return () => clearTimeout(t)
  }, [value, ms])
  return v
}

/** Runs `fn` now and then every `ms` while the tab is visible. Re-runs when `deps` change. */
export function usePolling(fn, ms, deps) {
  useEffect(() => {
    let cancelled = false
    const run = () => !cancelled && fn()
    run()
    const t = setInterval(() => document.visibilityState === 'visible' && run(), ms)
    return () => {
      cancelled = true
      clearInterval(t)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
}
