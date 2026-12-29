import { GraphQLError, Kind } from 'graphql'
import { HttpError } from '../services/http.js'
import { fields } from '../services/validation.js'

const limits = { depth: 6, aliases: 8, complexity: 120, roots: 8 }
const rootWeights = new Map([
    ['getUserByEmail', 3], ['getOrder', 3], ['getOrdersByUser', 30],
    ['getParcel', 6], ['getPayment', 6]
])

export function graphqlRequest(req, res, next) {
    if (req.method !== 'POST') {
        res.set('Allow', 'POST, OPTIONS')
        return next(new HttpError(405, 'Use POST for GraphQL'))
    }
    if (Object.keys(req.query).length) return next(new HttpError(400, 'Use a JSON GraphQL body'))
    const { query, operationName, variables } = fields(req.body, ['query', 'operationName', 'variables'])
    if (typeof query !== 'string' || !query.trim() || query.length > 8000 ||
        (operationName != null && (typeof operationName !== 'string' || operationName.length > 120)) ||
        (variables != null && (typeof variables !== 'object' || Array.isArray(variables)))) {
        throw new HttpError(400, 'Invalid GraphQL request')
    }
    next()
}

export function operationBudget(context) {
    return {
        Document(document) {
            const operations = document.definitions.filter(({ kind }) => kind === Kind.OPERATION_DEFINITION)
            if (operations.length !== 1) {
                context.reportError(new GraphQLError('Submit one GraphQL operation per request'))
                return false
            }
            const fragments = new Map(document.definitions.filter(({ kind }) => kind === Kind.FRAGMENT_DEFINITION)
                .map((fragment) => [fragment.name.value, fragment.selectionSet]))
            const active = new Set()
            let aliases = 0
            let roots = 0
            let complexity = 0

            function cost(selectionSet, depth, multiplier = 1) {
                for (const selection of selectionSet.selections) {
                    // Count each expansion, including fragment selections that never execute due to directives.
                    if (++complexity > limits.complexity) return false
                    if (selection.kind === Kind.FRAGMENT_SPREAD) {
                        const name = selection.name.value
                        if (active.has(name)) return false
                        if (!fragments.has(name)) continue
                        active.add(name)
                        if (!cost(fragments.get(name), depth, multiplier)) return false
                        active.delete(name)
                    } else if (selection.kind === Kind.INLINE_FRAGMENT) {
                        if (!cost(selection.selectionSet, depth, multiplier)) return false
                    } else {
                        const name = selection.name.value
                        if (depth > limits.depth || (selection.alias && ++aliases > limits.aliases)) return false
                        if (depth === 1 && ++roots > limits.roots) return false
                        complexity += depth === 1 ? (rootWeights.get(name) || 1) : multiplier
                        if (complexity > limits.complexity) return false
                        const listWeight = depth === 1 && name === 'getOrdersByUser' ? 5 : multiplier
                        if (selection.selectionSet && !cost(selection.selectionSet, depth + 1, listWeight)) return false
                    }
                }
                return true
            }

            if (!cost(operations[0].selectionSet, 1)) {
                context.reportError(new GraphQLError('GraphQL operation exceeds its depth, field, alias, or complexity budget'))
            }
            return false
        }
    }
}
