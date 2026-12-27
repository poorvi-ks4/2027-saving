import { useEffect, useState } from 'react'

const CHECK_EVERY = 60_000

/** True when the site has a newer version than the one running. Unknown, such as offline, counts as no. */
async function hasNewVersion(): Promise<boolean> {
  const running = document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src')
  if (!running) return false
  try {
    // The query keeps the service worker from answering with its saved copy.
    const response = await fetch('/?version-check', { cache: 'no-store' })
    const html = response.ok ? await response.text() : ''
    return html.includes('<script type="module"') && !html.includes(running)
  } catch {
    return false
  }
}

/**
 * An open tab or installed app keeps running the version it started with. This looks for a newer one when
 * the app opens, comes back into view or changes page, and loads it at the next page change, when nothing
 * is half typed.
 */
export function useUpdate(): boolean {
  const [ready, setReady] = useState(false)

  useEffect(() => {
    if (!import.meta.env.PROD) return
    let found = false
    let last = 0
    const check = async () => {
      if (found || document.visibilityState !== 'visible' || Date.now() - last < CHECK_EVERY) return
      last = Date.now()
      if (await hasNewVersion()) {
        found = true
        setReady(true)
      }
    }
    const onHash = () => {
      if (found) location.reload()
      else void check()
    }
    void check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('hashchange', onHash)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('hashchange', onHash)
    }
  }, [])

  return ready
}
