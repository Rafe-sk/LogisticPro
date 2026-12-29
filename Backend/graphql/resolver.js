import { customerStage, recordedStage } from '../services/lifecycle.js'
import { GraphQLError } from 'graphql'
import User from '../models/userModel.js'
import Order from '../models/orderModel.js'
import Parcel from '../models/parcelModel.js'
import Payment from '../models/paymentModel.js'
import { HttpError } from '../services/http.js'
import { ownedOrder } from '../services/orders.js'
import { assignedOrders, cancellable, mutable, nextStep } from '../services/booking.js'
import { paymentView } from '../controllers/paymentController.js'
import { emailAddress, objectId, pagination } from '../services/validation.js'

import { assignedHubs, metrics } from '../services/administration.js'
import { requireHybrid, role } from '../services/operations.js'

const graphError = (message, code) => new GraphQLError(message, { extensions: { code } })
const resultOrder = { createdAt: -1, _id: -1 }

function enforceIdentity(principal, value, key, normalize) {
    if (normalize(principal[key]) !== normalize(value)) throw graphError('Access denied', 'FORBIDDEN')
}

function validated(resolver) {
    return async (parent, args, { principal }) => {
        if (!principal) throw graphError('Sign in required', 'UNAUTHENTICATED')
        try {
            return await resolver(args, principal)
        } catch (error) {
            if (!(error instanceof HttpError)) throw error
            throw graphError(error.message, ({ 403: 'FORBIDDEN', 404: 'NOT_FOUND', 503: 'SERVICE_UNAVAILABLE' })[error.status] || 'BAD_USER_INPUT')
        }
    }
}

export default {
    Query: {
        assignedShipments: validated(async (page, principal) => {
            const orders = await assignedOrders(principal, pagination(page))
            return orders.map((order) => ({
                orderID: order.orderID, status: order.status, stage: recordedStage(order), shipmentType: order.logistics?.type,
                assignmentMode: order.logistics?.assignments.findLast((entry) => entry.agent === principal.userid)?.mode,
                active: order.agentId === principal.userid && !['delivered', 'cancelled'].includes(order.status)
            }))
        }),
        managedHubs: validated(async (args, principal) => {
            role(principal, 'hub manager')
            requireHybrid()
            return (await assignedHubs(principal)).map((hub) => ({ ...hub, id: hub._id.toString() }))
        }),
        operationsSummary: validated((args, principal) => {
            role(principal, 'admin')
            requireHybrid()
            return metrics()
        }),
        getUserByEmail: validated(({ email }, principal) => {
            enforceIdentity(principal, email, 'email', emailAddress)
            return User.findById(principal.userid).select('name email phone address city pincode state').lean()
        }),
        getOrder: validated(async ({ userid, orderID }, principal) => {
            enforceIdentity(principal, userid, 'userid', objectId)
            const order = await ownedOrder(principal, orderID)
            return { ...order.toObject(), stage: customerStage(order) }
        }),
        getOrdersByUser: validated(async ({ userid, ...page }, principal) => {
            enforceIdentity(principal, userid, 'userid', objectId)
            const { limit, offset } = pagination(page)
            const orders = await Order.aggregate([
                { $match: { userid: principal.userid } },
                { $sort: resultOrder },
                { $skip: offset },
                { $limit: limit },
                { $project: { orderID: 1, createdAt: 1, status: 1, totalAmount: 1, trackingReference: 1, workflowVersion: 1, payment: 1, pickup: 1, delivery: 1, parcel: 1, 'logistics.type': 1, 'logistics.assignmentState': 1, 'logistics.activeLeg': 1, 'logistics.coordinationVersion': 1, 'logistics.legs.milestone': 1 } },
                {
                    $lookup: {
                        from: Payment.collection.name,
                        localField: 'orderID',
                        foreignField: 'orderID',
                        pipeline: [
                            { $sort: resultOrder },
                            { $limit: 1 },
                            { $project: { paymentStatus: 1, price: 1 } }
                        ],
                        as: 'payments'
                    }
                }
            ]).option({ maxTimeMS: 2000 })
            return orders.map((order) => ({
                orderId: order.orderID,
                shipmentType: order.logistics?.type, assignmentState: order.logistics?.assignmentState,
                date: order.createdAt?.toISOString().split('T')[0] || '',
                status: order.status, stage: customerStage(order),
                totalAmount: order.payment ? order.payment.amountMinor / 100 : order.payments[0]?.price ?? order.totalAmount ?? 0,
                amountMinor: order.payment?.amountMinor,
                paymentStatus: order.payment?.status,
                trackingReference: order.trackingReference,
                canCancel: cancellable(order),
                nextStep: mutable(order) ? nextStep(order) : null
            }))
        }),
        getParcel: validated(async ({ orderID }, principal) => {
            const order = await ownedOrder(principal, orderID)
            if (order.workflowVersion) return order.parcel ? { ...order.parcel.toObject(), id: order.orderID, orderID: order.orderID } : null
            return Parcel.findOne({ orderID: order.orderID }).sort({ _id: 1 })
        }),
        getPayment: validated(async ({ orderID }, principal) => {
            const order = await ownedOrder(principal, orderID)
            if (order.workflowVersion) return paymentView(order)
            return Payment.findOne({ orderID: order.orderID }).sort(resultOrder)
        })
    },
    Order: {
        shipmentType: (order) => order.logistics?.type,
        assignmentState: (order) => order.logistics?.assignmentState
    },
    Payment: {
        date: (payment) => payment.date.toISOString()
    }
}
