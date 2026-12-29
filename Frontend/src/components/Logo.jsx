import { Link } from 'react-router-dom'
import { useAuth } from '../auth.js'
import { workspaceHome } from '../logistics.js'
import styles from './Navigation.module.css'

export default function Logo({ to, onClick }) {
  const { user } = useAuth()
  const destination = to || (user ? workspaceHome(user.role) : '/')

  return <Link to={destination} onClick={onClick} className={styles.logo}><img src="/logisticpro.svg" width="40" height="40" alt="" /><span>Logistic<span>Pro</span></span></Link>
}
