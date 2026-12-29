import { displayedPayment } from '../display.js'
import { useCallback, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { parcelLabel } from '../display.js'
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
  ['dispatch', 'Awaiting dispatch'], ['dispatched', 'Dispatched'], ['returns', 'Returns'], ['return_inventory', 'Return inventory'], ['history', 'History']
]
const root = '/ops/hub'

function AssignHubRider({ endpoint, row, onClose, onSaved }) {
  const path = `${endpoint}/shipments/${encodeURIComponent(row.orderID)}`
  const load = useCallback((signal) => bookingRequest(path + '/riders?' + new URLSearchParams({ leg: row.leg }), undefined, signal), [path, row.leg])
  const resource = useResource(load, path + row.leg)
  const options = (resource.data || []).map((rider) => [rider.id,
    `${rider.name} · ${rider.vehicle} · ${rider.capacity - rider.workload} slot(s) free`])
  return <OperationForm title="Assign transport" onClose={onClose} submitLabel="Save assignment" onSave={async (data) => {
    const rider = data.get('agentId')
    if (!rider) throw new Error('Select an eligible rider.')
    await bookingRequest(path + '/assign', { agentId: rider === 'release' ? null : rider, leg: row.leg })
    onSaved(rider === 'release' ? 'Assignment released.' : 'Rider assigned. Record physical dispatch separately.')
  }}>
    <ShipmentReference value={row.reference} /><p>{legLabel(row.leg)}</p>
    <ResourceStatus resource={resource} loading="Checking eligible riders…" />
    {resource.data?.length === 0 && <Notice>No online rider has the required coverage, vehicle and free capacity.</Notice>}
    <Field name="agentId" label="Eligible rider" required options={[
      ['', 'Select a rider'], ...options, ...(row.assignedRider ? [['release', 'Release existing assignment']] : [])
    ]} />
  </OperationForm>
}

function HubShipments({ hub, initialTab, reference }) {
  const [params, setParams] = useSearchParams()
  const [tab, setTab] = useState(tabs.some(([key]) => key === initialTab) ? initialTab : 'incoming')
  const [offset, setOffset] = useState(0)
  const [filter, setFilter] = useState({ q: reference || '' })
  const [assignment, setAssignment] = useState(null)
  const [handover, setHandover] = useState(null)
  const [message, setMessage] = useState('')
  const endpoint = `${root}/${hub._id}`
  const route = endpoint + '/shipments?' + new URLSearchParams({ tab, offset, limit: 12, q: filter.q || '' })
  const load = useCallback((signal) => bookingRequest(route, undefined, signal), [route])
  const resource = useResource(load, route, 12000)
  const columns = [
    ['Reference', (row) => <ShipmentReference value={row.reference} />],
    ['Route', (row) => <>{row.direction === 'Return' ? row.destination + ' → ' + row.origin : row.origin + ' → ' + row.destination}
      <small>{row.direction} · {legLabel(row.leg)}</small></>],
    ['Cash status', (row) => <StatusBadge status={displayedPayment(row.payment?.status, row.status)} />],
    ['Recorded stage', (row) => <><StatusBadge status={row.stage || row.status} /><small>Custody · {row.custody}</small></>],
    ['Actions', (row) => <div className={ui.tight}>
      {row.assignedRider && <p>Assigned to {row.assignedRider}</p>}
      {row.canAssign && <Button variant="secondary" onClick={() => { setAssignment(row); setHandover(null); setMessage('') }}>
        {row.assignedRider ? 'Manage assignment' : row.leg.includes('intercity') ? 'Assign transport' : 'Assign rider'}
      </Button>}
      {row.handover && <Button variant="secondary" onClick={() => { setAssignment(null); setHandover(row); setMessage('') }}>
        {row.handover.action === 'receive' ? 'Verify receipt' : 'Verify dispatch'}
      </Button>}
      {row.labelAvailable && <a className={`${ui.button} ${ui.secondary}`}
        href={`/api${endpoint}/labels/${encodeURIComponent(row.orderID)}`}>Shipping label (PDF)</a>}
      <History events={row.events} />
    </div>]
  ]
  return <>
    <div className={s.summary} aria-label="Hub activity filters">{tabs.map(([value, label]) => <button key={value} type="button"
      aria-pressed={tab === value} onClick={() => { setTab(value); setOffset(0) }}>
      {label}<strong>{resource.data?.summary?.[value] ?? '—'}</strong>
    </button>)}</div>
    <div className={s.split}>
      <SearchForm filter={filter} placeholder="Search by shipment reference" onSearch={(next) => { setFilter(next); setOffset(0) }} onClear={() => {
        setFilter({}); setOffset(0)
        if (params.has('q') || params.has('offset') || params.has('page')) {
          setParams({ hub: hub._id, tab }, { replace: true })
        }
      }} />
      <div className={s.actions}><Button onClick={() => { setAssignment(null); setHandover({}); setMessage('') }}>Record handover</Button></div>
    </div>
    <Notice type="success">{message}</Notice>
    {assignment && <AssignHubRider key={assignment.orderID + assignment.leg} endpoint={endpoint} row={assignment}
      onClose={() => setAssignment(null)} onSaved={(message) => {
        setAssignment(null); setMessage(message); resource.retry()
      }} />}
    {handover && !handover.handover && <OperationForm title="Find a pending handover" submitLabel="Find request"
      onClose={() => setHandover(null)} onSave={async (data) => {
        const reference = data.get('reference').trim()
        const pending = await bookingRequest(endpoint + '/handover?' + new URLSearchParams({ reference }))
        setHandover({ reference, handover: pending })
      }}>
      <Field name="reference" label="Parcel tracking reference" required maxLength={128} autoComplete="off" spellCheck="false" />
    </OperationForm>}
    {handover?.handover && <OperationForm key={handover.reference} title="Verify shipment handover"
      submitLabel={handover.handover.action === 'receive' ? 'Accept parcel' : 'Release parcel to rider'}
      confirm="The reference and parcel details match, and I confirm the physical handover."
      onClose={() => setHandover(null)} onSave={async () => {
        const { action, key } = handover.handover
        await bookingRequest(endpoint + '/handover', { action, reference: handover.reference, key })
        setHandover(null)
        setMessage(action === 'receive' ? 'Parcel receipt recorded.' : 'Parcel dispatch recorded.')
        resource.retry()
      }}>
      <ShipmentReference value={handover.reference} />
      {handover.handover.parcel && <p>{parcelLabel(handover.handover.parcel.type)} · {handover.handover.parcel.weight} kg
        {handover.handover.parcel.fragile && ' · Fragile'}</p>}
    </OperationForm>}
    <PageTable resource={resource} columns={columns} label="Hub shipments" offset={offset} onPage={setOffset} />
  </>
}

export default function HubWorkspace() {
  const [params, setParams] = useSearchParams()
  const load = useCallback((signal) => bookingRequest(root, undefined, signal), [])
  const resource = useResource(load, 'managed-hubs')
  const hubs = resource.data?.filter((hub) => hub.active)
  const hub = hubs?.find(({ _id }) => _id === params.get('hub')) || hubs?.[0]
  return <>
    <header className={s.header}><div><h1>Hub workspace</h1><p className={ui.muted}>Receive parcels, manage inventory and record dispatch.</p></div>
      {hubs?.length > 1 && <Field label="Managed hub" value={hub._id} onChange={(event) => {
        const next = new URLSearchParams(params)
        next.set('hub', event.target.value)
        setParams(next, { replace: true })
      }}
        options={hubs.map(({ _id, name }) => [_id, name])} />}
    </header>
    {!hubs ? <ResourceStatus resource={resource} loading="Loading assigned hubs…" /> : hub ?
      <><h2>{hub.name}</h2><HubShipments key={hub._id + params.toString()} hub={hub} initialTab={params.get('tab')} reference={params.get('q')} /></> : <Empty title="No active hubs assigned" />}
  </>
}
