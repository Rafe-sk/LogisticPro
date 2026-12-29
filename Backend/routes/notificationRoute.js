import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import Notification from '../models/notificationModel.js'
import { fields, objectId, pagination } from '../services/validation.js'
import { HttpError } from '../services/http.js'

const router = express.Router()
router.use(requireAuth, (req, res, next) => { res.set('Cache-Control', 'no-store'); next() })
const own = (req) => ({ recipient: req.principal.userid })
const visible = (req) => ({ ...own(req), dismissedAt: null })
const unread = (req) => ({ ...visible(req), readAt: null })

async function inbox(req, limit, offset) {
    const clearBefore = new Date()
    const [items, count] = await Promise.all([
        Notification.find(visible(req)).select('type title message orderID reference hub createdAt readAt')
            .sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit + 1).lean(),
        Notification.countDocuments(unread(req))
    ])
    return { items: items.slice(0, limit), more: items.length > limit, unread: count, clearBefore }
}

router.get('/', async (req, res) => {
    const { limit, offset } = pagination(fields(req.query, ['limit', 'offset']))
    res.json(await inbox(req, limit, offset))
})
router.post('/clear-all', async (req, res) => {
    const { clearBefore } = fields(req.body, ['clearBefore'])
    const cutoff = typeof clearBefore === 'string' && clearBefore.length === 24 ? new Date(clearBefore) : null
    const now = new Date()
    if (!cutoff || !Number.isFinite(cutoff.valueOf()) || cutoff.toISOString() !== clearBefore || cutoff > now) {
        throw new HttpError(400, 'Invalid inbox snapshot. Reload your notifications and try again.')
    }
    await Notification.updateMany({ ...visible(req), createdAt: { $lt: cutoff } }, { $set: { dismissedAt: now } })
    res.json(await inbox(req, 10, 0))
})
router.get('/unread', async (req, res) => res.json({ unread: await Notification.countDocuments(unread(req)) }))
router.post('/read-all', async (req, res) => {
    fields(req.body, [])
    await Notification.updateMany(unread(req), { $set: { readAt: new Date() } })
    res.json({ unread: await Notification.countDocuments(unread(req)) })
})
router.post('/:id/read', async (req, res) => {
    fields(req.body, [])
    const filter = { ...visible(req), _id: objectId(req.params.id, 'notification ID') }
    const result = await Notification.updateOne({ ...filter, readAt: null }, { $set: { readAt: new Date() } })
    if (!result.matchedCount && !await Notification.exists(filter)) throw new HttpError(404, 'Notification not found')
    res.json({ unread: await Notification.countDocuments(unread(req)) })
})
export default router
