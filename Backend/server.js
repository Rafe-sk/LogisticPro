import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { ApolloServer } from '@apollo/server'
import { expressMiddleware } from '@as-integrations/express5'
import { ApolloServerPluginDrainHttpServer } from '@apollo/server/plugin/drainHttpServer'
import { ApolloServerPluginLandingPageDisabled } from '@apollo/server/plugin/disabled'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { closeDB, connectDB, databaseReady } from './dbConnection.js'
import { config } from './config.js'
import { protectOrigin, requireAuth } from './middleware/auth.js'
import { protectIngress } from './middleware/ingress.js'
import { errorHandler, HttpError, jsonRequests } from './services/http.js'
import { rateLimit } from './services/rateLimit.js'
import { graphqlRequest, operationBudget } from './graphql/limits.js'
import typeDefs from './graphql/schema.js'
import resolvers from './graphql/resolver.js'
import userRouter from './routes/userRoute.js'
import orderRouter from './routes/orderRoute.js'
import addressRouter from './routes/addressRoute.js'
import parcelRouter from './routes/parcelRoute.js'
import agentRouter from './routes/agentRoute.js'
import notificationRouter from './routes/notificationRoute.js'
import paymentRouter from './routes/paymentRoute.js'

import { operationsRouter } from './routes/operationsRoute.js'
import { initOperations } from './services/operations.js'
import { startDispatch, stopDispatch } from './services/dispatch.js'

export async function start() {
    const app = express()
    const server = createServer({
        maxHeaderSize: 8192, headersTimeout: 8000, requestTimeout: 15000, keepAliveTimeout: 5000,
        connectionsCheckingInterval: 1000
    }, app)
    const apollo = new ApolloServer({
        typeDefs, resolvers, introspection: !config.production,
        stopOnTerminationSignals: false,
        csrfPrevention: true, allowBatchedHttpRequests: false, persistedQueries: false,
        includeStacktraceInErrorResponses: false,
        parseOptions: { maxTokens: 1000 },
        validationRules: [operationBudget],
        logger: {
            debug() {},
            info() {},
            warn() { console.warn('GraphQL service warning') },
            error() { console.error('GraphQL service error') }
        },
        plugins: [
            ApolloServerPluginDrainHttpServer({ httpServer: server, stopGracePeriodMillis: 5000 }),
            ApolloServerPluginLandingPageDisabled()
        ],
        formatError(error) {
            if (error.extensions?.code === 'INTERNAL_SERVER_ERROR') {
                console.error('GraphQL execution failed')
                return { message: 'Internal server error', extensions: { code: 'INTERNAL_SERVER_ERROR' } }
            }
            if (error.extensions?.code === 'GRAPHQL_PARSE_FAILED') {
                return { message: 'Invalid GraphQL document', extensions: { code: 'GRAPHQL_PARSE_FAILED' } }
            }
            if (error.extensions?.code === 'GRAPHQL_VALIDATION_FAILED') {
                return { message: 'GraphQL document failed validation', extensions: { code: 'GRAPHQL_VALIDATION_FAILED' } }
            }
            if (error.extensions?.code === 'BAD_USER_INPUT' && !error.path) {
                return { message: 'Invalid GraphQL input', extensions: { code: 'BAD_USER_INPUT' } }
            }
            return error
        }
    })

    app.disable('x-powered-by')
    app.disable('etag')
    app.set('query parser', 'simple')
    app.set('trust proxy', config.trustedProxy)
    app.use(helmet({
        referrerPolicy: { policy: 'no-referrer' },
        strictTransportSecurity: config.production ? undefined : false
    }))
    app.use((req, res, next) => {
        res.set('Cache-Control', 'no-store')
        next()
    })

    let stopping = false
    const ready = () => !stopping && databaseReady()
    app.get('/healthz', (req, res) => {
        const available = ready()
        res.status(available ? 200 : 503).json({
            ready: available,
            ...(config.testing ? { isolatedTest: true } : {})
        })
    })
    app.use(protectIngress(config.originSecret))
    app.use(protectOrigin)
    app.use(cors({
        origin: (origin, callback) => callback(null, origin === config.origin),
        credentials: true, methods: ['GET', 'HEAD', 'POST', 'OPTIONS'],
        allowedHeaders: ['Content-Type'], maxAge: 300
    }))
    app.use((req, res, next) => {
        if (!ready()) return next(new HttpError(503, 'Service temporarily unavailable'))
        next()
    })
    app.use(rateLimit('api-ip', 360, 1))
    app.use(jsonRequests)
    app.use(express.json({ limit: '32kb', inflate: false }))
    app.use('/user', userRouter)
    app.use('/order', orderRouter)
    app.use('/address', addressRouter)
    app.use('/parcel', parcelRouter)
    app.use('/payment', paymentRouter)
    app.use('/agent', agentRouter)
    app.use('/notifications', notificationRouter)
    app.use('/ops', operationsRouter)

    let started = false
    try {
        await connectDB()
        await initOperations()
        await apollo.start()
        started = true
        app.use('/graphql', graphqlRequest, requireAuth, rateLimit('graphql-user', 60, 1, (req) => req.principal.userid),
            expressMiddleware(apollo, { context: async ({ req }) => ({ principal: req.principal }) }))
        app.use((req, res) => res.status(404).json({ message: 'Resource not found' }))
        app.use(errorHandler)
        server.listen(config.port, config.host)
        await once(server, 'listening')
        startDispatch()
    } catch (error) {
        if (started && server.listening) await apollo.stop().catch(() => {})
        await closeDB().catch(() => {})
        throw error
    }

    async function stop() {
        if (stopping) return
        stopping = true
        const cutoff = setTimeout(() => {
            console.error('API shutdown deadline exceeded')
            process.exit(1)
        }, 10000)
        cutoff.unref()
        try {
            await apollo.stop()
        } catch {
            console.error('HTTP shutdown failed')
            process.exitCode = 1
        }
        try {
            await stopDispatch()
            await closeDB()
        } catch {
            console.error('Database shutdown failed')
            process.exitCode = 1
        }
        clearTimeout(cutoff)
    }

    process.once('SIGINT', stop)
    process.once('SIGTERM', stop)
    server.on('error', () => {
        console.error('HTTP server error')
        process.exitCode = 1
        void stop()
    })
    console.log('LogisticPro API ready')
}
