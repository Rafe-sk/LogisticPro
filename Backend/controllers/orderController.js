import { customerStage } from '../services/lifecycle.js'
import Order from '../models/orderModel.js'
import Payment from '../models/paymentModel.js'
import Parcel from '../models/parcelModel.js'
import Pickup from '../models/pickupAddressModel.js'
import Delivery from '../models/deliveryAddressModel.js'
import { HttpError } from '../services/http.js'
import { fields, orderReference, pagination } from '../services/validation.js'
import { ownedOrder } from '../services/orders.js'
import { cancelBooking, customerOrder, openBooking, quoteHybrid } from '../services/booking.js'

export async function createOrder(req, res) {
    const { requestId } = fields(req.body, ['requestId'])
    const { order, created } = await openBooking(req.principal, requestId)
    res.status(created ? 201 : 200).json(customerOrder(order))
}

export async function getOrder(req, res) {
    const { limit, offset } = pagination(fields(req.query, ['limit', 'offset']))
    const orders = await Order.find({ userid: req.principal.userid })
        .select('orderID status workflowVersion trackingReference payment createdAt logistics.type logistics.assignmentState')
        .sort({ createdAt: -1, _id: -1 }).skip(offset).limit(limit)
    res.json(orders.map((order) => ({
        orderID: order.orderID, status: order.status, trackingReference: order.trackingReference,
        createdAt: order.createdAt, shipmentType: order.logistics?.type, assignmentState: order.logistics?.assignmentState, payment: order.payment, legacy: !order.workflowVersion
    })))
}

export async function getOrderByOrderID(req, res) {
    const { orderID } = fields(req.body, ['orderID'])
    const order = await ownedOrder(req.principal, orderID)
    const details = customerOrder(order)
    if (!details.legacy) return res.json(details)
    const filter = { orderID: order.orderID }
    const [pickup, delivery, parcel, payment] = await Promise.all([
        Pickup.findOne(filter), Delivery.findOne(filter), Parcel.findOne(filter),
        Payment.findOne(filter).sort({ createdAt: -1, _id: -1 })
    ])
    res.json({ ...details, pickup, delivery, parcel, legacyPayment: payment })
}

export async function getQuote(req, res) {
    const { orderID, payer } = fields(req.body, ['orderID', 'payer'])
    res.json(await quoteHybrid(await ownedOrder(req.principal, orderID), payer))
}

export async function trackOrder(req, res) {
    const { orderID } = fields(req.body, ['orderID'])
    const ref = orderReference(orderID)
    const order = await Order.findOne({ trackingReference: ref }).select('trackingReference status events.status events.at events.leg createdAt logistics.type logistics.assignmentState logistics.activeLeg logistics.coordinationVersion logistics.legs.milestone -_id').lean()
    if (!order) throw new HttpError(404, 'Tracking reference not found')
    res.json({
        orderID: order.trackingReference, status: customerStage(order), createdAt: order.createdAt,
        shipmentType: order.logistics?.type, assignmentState: order.logistics?.assignmentState,
        events: (order.events || []).filter(({ status }) => status !== 'hub_dispatch_ready').map(({ status, at, leg }) => ({ status, at, ...(order.logistics?.type && leg ? { leg } : {}) }))
    })
}

export async function cancelOrder(req, res) {
    const { orderID } = fields(req.body, ['orderID'])
    const order = await cancelBooking(req.principal, orderID)
    res.json({ message: 'Order cancelled successfully', order: customerOrder(order) })
}
