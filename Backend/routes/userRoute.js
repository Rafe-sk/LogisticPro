import express from 'express'
import { createUser, registerUser, loginUser, getSession, logout, requestPasswordReset, resetPassword } from '../controllers/userController.js'
import { requireAuth } from '../middleware/auth.js'
import { rateLimit } from '../services/rateLimit.js'

const router = express.Router()
router.post('/register', rateLimit('register', 15, 15), registerUser)
router.post('/login', rateLimit('login', 30, 15), loginUser)
router.get('/session', requireAuth, getSession)
router.post('/logout', logout)
router.post('/create', requireAuth, createUser)
router.post('/requestReset', rateLimit('recovery-request', 15, 15), requestPasswordReset)
router.post('/resetPassword', rateLimit('recovery-consume', 25, 15), resetPassword)

export default router
