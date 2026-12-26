import { useEffect, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { legLabel, roadEstimate } from '../logistics.js'
import { Button } from './UI.jsx'
import ui from './UI.module.css'
import s from '../pages/Operations.module.css'

const tileKey = import.meta.env.VITE_GEOAPIFY_TILE_KEY
const attribution = 'Powered by <a href="https://www.geoapify.com/">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright">© OpenStreetMap contributors</a> · <a href="https://openmaptiles.org/">© OpenMapTiles</a>'

function MapPanel({ legs, demo }) {
  const mapRef = useRef(null)
  useEffect(() => {
    const map = L.map(mapRef.current, { scrollWheelZoom: false, maxZoom: 19 })
    if (!demo && tileKey) {
      L.tileLayer(`https://maps.geoapify.com/v1/tile/osm-bright/{z}/{x}/{y}.png?apiKey=${encodeURIComponent(tileKey)}`,
        { attribution, maxZoom: 19 }).addTo(map)
    }
    const routes = L.featureGroup().addTo(map)
    for (const leg of legs) {
      const points = leg.route.lines.map((line) => line.map(([lng, lat]) => [lat, lng]))
      const color = leg.kind === 'intercity' ? '#9b5200' : '#113762'
      L.polyline(points, { color, weight: 4 }).addTo(routes)
      L.circleMarker(points[0][0], { radius: 5, color, fillOpacity: 1 }).bindTooltip(legLabel(leg.kind)).addTo(routes)
      L.circleMarker(points.at(-1).at(-1), { radius: 5, color, fillOpacity: 1 }).addTo(routes)
    }
    const fit = () => {
      map.invalidateSize({ pan: false })
      map.fitBounds(routes.getBounds(), { padding: [28, 28], maxZoom: 15 })
    }
    fit()
    const observer = new ResizeObserver(fit)
    observer.observe(mapRef.current)
    return () => { observer.disconnect(); map.remove() }
  }, [legs, demo])
  return <div className={s.map} ref={mapRef} role="region" aria-label={demo ? 'Synthetic planned route map' : 'Planned route map'} />
}

export default function PlannedRoute({ logistics }) {
  const [open, setOpen] = useState(false)
  const legs = logistics?.legs?.filter((leg) => leg.route?.lines?.length)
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
    {open && <MapPanel legs={legs} demo={demo} />}
  </section>
}
