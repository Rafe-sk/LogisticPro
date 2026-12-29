import { buffer } from 'node:stream/consumers'
import PDFDocument from 'pdfkit'
import QRCode from 'qrcode'
import Order from '../models/orderModel.js'
import User from '../models/userModel.js'
import { config } from '../config.js'
import { HttpError } from './http.js'
import { oneOf } from './validation.js'

const titles = { label: 'Shipping label', booking: 'Booking receipt', cash: 'Cash collection receipt',
    delivery: 'Proof of delivery', return: 'Proof of return' }
const rupees = new Intl.NumberFormat('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const ist = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
const money = (minor) => 'Rs. ' + rupees.format(minor / 100)
const timestamp = (date) => date ? ist.format(date) + ' IST' : 'Unavailable'
const payer = (payment) => payment.collectionPoint === 'pickup' ? 'Sender at pickup' : 'Receiver at final delivery'
const person = (address) => {
    const street = address.address || ''
    const normalized = (value) => ' ' + value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '
    const locality = address.mapSelection ? '' : [address.city, address.state, address.pincode]
        .filter((part) => part && !normalized(street).includes(normalized(part))).join(' ')
    return [address.senderName || address.recipientName, street, locality, address.contact].filter(Boolean)
        .map((part) => part.replace(/\s+/g, ' ').trim()).join('\n')
}
const paymentStatus = (order) => order.payment.status === 'collected' ? 'Cash collected' :
    order.status === 'returned' ? 'Not collected - returned to sender' : order.payment.status === 'void' ? 'Voided' : 'Payment pending'

export function documentTypes(order) {
    if (!order.trackingReference || !order.payment) return []
    const available = ['booking']
    if (order.pickup && order.delivery && !['cancelled', 'returned'].includes(order.status)) available.unshift('label')
    if (order.payment.status === 'collected' && order.payment.collectedAt) available.push('cash')
    if (order.fulfillment?.deliveryProof?.at) available.push('delivery')
    if (order.fulfillment?.returnProof?.at) available.push('return')
    return available
}

export async function shipmentDocument(principal, orderID, type, hub) {
    oneOf(type, Object.keys(titles), 'document type')
    const filter = { orderID }
    if (principal.role === 'user') filter.userid = principal.userid
    else if (principal.role === 'hub manager' && type === 'label' && hub) {
        if (!await User.exists({ _id: principal.userid, managedHubs: hub })) throw new HttpError(404, 'Document not found')
        filter.$or = [{ 'logistics.originHub': hub }, { 'logistics.destinationHub': hub }]
    } else if (principal.role !== 'admin') throw new HttpError(404, 'Document not found')
    const order = await Order.findOne(filter).lean()
    if (!order || !documentTypes(order).includes(type)) throw new HttpError(404, 'Document is unavailable for this shipment')
    if (hub) {
        const leg = order.logistics.legs[order.logistics.activeLeg]
        if (![leg.fromHub, leg.toHub].includes(hub)) throw new HttpError(404, 'Document not found at this hub')
    }
    return order
}

export async function sendShipmentDocument(res, order, type) {
    const qr = type === 'label' ? await QRCode.toBuffer(
        new URL('/tracking?id=' + encodeURIComponent(order.trackingReference), config.origin).href,
        { margin: 4, width: 360, errorCorrectionLevel: 'M' }
    ) : null
    const doc = new PDFDocument({ size: 'A4', margin: 42, info: { Title: 'LogisticPro ' + titles[type] } })
    const output = buffer(doc)
    doc.rect(42, 42, 6, 55).fill('#c57c10')
    doc.fillColor('#20314b').font('Helvetica-Bold').fontSize(14).text('LogisticPro', 59, 45)
    doc.fontSize(25).text(titles[type], 59, 65)
    doc.x = 42
    doc.y = 110
    doc.moveTo(42, 103).lineTo(553, 103).stroke('#cbd5e1')
    doc.font('Helvetica-Bold').fontSize(10).fillColor('#43546d').text('TRACKING REFERENCE')
    doc.fontSize(15).fillColor('#15243a').text(order.trackingReference).moveDown(.55)
    const row = (label, value) => {
        doc.fillColor('#43546d').font('Helvetica-Bold').fontSize(10).text(label)
        doc.fillColor('#15243a').font('Helvetica').fontSize(11).text(String(value)).moveDown(.45)
    }
    row('Order reference', order.orderID)
    if (type === 'label') {
        row('Sender', person(order.pickup))
        row('Recipient', person(order.delivery))
    }
    if (type === 'label' || type === 'booking') {
        const { parcel, price, logistics } = order
        row('Service', logistics?.type === 'hub' ? 'Hub-based shipment' : logistics?.type === 'direct' ? 'Direct local delivery' : 'Historical shipment')
        if (logistics?.originName) row('Routing', logistics.originName + ' to ' + logistics.destinationName)
        if (parcel) {
            row('Parcel', [parcel.parcelType[0].toUpperCase() + parcel.parcelType.slice(1), parcel.weight + ' kg actual', ...(price ? [price.chargeableKg.toFixed(3) + ' kg chargeable'] : [])].join(' | '))
            if (parcel.length) row('Dimensions', [parcel.length, parcel.breadth, parcel.height].join(' x ') + ' cm')
        }
        row('Cash payer', payer(order.payment))
        row('Payment status', paymentStatus(order))
        row(type === 'label' ? 'Amount due' : 'Confirmed shipping amount', money(type === 'label' && order.payment.status !== 'pending' ? 0 : order.payment.amountMinor))
    }
    if (type === 'booking') {
        row('Booking date', timestamp(order.payment.recordedAt))
        if (order.price) {
            for (const [key, label] of Object.entries({ baseMinor: 'Base shipping', distanceMinor: 'Additional distance',
                weightMinor: 'Additional weight', hubMinor: 'Hub handling', codMinor: 'Cash handling', minimumAdjustmentMinor: 'Minimum charge adjustment' })) {
                if (order.price[key] > 0) row(label, money(order.price[key]))
            }
        }
    }
    if (type === 'cash') {
        row('Receipt reference', 'CASH-' + order.trackingReference)
        row('Amount collected', money(order.payment.collectedAmountMinor ?? order.payment.amountMinor))
        row('Cash payer', payer(order.payment))
        row('Collection stage', order.payment.collectionPoint === 'pickup' ? 'Pickup' : 'Final delivery')
        row('Collected at', timestamp(order.payment.collectedAt))
        row('Payment status', 'Cash collected')
    }
    if (type === 'delivery' || type === 'return') {
        const proof = order.fulfillment[type === 'delivery' ? 'deliveryProof' : 'returnProof']
        row('Verified handover', timestamp(proof.at))
        row('Proof method', 'Single-use handover code')
        row('Outcome', type === 'delivery' ? 'Delivered to recipient' : 'Returned to sender')
    }
    if (qr) {
        if (doc.y > 650) doc.addPage()
        doc.image(qr, { width: 106, height: 106 })
        doc.fontSize(9).text('Scan for public tracking')
    }
    doc.moveDown(.6).fontSize(9).text('Portfolio demonstration. This document is not a statutory tax invoice.')
    doc.end()
    const pdf = await output
    const filename = `LogisticPro-${type}-${order.orderID}.pdf`
    res.type('application/pdf').attachment(filename).send(pdf)
}
