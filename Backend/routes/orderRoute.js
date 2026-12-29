import { issueProof } from '../services/proof.js'
import { sendShipmentDocument, shipmentDocument } from '../services/documents.js'
import { fields, orderReference } from '../services/validation.js'
import express from 'express'
import { createOrder, getOrder, getOrderByOrderID, cancelOrder, trackOrder, getQuote } from '../controllers/orderController.js'
import { requireAuth } from '../middleware/auth.js'
import { rateLimit } from '../services/rateLimit.js'

const router = express.Router()
router.post('/getByOrderID', rateLimit('tracking', 60, 15), trackOrder)
router.use(requireAuth)
router.post('/createOrder', createOrder)
router.get('/getOrder', getOrder)
router.post('/details', getOrderByOrderID)
router.post('/quote', getQuote)
router.post('/cancelOrder', cancelOrder)
router.post('/handover-code', rateLimit('handover-issue', 24, 15, (req) => req.principal.userid), async (req, res) => {
    const { orderID } = fields(req.body, ['orderID'])
    res.json(await issueProof(req.principal, orderReference(orderID)))
})
router.get('/documents/:orderID/:type', async (req, res) => {
    const { orderID, type } = req.params
    const order = await shipmentDocument(req.principal, orderReference(orderID), type)
    await sendShipmentDocument(res, order, type)
})

export default router
