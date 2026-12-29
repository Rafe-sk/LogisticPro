import { useDark } from '../appearance.js'
import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { legLabel, roadEstimate } from '../logistics.js'
import { Button } from './UI.jsx'
import ui from './UI.module.css'
import s from '../pages/Operations.module.css'

const tileKey = import.meta.env.VITE_GEOAPIFY_TILE_KEY
const attribution = 'Powered by <a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a>'

function MapPanel({ legs, demo, dark }) {
  const [failed, setFailed] = useState(false)
  const mapRef = useRef(null)
  const fitRef = useRef(null)
  useEffect(() => {
    const map = L.map(mapRef.current, { scrollWheelZoom: false, maxZoom: 19 })
    if (!demo && tileKey) {
      L.tileLayer(`https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(tileKey)}`,
        { attribution, maxZoom: 19 }).on('tileerror', () => setFailed(true)).addTo(map)
    }
    const routes = L.featureGroup().addTo(map)
    const darkBackground = dark && (demo || !tileKey)
    for (const leg of legs) {
      const points = leg.route.lines.map((line) => line.map(([lng, lat]) => [lat, lng]))
      const color = leg.kind.includes('intercity') ? (darkBackground ? '#ffc370' : '#9b5200') : (darkBackground ? '#a3c8ff' : '#113762')
      L.polyline(points, { color: leg.kind.startsWith('return_') ? (darkBackground ? '#f0c7ff' : '#7234a0') : color, weight: 4,
        dashArray: leg.kind.startsWith('return_') ? '8 5' : undefined }).addTo(routes)
      const stops = {
        direct: ['Pickup', 'Delivery'], pickup: ['Pickup', 'Origin hub'], intercity: ['Origin hub', 'Destination hub'],
        last_mile: ['Destination hub', 'Delivery'], return_direct: ['Return departure', 'Sender'],
        return_pickup: ['Return departure', 'Destination hub'], return_intercity: ['Destination hub', 'Origin hub'],
        return_last_mile: ['Origin hub', 'Sender']
      }[leg.kind]
      if (!stops) continue
      for (const [index, roadEnd] of [points[0][0], points.at(-1).at(-1)].entries()) {
        const verified = index === 0 ? leg.fromPoint : leg.toPoint
        const point = verified?.length === 2 ? [verified[1], verified[0]] : roadEnd
        if (verified?.length === 2 && map.distance(point, roadEnd) > 8) {
          L.polyline([point, roadEnd], { color: darkBackground ? '#e2e8f0' : '#475569', weight: 2, dashArray: '2 5' }).addTo(routes)
        }
        const label = stops[index]
        const hub = label.includes('hub')
        L.circleMarker(point, { radius: hub ? 8 : 6, weight: hub ? 3 : 2, color: '#10213b',
          fillColor: hub ? '#a5b9ff' : index === 0 ? '#ffba43' : '#5cdbb8', fillOpacity: 1 })
          .bindTooltip(label).addTo(routes)
      }
    }
    const fit = () => {
      map.invalidateSize({ pan: false })
      map.fitBounds(routes.getBounds(), { padding: [28, 28], maxZoom: 15, animate: false })
    }
    fitRef.current = fit
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(mapRef.current)
    return () => { observer.disconnect(); map.remove() }
  }, [legs, demo, dark])
  return <><div><Button variant="secondary" onClick={() => fitRef.current?.()}>Fit route</Button></div>{failed && <small>Base map unavailable. Planned route remains visible.</small>}<div className={`${s.map} ${dark && !demo && tileKey ? s.mapNightTiles : ''}`} ref={mapRef} role="region" aria-label={demo ? 'Synthetic planned route map' : 'Planned route map'} /></>
}

export default function PlannedRoute({ logistics }) {
  const dark = useDark()
  const [open, setOpen] = useState(false)
  const encoded = JSON.stringify(logistics?.legs?.filter((leg) => leg.route?.lines?.length) || [])
  const legs = useMemo(() => JSON.parse(encoded), [encoded])
  if (!legs?.length) return null
  const demo = logistics.provider === 'demo'
  return <section className={`${ui.card} ${ui.tight}`} aria-label="Planned route">
    <div className={ui.head}><div><h2>{demo ? 'Synthetic planned route' : 'Planned route'}</h2>
      <p>Estimated driving time excludes pickup, handling and assignment time.</p></div>
      <Button variant="secondary" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? 'Hide map' : 'Show map'}</Button></div>
    <ul className={s.routeLegs}>{legs.map(({ kind, route }) => <li key={kind}>
      {legLabel(kind)} · {(route.distance / 1000).toFixed(1)} km · {roadEstimate(route.seconds)}
    </li>)}</ul>
    {!demo && <small>Powered by <a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a></small>}
    {open && <p className={ui.muted}>Orange marks departure, green marks arrival and blue marks hubs. Purple dashes show return legs. Short dotted links connect verified stops to snapped road endpoints when they differ.</p>}
    {open && <MapPanel key={String(dark)} legs={legs} demo={demo} dark={dark} />}
  </section>
}
