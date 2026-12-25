import express from 'express'
import { createParcel, getParcels } from '../controllers/parcelController.js'
import { requireAuth } from '../middleware/auth.js'

const router = express.Router()
router.use(requireAuth)
router.post('/createParcel', createParcel)
router.get('/getParcels', getParcels)
export default router
