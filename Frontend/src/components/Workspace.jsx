import Appearance from './Appearance.jsx'
import Notifications from './Notifications.jsx'
import { useEffect, useRef, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { BookOpen, Boxes, X, ClipboardList, Coins, LayoutGrid, LogOut, Map, Menu, Settings, Truck, UserRound, Users, Warehouse } from 'lucide-react'
import { logOut, useAuth } from '../auth.js'
import { roleLabel, workspaceHome } from '../logistics.js'
import Logo from './Logo.jsx'
import { Button, Notice } from './UI.jsx'
import ui from './UI.module.css'
import nav from './Navigation.module.css'
import s from './Workspace.module.css'

function WorkspaceShell() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const drawerRef = useRef(null)
  const menuRef = useRef(null)
  const closeRef = useRef(null)
  const closeMenu = () => drawerRef.current?.close()
  useEffect(() => {
    if (!open) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    const desktop = matchMedia('(min-width: 961px)')
    const dialog = drawerRef.current
    dialog.showModal()
    closeRef.current?.focus()
    const resize = (event) => { if (event.matches) dialog?.close() }
    desktop.addEventListener('change', resize)
    return () => {
      document.body.style.overflow = previous
      desktop.removeEventListener('change', resize)
    }
  }, [open])
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const home = workspaceHome(user.role)
  const navigation = {
    admin: [['/admin', 'Overview', LayoutGrid], ['/admin/shipments', 'Shipments', Boxes],
      ['/admin/riders', 'Riders', Truck], ['/admin/customers', 'Customers', Users], ['/admin/managers', 'Hub managers', UserRound],
      ['/admin/hubs', 'Hubs', Warehouse], ['/admin/areas', 'Service areas', Map], ['/admin/lanes', 'Transport routes', Truck],
      ['/admin/settings', 'Operational settings', Settings], ['/admin/pricing', 'Pricing', Coins],
      ['/admin/failed', 'Failed deliveries', ClipboardList], ['/admin/returns', 'Returns', Truck], ['/admin/cash', 'Cash collections', Coins], ['/admin/audit', 'Audit log', ClipboardList]],
    'delivery agent': [['/agent', 'Assignments', Truck]],
    'hub manager': [['/hub', 'Hub operations', Warehouse]],
    user: [['/dashboard', 'Overview', LayoutGrid], ['/orders', 'Shipments', Boxes], ['/addresses', 'Saved addresses', BookOpen]]
  }
  const links = [...navigation[user.role], ['/profile', 'Account settings', UserRound]]
  async function signOut() {
    try { await logOut(); navigate('/') }
    catch (error) { setError(error.message) }
  }
  const sidebar = (mobile) => <>
    <Logo to={home} onClick={mobile ? closeMenu : undefined} />
    <div className={ui.tight}><p className={s.group}>Workspace</p>
      <nav className={s.nav} aria-label="Workspace">
        {links.map(([to, name, Icon]) => <NavLink key={to} id={!mobile && to === '/orders' ? 'profile-orders-tab' : undefined}
          end={to === '/admin'} to={to} onClick={mobile ? closeMenu : undefined}><Icon size={18} aria-hidden />{name}</NavLink>)}
      </nav>
    </div>
    <div className={s.sidebarBottom}>
      <button className={s.signout} onClick={signOut}><LogOut size={18} aria-hidden />Sign out</button>
      <Notice type="error">{error}</Notice>
    </div>
  </>
  return <>
    <a className={nav.skip} href="#main-content">Skip to content</a>
    <div className={s.layout}>
      <header className={s.bar}>
        <Button buttonRef={menuRef} className={s.mobile} variant="secondary" aria-label="Open workspace navigation"
          aria-expanded={open} aria-controls="workspace-navigation" onClick={() => setOpen(true)}>
          <Menu size={18} aria-hidden />
        </Button>
        <div className={s.mobile}><Logo to={home} /></div>
        <span className={`${ui.muted} ${s.barLabel}`}>{`${roleLabel(user.role)} workspace`}</span>
        <div className={s.controls}><Appearance /><Notifications user={user} />
          <div className={s.user}><span className={s.avatar} aria-hidden>{(user.name || user.email).charAt(0).toUpperCase()}</span>
            <span title={user.name || user.email}>{user.name || user.email}</span></div></div>
      </header>
      <aside className={s.sidebar}>{sidebar(false)}</aside>
      <dialog ref={drawerRef} id="workspace-navigation" className={s.drawer} aria-label="Workspace navigation"
        onClose={() => { setOpen(false); menuRef.current?.focus() }}
        onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); closeMenu() } }}
        onClick={(event) => { if (event.target === event.currentTarget) closeMenu() }}>
        {open && <div className={s.drawerBody}>
          <div><Button buttonRef={closeRef} variant="secondary" aria-label="Close workspace navigation" onClick={closeMenu}><X size={18} aria-hidden /></Button></div>
          {sidebar(true)}
        </div>}
      </dialog>
      <main id="main-content" tabIndex={-1} className={s.main}><Outlet /></main>
    </div>
  </>
}

export default function Workspace() {
  const { pathname } = useLocation()
  return <WorkspaceShell key={pathname} />
}
