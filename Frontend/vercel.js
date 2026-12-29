// Vercel evaluates this file at build time. The browser always calls /api.
const backendOrigin = process.env.LOGISTICPRO_API_ORIGIN
const target = backendOrigin && URL.parse(backendOrigin)

if (!target || target.protocol !== 'https:' || target.origin !== backendOrigin) {
  throw new Error('Set LOGISTICPRO_API_ORIGIN to the deployed HTTPS API origin without a trailing slash.')
}

export const config = {
  framework: 'vite',
  installCommand: 'CYPRESS_INSTALL_BINARY=0 npm ci',
  buildCommand: 'npm run build',
  outputDirectory: 'dist',
  headers: [{
    source: '/api/:path*',
    headers: [
      { key: 'Cache-Control', value: 'no-store' },
      { key: 'x-vercel-enable-rewrite-caching', value: '0' },
    ],
  }],
  rewrites: [
    { source: '/api/:path*', destination: `${target.origin}/:path*` },
    { source: '/:path*', destination: '/index.html' },
  ],
}
