import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { fields, orderReference, pagination } from '../services/validation.js'
import { advanceShipment, agentOrder, assignedOrders } from '../services/booking.js'

const router = express.Router()
router.use(requireAuth)

router.get('/shipments', async (req, res) => {
    const page = pagination(fields(req.query, ['limit', 'offset']))
    const orders = await assignedOrders(req.principal, page)
    res.json(orders.map(agentOrder))
})

router.post('/transition', async (req, res) => {
    const { orderID, status, codCollected } = fields(req.body, ['orderID', 'status', 'codCollected'])
    const order = await advanceShipment(req.principal, orderReference(orderID), status, codCollected)
    res.json(agentOrder(order))
})

export default router
