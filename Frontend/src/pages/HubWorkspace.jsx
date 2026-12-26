import { useCallback, useState } from 'react'
import { bookingRequest } from '../booking.js'
import { legLabel } from '../logistics.js'
import { useResource } from '../useResource.js'
import { Button, Empty, Field, Notice, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import { History, OperationForm, PageTable, SearchForm } from '../components/OperationsUI.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './Operations.module.css'

const tabs = [
  ['incoming', 'Incoming'], ['receive', 'Awaiting receipt'], ['inventory', 'Inventory'],
  ['dispatch', 'Awaiting dispatch'], ['dispatched', 'Dispatched'], ['history', 'History']
]
const root = '/ops/hub'

function HubShipments({ hub }) {
  const [tab, setTab] = useState('incoming')
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState({})
  const [handover, setHandover] = useState(null)
  const [message, setMessage] = useState('')
  const endpoint = `${root}/${hub._id}`
  const route = endpoint + '/shipments?' + new URLSearchParams({ tab, offset, limit: 12, q: filter.q || '' })
  const load = useCallback((signal) => bookingRequest(route, undefined, signal), [route])
  const resource = useResource(load, route, 12000)
  const columns = [
    ['Reference', (row) => <ShipmentReference value={row.reference} />],
    ['Route', (row) => <>{row.origin} → {row.destination}<small>{legLabel(row.leg)}</small></>],
    ['Recorded stage', (row) => <StatusBadge status={row.status} />],
    ['Actions', (row) => <div className={ui.tight}>
      {row.action && <Button variant="secondary" onClick={() => { setHandover(row); setMessage('') }}>
        {row.action === 'receive' ? 'Verify receipt' : 'Verify dispatch'}
      </Button>}
      <History events={row.events} />
    </div>]
  ]
  return <>
    <div className={s.summary} aria-label="Hub activity filters">{tabs.map(([value, label]) => <button key={value} type="button"
      aria-pressed={tab === value} onClick={() => { setTab(value); setOffset(0) }}>
      {label}<strong>{resource.data?.summary?.[value] ?? '—'}</strong>
    </button>)}</div>
    <div className={s.split}>
      <SearchForm filter={filter} placeholder="Search by shipment reference" onSearch={(next) => { setFilter(next); setOffset(0) }} />
      <div className={s.actions}><Button onClick={() => { setHandover({}); setMessage('') }}>Record handover</Button></div>
    </div>
    <Notice type="success">{message}</Notice>
    {handover && <OperationForm key={handover.reference || 'manual'} title="Verify shipment handover" submitLabel="Record handover"
      confirm="The reference matches the parcel and I confirm the physical handover."
      onClose={() => setHandover(null)} onSave={async (data) => {
        const action = data.get('action')
        await bookingRequest(endpoint + '/handover', { action, reference: data.get('reference').trim() })
        setHandover(null)
        setMessage(action === 'receive' ? 'Parcel receipt recorded.' : 'Parcel dispatch recorded.')
        resource.retry()
      }}>
      <Field name="reference" label="Parcel tracking reference" required maxLength={128} defaultValue={handover.reference || ''}
        autoComplete="off" spellCheck="false" />
      <Field name="action" label="Handover action" options={[[ 'receive', 'Receive parcel' ], [ 'dispatch', 'Dispatch parcel' ]]}
        defaultValue={handover.action || 'receive'} />
    </OperationForm>}
    <PageTable resource={resource} columns={columns} label="Hub shipments" offset={offset} onPage={setOffset} />
  </>
}

export default function HubWorkspace() {
  const load = useCallback((signal) => bookingRequest(root, undefined, signal), [])
  const resource = useResource(load, 'managed-hubs')
  const [selected, setSelected] = useState('')
  const hubs = resource.data?.filter((hub) => hub.active)
  const hub = hubs?.find(({ _id }) => _id === selected) || hubs?.[0]
  return <>
    <header className={s.header}><div><h1>Hub workspace</h1><p className={ui.muted}>Receive parcels, manage inventory and record dispatch.</p></div>
      {hubs?.length > 1 && <Field label="Managed hub" value={hub._id} onChange={(event) => setSelected(event.target.value)}
        options={hubs.map(({ _id, name }) => [_id, name])} />}
    </header>
    {!hubs ? <ResourceStatus resource={resource} loading="Loading assigned hubs…" /> : hub ?
      <><h2>{hub.name}</h2><HubShipments key={hub._id} hub={hub} /></> : <Empty title="No active hubs assigned" />}
  </>
}
