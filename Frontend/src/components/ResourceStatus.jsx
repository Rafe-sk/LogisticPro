import { Button, Notice } from './UI.jsx'
import ui from './UI.module.css'

export default function ResourceStatus({ resource, loading = 'Loading…' }) {
  if (resource.loading) return <Notice>{loading}</Notice>
  if (!resource.error) return null
  return <div className={ui.tight}><Notice type="error">{resource.error}</Notice><div><Button variant="secondary" onClick={resource.retry}>Try again</Button></div></div>
}
