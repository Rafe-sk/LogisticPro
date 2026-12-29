import { useEffect, useId, useState } from 'react'
import { bookingRequest } from '../booking.js'
import { Field, Notice } from './UI.jsx'
import ui from './UI.module.css'
import styles from './AddressSearch.module.css'

export default function AddressSearch({ onApply }) {
  const listId = useId()
  const [query, setQuery] = useState('')
  const [result, setResult] = useState(null)
  const [focused, setFocused] = useState(false)
  const [highlight, setHighlight] = useState(-1)

  useEffect(() => {
    if (!focused || query.trim().length < 4) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      const signal = controller.signal
      try {
        const hits = await bookingRequest('/ops/maps/autocomplete?q=' + encodeURIComponent(query.trim()), undefined, signal)
        if (!signal.aborted) setResult({ query, hits })
      } catch (error) {
        if (!signal.aborted) setResult({ query, error: error.message })
      }
    }, 650)
    return () => { controller.abort(); clearTimeout(timer) }
  }, [query, focused])

  const active = focused && result?.query === query ? result : null
  const hits = active?.hits || []
  const expanded = hits.length > 0

  function select(hit) {
    const { address, city, state, pincode, mapSelection } = hit
    onApply({ address, city, state, pincode, mapSelection })
    setQuery('')
    setResult(null)
    setHighlight(-1)
  }

  function handleKey(event) {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      event.preventDefault()
      if (expanded && hits[highlight]) select(hits[highlight])
    } else if (event.key === 'Escape' && (expanded || query)) {
      event.preventDefault()
      setQuery('')
      setResult(null)
      setHighlight(-1)
    } else if (expanded && ['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault()
      setHighlight((index) => event.key === 'ArrowDown'
        ? (index + 1) % hits.length
        : index <= 0 ? hits.length - 1 : index - 1)
    }
  }

  return <div className={`${ui.tight} ${styles.search}`}>
    <Field label="Find an address" placeholder="Street, landmark or place name" value={query} maxLength={150}
      role="combobox" aria-autocomplete="list" aria-expanded={expanded} autoComplete="off"
      aria-controls={expanded ? listId : undefined}
      aria-activedescendant={expanded && hits[highlight] ? `${listId}-${highlight}` : undefined}
      onFocus={() => setFocused(true)} onBlur={() => { setFocused(false); setHighlight(-1) }}
      onChange={(event) => { setQuery(event.target.value); setHighlight(-1); setResult(null) }}
      onKeyDown={handleKey} hint="Use arrow keys to browse suggestions and Enter to select." />
    {active?.error && <Notice type="error">{active.error}</Notice>}
    {expanded && <ul id={listId} role="listbox" aria-label="Address suggestions" className={styles.options}>
      {hits.map((hit, index) => <li key={hit.mapSelection || hit.label} id={`${listId}-${index}`}
        role="option" aria-selected={index === highlight}
        onMouseDown={(event) => event.preventDefault()} onClick={() => select(hit)}>{hit.label}</li>)}
    </ul>}
    {active?.hits?.length === 0 && <small role="status">No matching addresses found.</small>}
  </div>
}
