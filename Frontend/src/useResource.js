import { useEffect, useState } from 'react'

export function useResource(load, key, pollMs = 0) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  useEffect(() => {
    const controller = new AbortController()
    let timer
    async function refresh() {
      if (controller.signal.aborted) return
      try {
        const data = await load(controller.signal)
        if (!controller.signal.aborted) setResult({ key, attempt, data })
      } catch (error) {
        if (!controller.signal.aborted) setResult((previous) =>
          previous?.data && previous.key === key && previous.attempt === attempt ? previous : { key, attempt, error: error.message })
      }
      if (!controller.signal.aborted && pollMs) timer = setTimeout(tick, pollMs)
    }
    function tick() {
      if (document.visibilityState === 'visible') void refresh()
      else timer = setTimeout(tick, pollMs)
    }
    void refresh()
    return () => { controller.abort(); clearTimeout(timer) }
  }, [load, key, attempt, pollMs])
  const active = result?.key === key && result.attempt === attempt ? result : null
  return { ...active, loading: !active, retry: () => setAttempt((value) => value + 1) }
}
