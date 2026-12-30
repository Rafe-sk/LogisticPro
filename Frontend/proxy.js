import { next, rewrite } from '@vercel/functions/middleware'

const apiOrigin = 'https://logisticpro-api.onrender.com'
const responseHeaders = {
  'Cache-Control': 'no-store',
  'x-vercel-enable-rewrite-caching': '0',
}

export default function proxy(request) {
  const { pathname, search } = new URL(request.url)
  if (pathname !== '/api' && !pathname.startsWith('/api/')) return next()

  const secret = process.env.LOGISTICPRO_ORIGIN_SECRET
  if (!secret || !/^[A-Za-z0-9_-]{32,256}$/.test(secret)) {
    return Response.json({ message: 'API temporarily unavailable' }, { status: 503, headers: responseHeaders })
  }

  const upstream = new URL(apiOrigin)
  upstream.pathname = pathname.slice('/api'.length) || '/'
  upstream.search = search

  const headers = new Headers(request.headers)
  headers.delete('host')
  for (const name of [...headers.keys()]) {
    if (name.startsWith('x-middleware-')) headers.delete(name)
  }
  headers.set('x-origin-secret', secret)

  // Vercel forwards the original method and body and serves the upstream response.
  return rewrite(upstream, { request: { headers }, headers: responseHeaders })
}
