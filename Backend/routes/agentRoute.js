import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { booleanValue, fields, oneOf, orderReference, text, pagination } from '../services/validation.js'
import { advanceShipment, agentOrder, assignedOrders } from '../services/booking.js'

import Order from '../models/orderModel.js'
import { confirmReturnTransfer, failDelivery, hubAddresses, riderAvailability, riderTransition, riderView } from '../services/dispatch.js'
import { role } from '../services/operations.js'
import { config } from '../config.js'

const router = express.Router()
router.use(requireAuth, (req, res, next) => { role(req.principal, 'delivery agent'); next() })
router.get('/availability', async (req, res) => {
    res.json(config.mapsProvider === 'disabled' ? null : await riderAvailability(req.principal))
})
router.post('/availability', async (req, res) => {
    const { online } = fields(req.body, ['online'])
    res.json(await riderAvailability(req.principal, booleanValue(online, 'online setting')))
})

router.get('/shipments', async (req, res) => {
    const page = pagination(fields(req.query, ['limit', 'offset']))
    const orders = await assignedOrders(req.principal, page)
    const hubs = await hubAddresses(orders)
    res.json(orders.map((order) => order.logistics ? riderView(order, req.principal.userid, hubs) : agentOrder(order)))
})

router.post('/transition', async (req, res) => {
    const { orderID, status, codCollected, otp, key } = fields(req.body, ['orderID', 'status', 'codCollected', 'otp', 'key'])
    const id = orderReference(orderID)
    if (await Order.exists({ orderID: id, 'logistics.type': { $exists: true } })) {
        const order = await riderTransition(req.principal, id, text(status, 'shipment status'), codCollected, otp, key === undefined ? undefined : text(key, 'transition key'))
        return res.json(riderView(order, req.principal.userid, await hubAddresses([order])))
    }
    if (otp !== undefined || key !== undefined) fields({ otp, key }, [])
    res.json(agentOrder(await advanceShipment(req.principal, id, status, codCollected)))
})

router.post('/delivery-failure', async (req, res) => {
    const { orderID, attempt, reason, notes, atStop } = fields(req.body, ['orderID', 'attempt', 'reason', 'notes', 'atStop'])
    const order = await failDelivery(req.principal, orderReference(orderID), attempt, reason, notes, atStop)
    res.json(riderView(order, req.principal.userid, await hubAddresses([order])))
})

router.post('/return-transfer', async (req, res) => {
    const { orderID, id, action } = fields(req.body, ['orderID', 'id', 'action'])
    const order = await confirmReturnTransfer(req.principal, orderReference(orderID), text(id, 'transfer ID', { max: 40 }),
        oneOf(action, ['release', 'receive'], 'custody action'))
    res.json(riderView(order, req.principal.userid, await hubAddresses([order])))
})
export default router
