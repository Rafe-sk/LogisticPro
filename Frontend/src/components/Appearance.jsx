import { Moon, Sun } from 'lucide-react'
import { setAppearance, useDark } from '../appearance.js'
import { Button } from './UI.jsx'
import s from './Navigation.module.css'

export default function Appearance() {
  const dark = useDark()
  const label = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return <Button className={s.themeButton} variant="secondary" aria-label={label} title={label}
    onClick={() => setAppearance(dark ? 'light' : 'dark')}>
    {dark ? <Sun size={18} aria-hidden /> : <Moon size={18} aria-hidden />}
  </Button>
}
