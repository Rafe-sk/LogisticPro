import { useCallback, useState } from 'react'
import { bookingRequest } from '../booking.js'
import { addressText } from '../display.js'
import { loadAddresses } from '../workspaceData.js'
import { useResource } from '../useResource.js'
import { Button, Field, Notice } from './UI.jsx'
import ui from './UI.module.css'
import s from '../pages/Booking.module.css'

export default function SavedAddressPicker({ kind, form, onApply }) {
  const load = useCallback((signal) => loadAddresses(kind, signal), [kind])
  const resource = useResource(load, kind)
  const [active, setActive] = useState('')
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  const entries = resource.data?.records || []
  function select(event) {
    const { value } = event.target
    setActive(value); setMessage(null)
    const choice = entries.find((entry) => entry.addressId === value)
    if (choice) onApply(choice.address)
  }
  async function update() {
    setSaving(true); setMessage(null)
    const address = { ...form }
    delete address.saveAddress
    try {
      await bookingRequest('/address/saved/update', { addressId: active, address })
      setMessage({ type: 'success', text: 'Saved address updated.' })
      resource.retry()
    } catch (error) { setMessage({ type: 'error', text: error.message }) }
    finally { setSaving(false) }
  }
  if (resource.loading && !active) return <p className={ui.muted} role="status">Checking saved addresses…</p>
  if (resource.error) return <div className={ui.tight}><Notice type="error">{resource.error}</Notice><div><Button variant="secondary" onClick={resource.retry}>Retry saved addresses</Button></div></div>
  if (!entries.length && !active) return null
  return <div className={`${s.saved} ${ui.tight}`}>
    <Field label="Use a saved address" value={active} onChange={select} options={[
      ['', 'Choose a saved address'], ...entries.map(({ addressId, address }) => [addressId, addressText(address)])
    ]} />
    {active && <div><Button variant="secondary" disabled={saving || resource.loading} onClick={update}>{saving ? 'Updating…' : 'Update saved address'}</Button></div>}
    {message && <Notice type={message.type}>{message.text}</Notice>}
  </div>
}
