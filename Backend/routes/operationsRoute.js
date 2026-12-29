import { editPricing, readPricing } from '../services/pricing.js'
import { sendShipmentDocument, shipmentDocument } from '../services/documents.js'
import express from 'express'
import { requireAuth } from '../middleware/auth.js'
import { Audit, Settings } from '../models/operationsModel.js'
import { assignLeg, handover, previewHubHandover, hubRiderOptions, requestReturnTransfer, reviewDelivery, wakeDispatch } from '../services/dispatch.js'
import {
    assignedHubs, createStaff, editAccount, editNetwork, editSettings, listAccounts,
    listHubShipments, listNetwork, listShipments, metrics, opsShipmentView, paged, reinviteStaff, search
} from '../services/administration.js'
import { maps } from '../services/maps.js'
import { requireHybrid, role, settingsView } from '../services/operations.js'
import { rateLimit } from '../services/rateLimit.js'
import { fields, objectId, oneOf, orderReference, text } from '../services/validation.js'

const page = ['q', 'limit', 'offset']
const query = (req, extra = []) => fields(req.query, [...page, ...extra])
export const operationsRouter = express.Router()
operationsRouter.use(requireAuth)
operationsRouter.get('/maps/autocomplete', rateLimit('map-autocomplete', 18, 1, (req) => req.principal.userid), async (req, res) => {
    role(req.principal, 'user')
    const { q } = fields(req.query, ['q'])
    const term = text(q, 'address search', { max: 150 })
    res.json(maps && term.length >= 4 ? await maps.autocomplete(term) : [])
})

const admin = express.Router()
admin.use((req, res, next) => { role(req.principal, 'admin'); requireHybrid(); next() })
admin.get('/dashboard', async (req, res) => res.json(await metrics()))
admin.get('/shipments', async (req, res) => res.json(await listShipments(query(req, ['type', 'status', 'assignmentState', 'hub', 'custody', 'work']))))
admin.get('/cash', async (req, res) => res.json(await listShipments(query(req, ['type', 'payer', 'collectionPoint']), true)))
admin.post('/assign', async (req, res) => {
    const { orderID, agentId } = fields(req.body, ['orderID', 'agentId'])
    const result = await assignLeg(req.principal, orderReference(orderID), agentId === null ? null : objectId(agentId))
    if (!agentId) wakeDispatch()
    res.json(opsShipmentView(result))
})
admin.get('/pricing', async (req, res) => res.json(await readPricing()))
admin.post('/pricing', async (req, res) => res.json(await editPricing(req.principal, req.body)))
admin.post('/review-delivery', async (req, res) => {
    const { orderID, action } = fields(req.body, ['orderID', 'action'])
    const order = await reviewDelivery(req.principal, orderReference(orderID), oneOf(action, ['reattempt', 'return'], 'review action'))
    res.json(opsShipmentView(order))
})
admin.post('/return-transfer', async (req, res) => {
    const { orderID, agentId } = fields(req.body, ['orderID', 'agentId'])
    const order = await requestReturnTransfer(req.principal, orderReference(orderID), agentId === null ? null : objectId(agentId))
    res.json(opsShipmentView(order))
})
admin.get('/accounts', async (req, res) => res.json(await listAccounts(query(req, ['role', 'access']))))
admin.post('/accounts', async (req, res) => res.status(201).json(await createStaff(req.principal, req.body)))
admin.post('/accounts/:id', async (req, res) => res.json(await editAccount(req.principal, objectId(req.params.id), req.body)))
admin.post('/accounts/:id/invite', async (req, res) => {
    fields(req.body, [])
    res.json(await reinviteStaff(req.principal, objectId(req.params.id)))
})
for (const resource of ['hubs', 'areas', 'lanes']) {
    admin.get('/' + resource, async (req, res) => res.json(await listNetwork(resource, query(req, ['active']))))
    admin.post('/' + resource, async (req, res) => res.status(201).json(await editNetwork(req.principal, resource, null, req.body)))
    admin.post('/' + resource + '/:id', async (req, res) => res.json(await editNetwork(req.principal, resource, objectId(req.params.id), req.body)))
}
admin.get('/settings', async (req, res) => res.json(settingsView(await Settings.findById('network').lean())))
admin.post('/settings', async (req, res) => res.json(await editSettings(req.principal, req.body)))
admin.get('/audit', async (req, res) => res.json(await paged(Audit, search(query(req), ['action', 'target', 'actor']), req.query)))

const hubs = express.Router()
hubs.use((req, res, next) => { role(req.principal, 'hub manager'); requireHybrid(); next() })
hubs.get('/', async (req, res) => res.json(await assignedHubs(req.principal)))
hubs.get('/:hub/shipments', async (req, res) =>
    res.json(await listHubShipments(req.principal, objectId(req.params.hub), query(req, ['tab']))))
hubs.get('/:hub/handover', async (req, res) => {
    const { reference } = fields(req.query, ['reference'])
    res.json(await previewHubHandover(req.principal, objectId(req.params.hub), orderReference(reference)))
})
hubs.post('/:hub/handover', async (req, res) => {
    const { reference, action, key } = fields(req.body, ['reference', 'action', 'key'])
    const order = await handover(req.principal, objectId(req.params.hub), orderReference(reference),
        oneOf(action, ['receive', 'dispatch'], 'handover action'), key === undefined ? undefined : text(key, 'handover key'))
    res.json({ reference: order.trackingReference, status: order.status })
})

hubs.get('/:hub/shipments/:orderID/riders', async (req, res) => {
    const { leg } = fields(req.query, ['leg'])
    res.json(await hubRiderOptions(req.principal, orderReference(req.params.orderID),
        objectId(req.params.hub), text(leg, 'transport leg')))
})
hubs.post('/:hub/shipments/:orderID/assign', async (req, res) => {
    const { agentId, leg } = fields(req.body, ['agentId', 'leg'])
    const order = await assignLeg(req.principal, orderReference(req.params.orderID), agentId === null ? null : objectId(agentId),
        objectId(req.params.hub), text(leg, 'transport leg'))
    if (agentId === null) wakeDispatch()
    res.json({ reference: order.trackingReference, assignmentState: order.logistics.assignmentState })
})
hubs.get('/:hub/labels/:orderID', async (req, res) => {
    const order = await shipmentDocument(req.principal, orderReference(req.params.orderID), 'label', objectId(req.params.hub))
    await sendShipmentDocument(res, order, 'label')
})
operationsRouter.use('/admin', admin)
operationsRouter.use('/hub', hubs)
