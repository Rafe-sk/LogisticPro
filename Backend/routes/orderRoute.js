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
export default router
