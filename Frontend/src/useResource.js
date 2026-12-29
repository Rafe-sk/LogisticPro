import { useCallback, useEffect, useRef, useState } from 'react'

export function useResource(load, key, pollMs = 0) {
  const [attempt, setAttempt] = useState(0)
  const [result, setResult] = useState(null)
  const requestRef = useRef(null)
  useEffect(() => {
    const controller = new AbortController()
    requestRef.current = controller
    let timer
    async function refresh() {
      if (controller.signal.aborted) return
      try {
        const data = await load(controller.signal)
        if (!controller.signal.aborted) setResult({ key, attempt, load, data })
      } catch (error) {
        if (!controller.signal.aborted) setResult((previous) =>
          previous?.data && previous.key === key && previous.attempt === attempt && previous.load === load ? previous : { key, attempt, load, error: error.message })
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
  const active = result?.key === key && result.attempt === attempt && result.load === load ? result : null
  const retry = useCallback(() => setAttempt((value) => value + 1), [])
  const refreshWith = useCallback((data) => {
    requestRef.current?.abort()
    setResult({ key, data, acknowledged: true })
    retry()
  }, [key, retry])
  const latest = result?.key === key ? result : null
  return { ...active, lastData: latest?.data, acknowledged: latest?.acknowledged, loading: !active, retry, refreshWith }
}
