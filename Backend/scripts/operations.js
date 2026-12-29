import bcrypt from 'bcryptjs'
import { config } from '../config.js'
import { connectDB, closeDB } from '../dbConnection.js'
import User from '../models/userModel.js'
import { Area, Hub, Lane, Settings } from '../models/operationsModel.js'
import { passwordValue } from '../controllers/userController.js'
import { demoCities, normalizeState } from '../services/maps.js'
import { initOperations, operation, record, system } from '../services/operations.js'
import { emailAddress } from '../services/validation.js'
import { HttpError } from '../services/http.js'

async function passwordFromStdin() {
    let value = ''
    process.stdin.setEncoding('utf8')
    for await (const chunk of process.stdin) {
        value += chunk
        if (Buffer.byteLength(value) > 74) throw new HttpError(400, 'Password input exceeds the supported length')
    }
    return passwordValue(value.replace(/\r?\n$/, ''), 14)
}

function usage() {
    throw new HttpError(400, 'Use provision-admin EMAIL with the password on stdin, or seed-demo with the demo provider')
}

try {
    const [command, email, extra] = process.argv.slice(2)
    if (extra || !['provision-admin', 'seed-demo'].includes(command) || (command === 'seed-demo' && (email || config.mapsProvider !== 'demo'))) usage()
    if (command === 'provision-admin' && process.stdin.isTTY) usage()
    await connectDB()
    await initOperations()
    if (command === 'provision-admin') {
        const address = emailAddress(email)
        const password = await passwordFromStdin()
        const passwordHash = await bcrypt.hash(password, 12)
        await operation(system, async (session) => {
            if (await User.exists({ email: address }).collation({ locale: 'en', strength: 2 }).session(session)) {
                throw new HttpError(409, 'Email already belongs to an account')
            }
            const [user] = await User.create([{ email: address, name: 'Operations administrator',
                role: 'admin', roleAssignedByServer: true, password: passwordHash }], { session })
            await record(session, system, 'admin.provisioned', user._id)
        })
        console.log('Administrator provisioned')
    } else {
        await operation(system, async (session) => {
            const hubs = []
            for (const [city, stateLabel, pins, point] of demoCities) {
                const state = normalizeState(stateLabel)
                const hub = await Hub.findOneAndUpdate({ demo: true, city }, { $setOnInsert: {
                    name: `${city} Demo Hub`, state, pincode: pins[0], address: 'Synthetic demo depot', point, active: true
                } }, { session, upsert: true, returnDocument: 'after' })
                hubs.push(hub)
                await Area.updateOne({ demo: true, city }, { $setOnInsert: {
                    name: `${city} Demo Service Area`, state, pins, hub: hub._id, active: true, direct: true
                } }, { session, upsert: true })
            }
            for (const origin of hubs) {
                for (const destination of hubs) {
                    if (origin === destination) continue
                    await Lane.updateOne({ origin: origin._id, destination: destination._id },
                        { $setOnInsert: { active: true, demo: true } }, { session, upsert: true })
                }
            }
            await Settings.updateOne({ _id: 'network' }, { $inc: { networkVersion: 1 } }, { session })
            await record(session, system, 'network.demo_seeded', 'network')
        })
        console.log('Synthetic demonstration network ready')
    }
} catch (error) {
    console.error(error instanceof HttpError || error.code === 'LP_CONFIGURATION' ? error.message : 'Operations command failed')
    process.exitCode = 1
} finally {
    await closeDB()
}
