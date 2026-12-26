import { workspaceHome } from '../logistics.js'
import { ClipboardList, PackageCheck, Truck, ArrowRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth.js'
import Logo from '../components/Logo.jsx'
import CreateShipment from '../components/CreateShipment.jsx'
import TrackingForm from './TrackingForm.jsx'
import ui from '../components/UI.module.css'
import s from './Home.module.css'

const workflow = [
  [ClipboardList, 'Prepare your shipment', 'Enter the pickup and delivery addresses and add parcel details. Save a draft and return when you’re ready.'],
  [PackageCheck, 'Book with cash on delivery', 'Review an itemized shipment quote and confirm the booking. The demo records the COD status during delivery.'],
  [Truck, 'Follow shipment updates', 'Use the tracking reference to see recorded pickup, transit and delivery updates.']
]

export default function Home() {
  const { user } = useAuth()
  return <div className={s.page}>
    <main id="main-content" tabIndex={-1}>
      <section className={s.hero}>
        <div className={`${ui.wrap} ${s.heroGrid}`}>
          <div className={s.heroCopy}>
            <span className={s.marker}>Logistics demo</span>
            <h1>Book and track<br />your shipments.</h1>
            <p>Try booking, pricing and tracking a sample shipment. No real courier service or cash collection is provided.</p>
            <div className={ui.actions}><CreateShipment id="hero-create-order" /><a href="#tracking" className={`${ui.button} ${ui.secondary}`}>Track shipment <ArrowRight size={16} aria-hidden /></a></div>
          </div>
          <figure className={s.heroPhoto}><img src="/logistics-depot.webp" width="1440" height="960" fetchPriority="high" alt="A courier moves boxed parcels beside a navy delivery van at a depot." /></figure>
        </div>
      </section>
      <div className={ui.wrap}>
        <section className={s.tracking} id="tracking" aria-labelledby="tracking-title">
          <div><h2 id="tracking-title">Track a shipment</h2><p>Enter the reference from your booking confirmation to see recorded updates.</p></div>
          <TrackingForm />
        </section>
        <section className={s.workflow} id="workflow" aria-labelledby="workflow-title">
          <div><h2 id="workflow-title">How it works</h2></div>
          <div className={s.flowGrid}>{workflow.map(([Icon, title, copy]) => <article key={title} className={ui.card}><span className={s.icon}><Icon size={22} aria-hidden /></span><h3>{title}</h3><p>{copy}</p></article>)}</div>
        </section>
      </div>
    </main>
    <footer className={s.footer}><div className={`${ui.wrap} ${s.bar}`}><Logo /><p className={ui.muted}>Logistics portfolio demonstration.</p><nav aria-label="Footer"><a href="#workflow">How it works</a><a href="#tracking">Tracking</a><Link to={user ? workspaceHome(user.role) : '/login'}>{user ? 'Workspace' : 'Sign in'}</Link></nav></div></footer>
  </div>
}
