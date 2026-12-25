import express from 'express'
import { createPayment, getPayment } from '../controllers/paymentController.js'
import { requireAuth } from '../middleware/auth.js'

const router = express.Router()
router.use(requireAuth)
router.post('/createPayment', createPayment)
router.get('/getPayment', getPayment)
export default router
