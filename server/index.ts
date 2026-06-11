/**
 * PVI proxy BFF — production HTTP server.
 *
 * Tiny Hono app that hosts {@link handlePviWebRequest} on the same path
 * the browser hits in production (`/api/pvi/*`). nginx in the webview
 * container forwards `/api/*` here over the internal Docker network.
 *
 * The PVI App `x-api-key` is read from the container env (never the
 * client bundle). On platforms other than this self-hosted compose
 * stack, the same handler is reused by `api/pvi/[...path].ts` (Vercel
 * Edge) and by the dev-only Vite middleware.
 */
import { serve } from '@hono/node-server'
import { Hono } from 'hono'
import { DEFAULT_API_BASE, handlePviWebRequest } from './pvi-proxy'

const config = {
  apiBase: process.env.PVI_API_BASE?.trim() || DEFAULT_API_BASE,
  apiKey: process.env.PVI_APP_API_KEY?.trim() || '',
}

// --- TEMP DEBUG (gỡ sau khi xác định xong sự cố key) ---
// In ra TÌNH TRẠNG key, KHÔNG in giá trị. Dùng để soi xem container có
// nhận được PVI_APP_API_KEY từ .pvi.env hay không.
console.log('[pvi-proxy][debug] startup', {
  apiBase: config.apiBase,
  apiKeyPresent: Boolean(config.apiKey),
  apiKeyLength: config.apiKey.length, // hex key kỳ vọng dài 64
  envHasKey: 'PVI_APP_API_KEY' in process.env,
  rawEnvLength: (process.env.PVI_APP_API_KEY ?? '').length, // lệch 64 → có khoảng trắng/nháy thừa
})
// --- END TEMP DEBUG ---

if (!config.apiKey) {
  console.warn(
    '[pvi-proxy] PVI_APP_API_KEY is empty — all /api/pvi/* requests will 500.',
  )
}

const app = new Hono()

app.all('/api/pvi/*', (c) => handlePviWebRequest(c.req.raw, config))
app.get('/healthz', (c) => c.text('ok'))

const port = Number(process.env.PORT ?? 3000)
serve({ fetch: app.fetch, port, hostname: '0.0.0.0' })
console.log(`[pvi-proxy] listening on :${port}`)
