import { orderReference } from './validation.js'
import Order from '../models/orderModel.js'
import { HttpError } from './http.js'

export async function ownedOrder(principal, rawId) {
    const orderID = orderReference(rawId)
    const order = await Order.findOne({ orderID, userid: principal.userid })
    if (!order) throw new HttpError(404, 'Order not found')
    return order
}
