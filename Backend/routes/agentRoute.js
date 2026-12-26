import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { booleanValue, fields, orderReference, pagination } from '../services/validation.js'
import { advanceShipment, agentOrder, assignedOrders } from '../services/booking.js'

import Order from '../models/orderModel.js'
import { hubAddresses, riderAvailability, riderTransition, riderView } from '../services/dispatch.js'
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
    const { orderID, status, codCollected } = fields(req.body, ['orderID', 'status', 'codCollected'])
    const id = orderReference(orderID)
    if (await Order.exists({ orderID: id, 'logistics.type': { $exists: true } })) {
        const order = await riderTransition(req.principal, id, status, codCollected)
        return res.json(riderView(order, req.principal.userid, await hubAddresses([order])))
    }
    res.json(agentOrder(await advanceShipment(req.principal, id, status, codCollected)))
})

export default router
