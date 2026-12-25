import express from 'express'
import { pickup, delivery, listSavedAddresses, editSavedAddress } from '../controllers/addressController.js'
import { requireAuth } from '../middleware/auth.js'

const router = express.Router()
router.use(requireAuth)
router.get('/saved', listSavedAddresses)
router.post('/saved/update', editSavedAddress)
router.post('/createPickupAddress', pickup.create)
router.post('/createDeliveryAddress', delivery.create)
router.get('/getPickupAddress', pickup.get)
router.get('/getDeliveryAddress', delivery.get)
router.post('/updatePickupAddress', pickup.update)
router.post('/deletePickupAddress', pickup.remove)
router.post('/updateDeliveryAddress', delivery.update)
router.post('/deleteDeliveryAddress', delivery.remove)
export default router
