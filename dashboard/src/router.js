import { useEffect, useState } from 'react'

// Tiny History-API router (no dependency): /, /getting-started, /pricing, /plans

export function navigate(path, { replace = false } = {}) {
  const next = String(path || '')
  window.history[replace ? 'replaceState' : 'pushState']({}, '', next)
  window.dispatchEvent(new PopStateEvent('popstate'))
  // Same-page #section links keep browser scroll; every other route starts at the top.
  if (!next.startsWith('#')) window.scrollTo(0, 0)
}

export function useLocation() {
  const read = () => ({ pathname: window.location.pathname, search: window.location.search })
  const [loc, setLoc] = useState(read)
  useEffect(() => {
    const onPop = () => {
      setLoc(read())
      // Back / forward also lands at the top of the new page.
      if (!window.location.hash) window.scrollTo(0, 0)
    }
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  return loc
}
