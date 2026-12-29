export class HttpError extends Error {
    constructor(status, message) {
        super(message)
        this.status = status
    }
}

const requestErrors = {
    'entity.parse.failed': [400, 'Invalid JSON body'],
    'request.aborted': [400, 'Incomplete request body'],
    'request.size.invalid': [400, 'Invalid request size'],
    'entity.too.large': [413, 'Request too large'],
    'encoding.unsupported': [415, 'Unsupported request encoding'],
    'charset.unsupported': [415, 'Unsupported request charset']
}

export function errorHandler(error, req, res, next) {
    if (res.headersSent) {
        res.destroy()
        return
    }
    if (error instanceof HttpError) return res.status(error.status).json({ message: error.message })
    if (Object.hasOwn(requestErrors, error.type)) {
        const [status, message] = requestErrors[error.type]
        return res.status(status).json({ message })
    }
    if (error.code === 11000) return res.status(409).json({ message: 'Record already exists' })
    if (['ValidationError', 'CastError', 'StrictModeError'].includes(error.name)) {
        return res.status(400).json({ message: 'Invalid request data' })
    }
    if ([50, 89, 91].includes(error.code) ||
        ['MongoServerSelectionError', 'MongoNetworkError', 'MongoNetworkTimeoutError',
            'MongoNotConnectedError', 'MongoWaitQueueTimeoutError', 'MongoOperationTimeoutError'].includes(error.name)) {
        return res.status(503).json({ message: 'Service temporarily unavailable' })
    }
    console.error('API request failed')
    return res.status(500).json({ message: 'Internal server error' })
}

export function jsonRequests(req, res, next) {
    const hasBody = req.get('Transfer-Encoding') || Number(req.get('Content-Length')) > 0
    if (hasBody && !req.is('application/json')) {
        return next(new HttpError(415, 'Use application/json'))
    }
    next()
}
