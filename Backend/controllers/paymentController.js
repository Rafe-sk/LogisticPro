import Payment from '../models/paymentModel.js'
import { fields, pagination } from '../services/validation.js'
import { ownedOrder } from '../services/orders.js'
import { confirmBooking, customerOrder } from '../services/booking.js'

export function paymentView(order) {
    if (!order.payment) return null
    return {
        orderID: order.orderID, paymentMethod: order.payment.method, paymentStatus: order.payment.status,
        amountMinor: order.payment.amountMinor, currency: order.payment.currency,
        price: order.payment.amountMinor / 100, date: order.payment.recordedAt
    }
}

export async function createPayment(req, res) {
    const { orderID, paymentMethod, revision, planReference, payer } = fields(req.body, ['orderID', 'paymentMethod', 'revision', 'planReference', 'payer'])
    const { order, confirmed } = await confirmBooking(req.principal, orderID, revision, paymentMethod, planReference, payer)
    res.status(confirmed ? 201 : 200).json({ order: customerOrder(order) })
}

export async function getPayment(req, res) {
    const { orderID, ...page } = fields(req.query, ['orderID', 'limit', 'offset'])
    const { limit, offset } = pagination(page)
    const order = await ownedOrder(req.principal, orderID)
    if (order.workflowVersion) return res.json(order.payment && offset === 0 ? [paymentView(order)] : [])
    res.json(await Payment.find({ orderID: order.orderID }).select('orderID price paymentMethod paymentStatus date')
        .sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit))
}
