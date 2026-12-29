import mongoose from 'mongoose'
import { config } from '../config.js'
import { Audit, Settings, defaults } from '../models/operationsModel.js'
import User from '../models/userModel.js'
import { HttpError } from './http.js'

export const hybridEnabled = config.mapsProvider !== 'disabled'
export const system = { userid: 'system', role: 'system' }
export const activeOrder = { $nin: ['draft', 'created', 'delivered', 'returned', 'cancelled'] }

export function role(principal, ...allowed) {
    if (!allowed.includes(principal.role)) throw new HttpError(403, 'Access denied')
}

export function requireHybrid() {
    if (!hybridEnabled) throw new HttpError(503, 'Hybrid operations are unavailable')
}

export async function initOperations() {
    if (!hybridEnabled) return
    const hello = await mongoose.connection.db.command({ hello: 1 })
    if (!hello.setName && hello.msg !== 'isdbgrid') {
        throw Object.assign(new Error('Hybrid operations require a MongoDB replica set or sharded cluster'), { code: 'LP_CONFIGURATION' })
    }
    try {
        await Settings.updateOne({ _id: 'network' }, { $setOnInsert: { ...defaults } }, { upsert: true })
    } catch (error) {
        if (error.code !== 11000) throw error
    }
    await operation(system, async () => {})
}

// Take the same write lock before reading mutable operational state. MongoDB
// retries write conflicts against a fresh snapshot across API and worker processes.
export async function operation(principal, work) {
    requireHybrid()
    return mongoose.connection.transaction(async (session) => {
        const settings = await Settings.findOneAndUpdate({ _id: 'network' }, { $inc: { sequence: 1 } },
            { session, returnDocument: 'after' }).lean()
        if (!settings) throw new HttpError(503, 'Operational settings unavailable')
        let actor
        if (principal.role !== 'system') {
            actor = await User.findById(principal.userid).select('+roleAssignedByServer +sessionVersion').session(session)
            if (!actor || actor.access !== 'active' || (principal.role !== 'user' &&
                (!actor.roleAssignedByServer || actor.role !== principal.role)) ||
                (principal.version !== undefined && actor.sessionVersion !== principal.version)) {
                throw new HttpError(403, 'Account access changed')
            }
        }
        return work(session, settings, actor)
    }, { readPreference: 'primary', writeConcern: { w: 'majority' }, maxCommitTimeMS: 3000 })
}

export function record(session, principal, action, target, metadata) {
    return Audit.create([{ actor: principal.userid, role: principal.role, action, target: String(target), metadata }], { session })
}

export function settingsView(settings) {
    return Object.fromEntries(Object.keys(defaults).map((key) => [key, settings[key]]))
}
