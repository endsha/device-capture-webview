import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Plugin } from 'vite'
import {
  DEFAULT_API_BASE,
  PROXY_MOUNT,
  proxyToPvi,
  type PviProxyConfig,
} from './server/pvi-proxy'

/** Cap the buffered request body so the dev proxy can't be memory-bombed. */
const MAX_BODY_BYTES = 40 * 1024 * 1024 // 10 images * 3MiB + multipart overhead

function readBody(req: IncomingMessage): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        reject(new Error('payload-too-large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))))
    req.on('error', reject)
  })
}

/**
 * Dev-only middleware that mirrors the production BFF: it injects the PVI App
 * key (read from server env, never `VITE_`-prefixed) and forwards `/api/pvi/*`
 * to the upstream API so `npm run dev` exercises the real flow.
 */
export function pviProxyPlugin(config: PviProxyConfig): Plugin {
  return {
    name: 'pvi-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(
        PROXY_MOUNT,
        async (req: IncomingMessage, res: ServerResponse) => {
          // Connect strips the mount prefix, so `req.url` is the sub-path.
          const subPath = (req.url ?? '').split('?')[0] || '/'

          let body: Uint8Array | null = null
          if ((req.method ?? 'GET').toUpperCase() === 'POST') {
            try {
              body = await readBody(req)
            } catch {
              res.statusCode = 413
              res.setHeader('content-type', 'application/json')
              res.end(
                JSON.stringify({ error: 'Ảnh vượt quá dung lượng cho phép.' }),
              )
              return
            }
          }

          const out = await proxyToPvi(config, {
            method: req.method ?? 'GET',
            subPath,
            contentType: req.headers['content-type'] ?? null,
            body,
          })

          res.statusCode = out.status
          res.setHeader('content-type', out.contentType)
          res.end(out.body)
        },
      )
    },
  }
}

/** Resolve proxy config from the Vite-loaded env (server-side only). */
export function resolvePviConfig(env: Record<string, string>): PviProxyConfig {
  return {
    apiBase: env.PVI_API_BASE?.trim() || DEFAULT_API_BASE,
    apiKey: env.PVI_APP_API_KEY?.trim() || '',
  }
}
