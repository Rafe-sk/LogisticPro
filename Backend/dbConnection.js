import mongoose from 'mongoose'
import { config } from './config.js'

let healthy = false
let active = false
let timer

async function probe() {
    try {
        if (mongoose.connection.readyState !== 1) return
        await mongoose.connection.db.command({ ping: 1 }, { timeoutMS: 1500 })
        healthy = active && mongoose.connection.readyState === 1
    } catch {
        healthy = false
    } finally {
        if (active) {
            timer = setTimeout(probe, 2000)
            timer.unref()
        }
    }
}

export async function connectDB() {
    mongoose.set('bufferCommands', false)
    mongoose.connection.on('disconnected', () => { healthy = false })
    mongoose.connection.on('error', () => console.error('Database connection error'))
    await mongoose.connect(config.mongoUri, {
        ...(config.testing ? { directConnection: true } : {}),
        serverSelectionTimeoutMS: 5000,
        connectTimeoutMS: 5000,
        socketTimeoutMS: 8000,
        waitQueueTimeoutMS: 3000,
        maxPoolSize: 20
    })
    await Promise.all(Object.values(mongoose.models).map((model) => model.init()))
    active = true
    await probe()
    if (!databaseReady()) throw new Error('Database readiness check failed')
}

export function databaseReady() {
    return healthy && mongoose.connection.readyState === 1
}

export async function closeDB() {
    active = false
    healthy = false
    clearTimeout(timer)
    await mongoose.disconnect()
}
