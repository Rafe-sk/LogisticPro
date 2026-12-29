import { useState } from 'react'
import { statusLabel } from '../booking.js'
import { eventLabel, legLabel } from '../logistics.js'
import { Button, Empty, Field, RecordedTime } from './UI.jsx'
import ResourceStatus from './ResourceStatus.jsx'
import ui from './UI.module.css'
import s from '../pages/Operations.module.css'

export function PageTable({ resource, columns, label, offset, onPage }) {
  if (!resource.data) return <ResourceStatus resource={resource} loading={`Loading ${label.toLowerCase()}…`} />
  const { items, total, limit } = resource.data
  return <div className={ui.stack}>
    {items.length ? <div className={s.tableWrap}><table className={s.table} aria-label={label}>
      <thead><tr>{columns.map(([heading]) => <th key={heading} scope="col">{heading}</th>)}</tr></thead>
      <tbody>{items.map((item) => <tr key={item._id || item.orderID || item.reference}>
        {columns.map(([heading, cell]) => <td key={heading} data-label={heading}><div>{cell(item)}</div></td>)}
      </tr>)}</tbody>
    </table></div> : <Empty title={`No ${label.toLowerCase()} found`}>Try another search or filter.</Empty>}
    <div className={ui.head}>
      <p role="status">{total ? `${offset + 1}–${offset + items.length} of ${total}` : '0 results'}</p>
      {onPage && <div className={s.actions}>
        <Button variant="secondary" disabled={offset === 0} onClick={() => onPage(Math.max(0, offset - limit))}>Previous</Button>
        <Button variant="secondary" disabled={offset + limit >= total || offset + limit > 5000} onClick={() => onPage(offset + limit)}>Next</Button>
      </div>}
    </div>
  </div>
}

export function SearchForm({ filter, filters = [], onSearch, onClear, placeholder = 'Search' }) {
  const [draft, setDraft] = useState(filter)
  const change = ({ target: { name, value } }) => setDraft((previous) => ({ ...previous, [name]: value }))
  return <form className={`${ui.card} ${s.toolbar}`} onSubmit={(event) => {
    event.preventDefault()
    onSearch(draft)
  }}>
    <Field label={placeholder} name="q" type="search" maxLength={100} value={draft.q || ''} onChange={change} />
    {filters.map(([name, label, choices]) => <Field key={name} name={name}
      label={label} options={choices} value={draft[name] || ''} onChange={change} />)}
    <Button type="submit" variant="secondary">Apply filters</Button>
    <Button variant="secondary" onClick={() => { setDraft({}); onClear() }}>Clear filters</Button>
  </form>
}

export function History({ events, assignments = [] }) {
  return <details><summary>View history</summary>
    {events.length ? <ul>{events.map((event) => <li key={`${event.at}-${event.status}-${event.leg}`}>
      {eventLabel(event, statusLabel)}{event.leg ? ` · ${legLabel(event.leg)}` : ''} · <RecordedTime value={event.at} />
    </li>)}</ul> : <p>No events recorded.</p>}
    {assignments.length > 0 && <ul aria-label="Assignment changes">{assignments.map((entry) =>
      <li key={`${entry.at}-${entry.leg}-${entry.agent}`}>{entry.mode === 'automatic' ? 'Automatic' : 'Manual'} · {legLabel(entry.leg)}
        {entry.outcome ? ` · ${entry.outcome}` : ''}</li>)}</ul>}
  </details>
}

export function OperationForm({ title, confirm, onClose, submitLabel = 'Save', onSave, children }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  return <form className={`${ui.card} ${ui.stack}`} aria-label={title} onSubmit={async (event) => {
    event.preventDefault()
    if (busy) return
    const data = new FormData(event.currentTarget)
    setBusy(true); setError('')
    try { await onSave(data) }
    catch (error) { setError(error.message) }
    finally { setBusy(false) }
  }}>
    <h2>{title}</h2>{children}
    {confirm && <label className={ui.check}><input type="checkbox" required />{confirm}</label>}
    {error && <p role="alert" className={ui.error}>{error}</p>}
    <div className={s.actions}>
      <Button type="submit" disabled={busy}>{busy ? 'Saving…' : submitLabel}</Button>
      {onClose && <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>}
    </div>
  </form>
}
