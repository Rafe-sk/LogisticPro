import { useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, Boxes, ChevronDown, House, LayoutGrid, LogOut, Menu, Truck, UserRound } from 'lucide-react'
import { logOut, useAuth } from '../auth.js'
import Logo from './Logo.jsx'
import { Button, Notice } from './UI.jsx'
import ui from './UI.module.css'
import nav from './Navigation.module.css'
import s from './Workspace.module.css'

function WorkspaceShell() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const agent = user.role === 'delivery agent'
  const links = agent ? [['/agent', 'Assignments', Truck], ['/profile', 'Account settings', UserRound]] : [
    ['/dashboard', 'Overview', LayoutGrid], ['/orders', 'Shipments', Boxes],
    ['/addresses', 'Saved addresses', BookOpen], ['/profile', 'Account settings', UserRound]
  ]
  async function signOut() {
    try { await logOut(); navigate('/') }
    catch (error) { setError(error.message) }
  }
  return <>
    <a className={nav.skip} href="#main-content">Skip to content</a>
    <div className={s.layout}>
      <header className={s.bar}>
          <div className={s.mobile}><Logo to={agent ? '/agent' : '/dashboard'} /></div>
          <span className={`${ui.muted} ${s.barLabel}`}>{agent ? 'Delivery agent workspace' : 'Customer workspace'}</span>
          <div className={s.user}><span className={s.avatar} aria-hidden>{(user.name || user.email).charAt(0).toUpperCase()}</span><span>{user.name || user.email}</span></div>
          <Button className={s.mobile} variant="secondary" aria-label={open ? 'Close workspace navigation' : 'Open workspace navigation'}
            aria-expanded={open} aria-controls="workspace-navigation" onClick={() => setOpen(!open)}>{open ? <ChevronDown size={18} aria-hidden /> : <Menu size={18} aria-hidden />}</Button>
      </header>
      <aside className={s.sidebar} id="workspace-navigation" data-open={open}>
        <Logo to={agent ? '/agent' : '/dashboard'} />
        <div className={ui.tight}><p className={s.group}>Workspace</p>
          <nav className={s.nav} aria-label="Workspace">
            {links.map(([to, name, Icon]) => <NavLink key={to} id={to === '/orders' ? 'profile-orders-tab' : undefined} to={to}><Icon size={18} aria-hidden />{name}</NavLink>)}
          </nav>
        </div>
        <div className={s.sidebarBottom}>
          <nav className={s.nav} aria-label="Account and site"><NavLink to="/home"><House size={18} aria-hidden />Public site</NavLink></nav>
          <button className={s.signout} onClick={signOut}><LogOut size={18} aria-hidden />Sign out</button>
          <Notice type="error">{error}</Notice>
        </div>
      </aside>
      <main id="main-content" tabIndex={-1} className={s.main}><Outlet /></main>
    </div>
  </>
}

export default function Workspace() {
  const { pathname } = useLocation()
  return <WorkspaceShell key={pathname} />
}
