import { useCallback, useState } from 'react'
import { Link, useParams, useSearchParams, Navigate } from 'react-router-dom'
import { Activity, Boxes, CheckCircle2, Clock, Coins, Truck, Users, Warehouse } from 'lucide-react'
import { bookingRequest, formatINR, statusLabel } from '../booking.js'
import { assignmentLabel, legLabel, shipmentType } from '../logistics.js'
import { useResource } from '../useResource.js'
import { Button, Field, Metric, Notice, RecordedTime, ShipmentReference, StatusBadge } from '../components/UI.jsx'
import { History, OperationForm, PageTable, SearchForm } from '../components/OperationsUI.jsx'
import ResourceStatus from '../components/ResourceStatus.jsx'
import ui from '../components/UI.module.css'
import s from './Operations.module.css'

const base = '/ops/admin/'
const roles = { riders: 'delivery agent', customers: 'user', managers: 'hub manager' }
const titles = { dashboard: 'Operations dashboard', shipments: 'Shipment management', riders: 'Riders',
  customers: 'Customers', managers: 'Hub managers', hubs: 'Hubs', areas: 'Service areas', lanes: 'Transport routes',
  settings: 'Operational settings', cash: 'Cash collections', audit: 'Audit log' }
const accessOptions = [['active', 'Active'], ['inactive', 'Inactive'], ['suspended', 'Suspended']]
const activeOptions = [['true', 'Active'], ['false', 'Inactive']]
const types = [['', 'All types'], ['direct', 'Direct local'], ['hub', 'Hub based']]
const statuses = ['confirmed', 'picked', 'intransit', 'at_origin', 'dispatched', 'intercity', 'at_destination',
  'out_for_delivery', 'delivered', 'cancelled']
const metrics = [
  ['submitted', 'Submitted shipments', Boxes], ['active', 'Active shipments', Activity], ['direct', 'Direct shipments', Truck],
  ['hub', 'Hub-based shipments', Warehouse], ['pending', 'Pending assignments', Clock], ['delivered', 'Delivered shipments', CheckCircle2],
  ['cancelled', 'Cancelled shipments', Boxes], ['automatic', 'Automatic assignments', Truck], ['manual', 'Manual assignments', Truck],
  ['available', 'Available riders', Users], ['busy', 'Busy riders', Users], ['hubs', 'Active hubs', Warehouse],
  ['customers', 'Registered customers', Users], ['cashCount', 'Recorded collections', Coins], ['cashMinor', 'Cash recorded', Coins]
]
const request = (path, data, signal) => bookingRequest(base + path, data, signal)
const options = (items = []) => items.map((item) => [item._id, item.name || item.email])
const asBool = (value) => value === 'true'
const detail = (label, value) => <><strong>{value}</strong>{label && <small className={ui.muted}>{label}</small>}</>
const readable = (action) => action.replaceAll('.', ' · ').replaceAll('_', ' ')
const queryString = (value) => new URLSearchParams(Object.entries(value).filter(([, item]) => item !== '')).toString()

function Dashboard() {
  const load = useCallback((signal) => request('dashboard', undefined, signal), [])
  const resource = useResource(load, 'dashboard', 12000)
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading operations dashboard…" />
  return <>
    <section className={ui.metrics} aria-label="Operations metrics">{metrics.map(([key, label, icon]) =>
      <Metric key={key} icon={icon} label={label} value={key === 'cashMinor' ? formatINR(resource.data[key]) : resource.data[key]} />)}</section>
    <section className={`${ui.card} ${ui.stack}`}><h2>Recent activity</h2>
      {resource.data.recentActivity.length > 0 ? <ul className={s.activity}>{resource.data.recentActivity.map((event) =>
        <li key={event._id}><span>{readable(event.action)} · {event.role}</span><RecordedTime value={event.createdAt} /></li>)}</ul>
        : <p>No activity recorded.</p>}
    </section>
  </>
}

function SettingsPage() {
  const load = useCallback((signal) => request('settings', undefined, signal), [])
  const resource = useResource(load, 'settings')
  const [message, setMessage] = useState('')
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading operational settings…" />
  return <>
    <Notice type="success">{message}</Notice>
    <OperationForm title="Direct delivery and rider capacity" onSave={async (values) => {
      const data = Object.fromEntries([...values].map(([key, value]) => [key, key === 'directEnabled' ? asBool(value) : Number(value)]))
      await request('settings', data)
      setMessage('Operational settings saved.')
      resource.retry()
    }}>
      <div className={ui.fieldGrid}>
        <Field name="directEnabled" label="Direct delivery" options={activeOptions} defaultValue={String(resource.data.directEnabled)} />
        {[
          ['directKm', 'Maximum road distance (km)', 1, 100], ['directKg', 'Maximum parcel weight (kg)', 1, 30],
          ['directCm', 'Maximum single dimension (cm)', 1, 200], ['cutoffHour', 'Booking cutoff hour (India time)', 0, 24],
          ['riderCapacity', 'Default active assignments per rider', 1, 10]
        ].map(([key, label, min, max]) => <Field key={key} name={key} label={label} type="number" required
          defaultValue={resource.data[key]} min={min} max={max} />)}
      </div>
    </OperationForm>
  </>
}

function AssignmentEditor({ row, onSaved, onClose }) {
  const load = useCallback((signal) => request('accounts?role=delivery+agent&limit=100', undefined, signal), [])
  const riders = useResource(load, 'riders')
  if (!riders.data) return <ResourceStatus resource={riders} loading="Loading riders…" />
  return <OperationForm title="Manage assignment" onClose={onClose} submitLabel="Confirm assignment change"
    confirm="I’ve verified the shipment, leg and selected action."
    onSave={async (data) => {
      const target = data.get('agentId')
      await request('assign', { orderID: row.orderID, agentId: target === 'release' ? null : target })
      onSaved(target === 'release' ? 'Assignment released.' : 'Rider assignment saved.')
    }}>
    <ShipmentReference value={row.reference} />
    <p>{legLabel(row.leg)} · {assignmentLabel(row.assignmentState, row.leg)}</p>
    <Field label="Rider or action" name="agentId" required options={[
      ['', 'Select a rider'], ...(row.activeAgent ? [['release', 'Release current assignment']] : []),
      ...riders.data.items.map((rider) => [
        rider._id, `${rider.name || rider.email} · ${rider.access && rider.access !== 'active' ? rider.access :
          rider.agent?.online ? `${rider.workload}/${rider.capacity} active` : 'offline'}`
      ])
    ]} defaultValue={row.activeAgent || ''} />
    {row.type === 'direct' && <p className={ui.muted}>An unassigned direct delivery returns to automatic dispatch.</p>}
  </OperationForm>
}

function ServiceAreas({ areas, selected, onChange }) {
  const options = areas.filter((area) => area.active || selected.includes(area._id))
  return <fieldset className={s.areaPicker}>
    <legend>Assigned service areas</legend>
    <p role="status" className={ui.muted}>{selected.length} {selected.length === 1 ? 'area' : 'areas'} selected</p>
    {options.map((area) => <label key={area._id} className={ui.check}>
      <input type="checkbox" checked={selected.includes(area._id)} onChange={(event) => {
        onChange(event.target.checked
          ? [...selected, area._id] : selected.filter((id) => id !== area._id))
      }} />
      <span>{area.name}{!area.active && ' (inactive)'}</span>
    </label>)}
    {selected.filter((id) => !areas.some((area) => area._id === id)).map((id) =>
      <label key={id} className={ui.check}>
        <input type="checkbox" checked onChange={() => onChange(selected.filter((value) => value !== id))} />
        <span>Unavailable service area ({id})</span>
      </label>)}
  </fieldset>
}

function AccountEditor({ row, accountRole, onClose, onSaved }) {
  const needsList = accountRole !== 'user'
  const rider = accountRole === 'delivery agent'
  const resourceName = rider ? 'areas' : 'hubs'
  const initialAreas = row.agent?.areas || []
  const [selectedAreas, setSelectedAreas] = useState(initialAreas)
  const load = useCallback((signal) => needsList ? request(resourceName + (rider ? '?limit=100' : '?active=true&limit=100'),
    undefined, signal) : Promise.resolve({ items: [] }), [needsList, resourceName, rider])
  const resource = useResource(load, resourceName)
  if (!resource.data) return <ResourceStatus resource={resource} loading="Loading account configuration…" />
  const manager = accountRole === 'hub manager'
  const editable = needsList && resource.data.items.length > 0
  return <OperationForm title={row._id ? 'Edit account' : 'Invite staff member'} onClose={onClose}
    submitLabel={row._id ? 'Save account' : 'Send invitation'}
    onSave={async (data) => {
      const result = {}
      if (!row._id) Object.assign(result, { name: data.get('name'), email: data.get('email'), role: accountRole })
      if (row._id && data.get('access') !== (row.access || 'active')) result.access = data.get('access')
      if (rider) {
        const areasChanged = selectedAreas.length !== initialAreas.length || selectedAreas.some((id) => !initialAreas.includes(id))
        if (!row._id || areasChanged) {
          if (!selectedAreas.length) throw new Error('Select at least one service area.')
          result.areas = selectedAreas
        }
        const capacity = data.get('capacity') ? Number(data.get('capacity')) : null
        if (!row._id || data.get('vehicle') !== row.agent?.vehicle) result.vehicle = data.get('vehicle')
        if (!row._id || capacity !== (row.agent?.capacity ?? null)) result.capacity = capacity
      }
      if (manager && editable) {
        const managedHubs = data.getAll('managedHubs')
        if (!row._id || JSON.stringify([...managedHubs].sort()) !== JSON.stringify([...(row.managedHubs || [])].sort())) result.managedHubs = managedHubs
      }
      if (!Object.keys(result).length) { onSaved('No account changes to save.'); return }
      const response = await request(row._id ? `accounts/${row._id}` : 'accounts', result)
      onSaved(row._id ? 'Account updated.' : response.invitationSent ? 'Staff invitation sent.'
        : 'Account created. Email delivery failed. Use Send setup link to retry.')
    }}>
    {row._id ? <><p>{row.email}</p><Field name="access" label="Account access" options={accessOptions} defaultValue={row.access || 'active'} /></> :
      <><Field name="name" label="Full name" maxLength={120} required /><Field name="email" label="Email address" type="email" required /></>}
    {rider && <>
      <Field name="vehicle" label="Vehicle" options={[['bike', 'Bike'], ['car', 'Car'], ['van', 'Van'], ['truck', 'Truck']]}
        defaultValue={row.agent?.vehicle || 'bike'} />
      <Field name="capacity" label="Assignment capacity override" type="number" min="1" max="10" defaultValue={row.agent?.capacity || ''}
        hint="Leave blank to use the operational default." />
    </>}
    {rider && <ServiceAreas areas={resource.data.items} selected={selectedAreas} onChange={setSelectedAreas} />}
    {manager && editable && <Field name="managedHubs" label="Managed hubs"
      options={options(resource.data.items)} defaultValue={row.managedHubs || []}
      size={Math.min(6, resource.data.items.length + 1)} multiple required />}
    {(rider ? !resource.data.items.some((area) => area.active) : needsList && !editable) &&
      <Notice>Configure active {rider ? 'service areas' : 'hubs'} before assigning coverage.</Notice>}
  </OperationForm>
}

function NetworkEditor({ kind, row, onClose, onSaved }) {
  const load = useCallback((signal) => kind === 'hubs' ? Promise.resolve({ items: [] }) : request('hubs?limit=100', undefined, signal), [kind])
  const hubs = useResource(load, 'network-hubs')
  if (!hubs.data) return <ResourceStatus resource={hubs} loading="Loading hubs…" />
  const lane = kind === 'lanes'
  const area = kind === 'areas'
  const choices = options(hubs.data.items)
  const label = { hubs: 'hub', areas: 'service area', lanes: 'transport route' }[kind]
  return <OperationForm title={`${row._id ? 'Edit' : 'Add'} ${label}`} onClose={onClose} onSave={async (data) => {
    const value = Object.fromEntries(data)
    value.active = asBool(value.active)
    if (area) {
      value.hub ||= null
      value.direct = asBool(value.direct)
      value.pins = value.pins.split(/[\s,]+/).filter(Boolean)
    }
    if (kind === 'hubs') {
      value.point = [Number(value.longitude), Number(value.latitude)]
      delete value.longitude
      delete value.latitude
    }
    await request(kind + (row._id ? `/${row._id}` : ''), value)
    onSaved(`${label[0].toUpperCase() + label.slice(1)} saved.`)
  }}>
    {lane ? <>
      <Field name="origin" label="Origin hub" options={choices} defaultValue={row.origin || ''} required />
      <Field name="destination" label="Destination hub" options={choices} defaultValue={row.destination || ''} required />
    </> : <>
      <Field name="name" label="Name" defaultValue={row.name} maxLength={120} required />
      <div className={ui.fieldGrid}><Field name="city" label="City" defaultValue={row.city} required />
        <Field name="state" label="State" defaultValue={row.state} required /></div>
      {area ? <>
        <Field name="pins" label="PIN codes" defaultValue={row.pins?.join(', ')} hint="Separate multiple PIN codes with commas." multiline required />
        <Field name="hub" label="Serving hub" options={[[ '', 'No hub' ], ...choices]} defaultValue={row.hub || ''} />
        <Field name="direct" label="Direct delivery eligibility" options={activeOptions} defaultValue={String(row.direct ?? true)} />
      </> : <>
        <Field name="address" label="Hub address" defaultValue={row.address} maxLength={500} required />
        <Field name="pincode" label="PIN code" defaultValue={row.pincode} pattern="[0-9]{6}" required />
        <div className={ui.fieldGrid}>
          <Field name="longitude" label="Longitude" type="number" step="any" min="-180" max="180" defaultValue={row.point?.[0]} required />
          <Field name="latitude" label="Latitude" type="number" step="any" min="-90" max="90" defaultValue={row.point?.[1]} required />
        </div>
      </>}
    </>}
    <Field name="active" label="Status" options={activeOptions} defaultValue={String(row.active ?? true)} />
  </OperationForm>
}

function LaneHub({ value, hubs }) {
  return hubs?.find((hub) => hub._id === value)?.name || value
}

function Records({ kind }) {
  const [searchParams] = useSearchParams()
  const [filter, setFilter] = useState(() => kind === 'shipments' ? { hub: searchParams.get('hub') || '' } : {})
  const [offset, setOffset] = useState(0)
  const [editor, setEditor] = useState(null)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const accountRole = roles[kind]
  const resourceName = accountRole ? 'accounts' : kind
  const route = resourceName + '?' + queryString({ ...filter, role: accountRole || '', offset, limit: 12 })
  const load = useCallback((signal) => request(route, undefined, signal), [route])
  const resource = useResource(load, route, kind === 'shipments' ? 10000 : 0)
  const loadHubs = useCallback((signal) => ['lanes', 'shipments'].includes(kind) ? request('hubs?limit=100', undefined, signal) : Promise.resolve(null), [kind])
  const hubNames = useResource(loadHubs, kind)
  const network = ['hubs', 'areas', 'lanes'].includes(kind)
  const filters = accountRole ? [['access', 'Account access', [['', 'All levels'], ...accessOptions]]] : network ?
    [['active', 'Network status', [['', 'All statuses'], ...activeOptions]]] :
    kind === 'shipments' ? [['type', 'Shipment type', types], ['status', 'Shipment stage', [['', 'All stages'], ...statuses.map((value) => [value, statusLabel(value)])]],
      ['assignmentState', 'Assignment', [['', 'All assignments'], ['pending', 'Pending'], ['assigned', 'Assigned'], ['finished', 'Finished'], ['cancelled', 'Cancelled']]],
      ['hub', 'Hub', [['', 'All hubs'], ...options(hubNames.data?.items)]],
      ['custody', 'Custody', [['', 'All locations'], ['sender', 'Sender'], ['agent', 'Rider'], ['hub', 'At a hub'], ['recipient', 'Recipient']]]] :
      kind === 'cash' ? [['type', 'Shipment type', types]] : []
  function saved(text) { setEditor(null); setMessage(text); resource.retry() }
  const edit = (row) => <Button variant="secondary" onClick={() => { setEditor(row); setMessage(''); setError('') }}>Edit</Button>
  const columns = accountRole ? [
    ['Account', (row) => detail(row.email, row.name || 'Account')], ['Access', (row) => row.access || 'active'],
    ...(kind === 'riders' ? [['Availability', (row) => detail(`${row.workload}/${row.capacity} active`, !row.agent?.online ? 'Offline' :
      row.workload < row.capacity ? 'Available' : 'Busy')]] : []),
    ['Actions', (row) => <div className={s.actions}>{edit(row)}
      {row.setupPending && row.access === 'active' && <Button variant="secondary" onClick={async () => {
        setError(''); setMessage('')
        try {
          const result = await request(`accounts/${row._id}/invite`, {})
          setMessage(result.invitationSent ? 'Setup link sent.' : 'Email delivery failed.')
        } catch (error) { setError(error.message) }
      }}>Send setup link</Button>}
    </div>]
  ] : kind === 'audit' ? [
    ['Action', (row) => readable(row.action)], ['Actor', (row) => detail(row.actor, row.role)],
    ['Target', (row) => row.target], ['Recorded', (row) => <RecordedTime value={row.createdAt} />]
  ] : kind === 'shipments' || kind === 'cash' ? [
    ['Reference', (row) => <ShipmentReference value={row.reference} />],
    ['Service', (row) => detail(row.origin && `${row.origin} → ${row.destination}`, shipmentType(row.type) || 'Historical')],
    ...(kind === 'cash' ? [['Cash received', (row) => formatINR(row.payment.amountMinor)],
      ['Recorded', (row) => <RecordedTime value={row.payment.collectedAt} />]] : [
      ['Stage', (row) => <StatusBadge status={row.status} />],
      ['Assignment', (row) => row.assignmentState ? detail(legLabel(row.leg), assignmentLabel(row.assignmentState, row.leg)) : '—'],
      ['Operations', (row) => <div className={ui.tight}>
        {['pending', 'assigned'].includes(row.assignmentState) && row.custody !== 'agent' &&
          <Button variant="secondary" onClick={() => { setEditor(row); setMessage('') }}>Manage assignment</Button>}
        <History events={row.events} assignments={row.assignments} />
      </div>]])
  ] : [
    ...(kind === 'lanes' ? [
      ['Origin', (row) => <LaneHub value={row.origin} hubs={hubNames.data?.items} />],
      ['Destination', (row) => <LaneHub value={row.destination} hubs={hubNames.data?.items} />]
    ] : [['Name', (row) => detail(`${row.city}, ${row.state}`, row.name)]]),
    ...(kind === 'areas' ? [['PIN codes', (row) => row.pins.join(', ')], ['Direct delivery', (row) => row.direct ? 'Eligible' : 'Off']] : []),
    ...(kind === 'hubs' ? [['Address', (row) => `${row.address} · ${row.pincode}`]] : []),
    ['Status', (row) => detail(row.demo ? 'Synthetic demo' : '', row.active ? 'Active' : 'Inactive')],
    ['Actions', (row) => <div className={s.actions}>{edit(row)}
      {kind === 'hubs' && <Link to={`/admin/shipments?hub=${row._id}`}>View shipments</Link>}
    </div>]
  ]
  return <>
    <SearchForm key={kind === 'shipments' ? hubNames.data ? 'hub-list' : 'hub-loading' : kind} filter={filter} filters={filters} placeholder={kind === 'lanes' ? 'Search by hub ID' :
      ['shipments', 'cash'].includes(kind) ? 'Search by shipment reference' : 'Search records'} onSearch={(value) => { setFilter(value); setOffset(0) }} />
    <Notice type="success">{message}</Notice><Notice type="error">{error}</Notice>
    {(network || (accountRole && accountRole !== 'user')) && <div>
      <Button onClick={() => { setEditor({}); setMessage(''); setError('') }}>{network ? `Add ${{ hubs: 'hub', areas: 'service area', lanes: 'route' }[kind]}` : 'Invite staff member'}</Button>
    </div>}
    {editor && (kind === 'shipments' ? <AssignmentEditor key={editor.orderID} row={editor} onClose={() => setEditor(null)} onSaved={saved} /> :
      network ? <NetworkEditor key={editor._id || 'new'} kind={kind} row={editor} onClose={() => setEditor(null)} onSaved={saved} /> :
        <AccountEditor key={editor._id || 'new'} row={editor} accountRole={accountRole} onClose={() => setEditor(null)} onSaved={saved} />)}
    <PageTable resource={resource} columns={columns} label={titles[kind]} offset={offset} onPage={setOffset} />
  </>
}

export default function AdminWorkspace() {
  const { section = 'dashboard' } = useParams()
  if (!Object.hasOwn(titles, section)) return <Navigate to="/admin" replace />
  return <>
    <header className={s.header}><div><h1>{titles[section]}</h1>
      {section === 'dashboard' && <p className={ui.muted}>Shipments, dispatch, network and recorded cash activity.</p>}
      {section === 'cash' && <p className={ui.muted}>Simulated cash collections recorded by delivery agents.</p>}
    </div></header>
    {section === 'dashboard' ? <Dashboard /> : section === 'settings' ? <SettingsPage /> : <Records key={section} kind={section} />}
  </>
}
