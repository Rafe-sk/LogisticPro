import Appearance from './Appearance.jsx'
import { workspaceHome } from '../logistics.js'
import { useState } from 'react'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { Menu, X } from 'lucide-react'
import { useAuth } from '../auth.js'
import Logo from './Logo.jsx'
import { Button, ButtonLink } from './UI.jsx'
import s from './Navigation.module.css'
import ui from './UI.module.css'

function Navigation() {
  const { user } = useAuth()
  const [open, setOpen] = useState(false)
  const workspace = workspaceHome(user?.role)
  const links = <nav className={s.links} aria-label="Public navigation">
    <Link to="/tracking">Track shipment</Link>{!user && <a href="/#workflow">How it works</a>}
  </nav>
  const actions = <div className={ui.actions} aria-label="Account controls" role="group">
    <Appearance />
    {user ? <ButtonLink to={workspace}>Open workspace</ButtonLink> : <>
      <ButtonLink to="/login" variant="ghost">Sign in</ButtonLink>
      <ButtonLink to="/register">Create account</ButtonLink>
    </>}
  </div>
  return <header className={s.header}>
    <a className={s.skip} href="#main-content">Skip to content</a>
    <div className={ui.wrap}>
      <div className={s.inner}>
        <Logo />
        <div className={s.desktop}>{links}</div>
        <div className={s.desktop}>{actions}</div>
        {!open && <div className={s.quickTheme}><Appearance /></div>}
        <Button className={s.toggle} variant="secondary" aria-expanded={open} aria-controls="public-menu" onClick={() => setOpen(!open)}>
          {open ? <X size={18} aria-hidden /> : <Menu size={18} aria-hidden />} {open ? 'Close' : 'Menu'}
        </Button>
      </div>
      <div id="public-menu" className={s.mobile} hidden={!open} onClick={(event) => { if (event.target.closest('a')) setOpen(false) }}>{links}{actions}</div>
    </div>
  </header>
}

export default function PublicLayout() {
  const { pathname } = useLocation()
  return <><Navigation key={pathname} /><Outlet /></>
}
