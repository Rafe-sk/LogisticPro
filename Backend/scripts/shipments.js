import { config } from '../config.js'
import { closeDB, connectDB } from '../dbConnection.js'
import User from '../models/userModel.js'
import { assignShipment } from '../services/booking.js'
import { HttpError } from '../services/http.js'
import { emailAddress, orderReference } from '../services/validation.js'

try {
    if (!config.testing) {
        throw new HttpError(400, 'This operator command requires NODE_ENV=test and a disposable loopback logisticpro_test_* database')
    }
    const [command, first, second, extra] = process.argv.slice(2)
    if (extra || (command === 'provision' ? !!second : command !== 'assign' || !second)) {
        throw new HttpError(400, 'Use provision AGENT_EMAIL or assign ORDER_ID AGENT_EMAIL')
    }
    const email = emailAddress(command === 'provision' ? first : second)
    await connectDB()
    const agent = await User.findOne({ email }).select('role +roleAssignedByServer +password')
    if (!agent?.password) throw new HttpError(404, 'Register the demo agent account first')
    if (command === 'provision') {
        await User.updateOne({ _id: agent._id }, { $set: { role: 'delivery agent', roleAssignedByServer: true } },
            { runValidators: true })
        console.log('Demo agent provisioned')
    } else {
        await assignShipment(orderReference(first), agent)
        console.log('Shipment assigned')
    }
} catch (error) {
    console.error(error instanceof HttpError ? error.message : 'Shipment operator command failed')
    process.exitCode = 1
} finally {
    await closeDB()
}
