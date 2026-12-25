import { Link } from 'react-router-dom'
import styles from './Navigation.module.css'

export default function Logo({ to = '/' }) {
  return <Link to={to} className={styles.logo}><img src="/logisticpro.svg" width="40" height="40" alt="" /><span>Logistic<span>Pro</span></span></Link>
}
