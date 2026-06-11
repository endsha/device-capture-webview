/**
 * PVI assessment BFF proxy — server-side only.
 *
 * The webview must never hold the PVI App key (`x-pvi-app-key`). The browser
 * calls our own origin (`/api/pvi/...`); this handler injects the secret key and
 * forwards the request to the real PVI admin API. An allowlist keeps the proxy
 * from being used as an open relay for the credential.
 */

export const DEFAULT_API_BASE = 'https://api-admin.pviplus.com.vn'

/** Upstream path segment that prefixes every PVI App endpoint. */
const UPSTREAM_PREFIX = '/api/v1/pvi-app'

/** Public mount point the browser talks to. */
export const PROXY_MOUNT = '/api/pvi'

export interface PviProxyConfig {
  /** Base origin of the PVI admin API, e.g. https://api-admin.pviplus.com.vn */
  apiBase: string
  /** Secret PVI App key, sent upstream as `x-pvi-app-key`. Never exposed to the client. */
  apiKey: string
}

export interface ProxyInput {
  method: string
  /** Path after the proxy mount, e.g. `/sessions/verify`. */
  subPath: string
  contentType: string | null
  body: Uint8Array | null
}

export interface ProxyOutput {
  status: number
  contentType: string
  body: Uint8Array | string
}

function jsonOutput(status: number, payload: unknown): ProxyOutput {
  return {
    status,
    contentType: 'application/json',
    body: JSON.stringify(payload),
  }
}

/**
 * Only the two endpoints the webview needs (verify + submit) are forwarded.
 * Everything else is rejected so a leaked proxy URL can't drive the key
 * against arbitrary PVI App routes.
 */
function isAllowed(method: string, subPath: string): boolean {
  if (method.toUpperCase() !== 'POST') return false
  if (subPath === '/sessions/verify') return true
  return /^\/sessions\/[^/]+\/assessment$/.test(subPath)
}

/** Forward a single request to the PVI App API with the secret key attached. */
export async function proxyToPvi(
  config: PviProxyConfig,
  input: ProxyInput,
): Promise<ProxyOutput> {
  // --- TEMP DEBUG (gỡ sau khi xác định xong sự cố key) ---
  // Mỗi request đi qua proxy sẽ in 1 dòng. KHÔNG in giá trị key.
  console.log('[pvi-proxy][debug] request', {
    method: input.method,
    subPath: input.subPath,
    allowed: isAllowed(input.method, input.subPath),
    apiKeyPresent: Boolean(config.apiKey),
    apiKeyLength: config.apiKey?.length ?? 0,
  })
  // --- END TEMP DEBUG ---

  // Reject unknown routes before touching the credential — a leaked proxy URL
  // must not reach any PVI App endpoint beyond the two we forward.
  if (!isAllowed(input.method, input.subPath)) {
    return jsonOutput(404, { error: 'Endpoint không được hỗ trợ.' })
  }

  if (!config.apiKey) {
    // --- TEMP DEBUG ---
    console.warn(
      '[pvi-proxy][debug] BLOCKED → trả 500: config.apiKey rỗng. ' +
        'Container KHÔNG nhận được PVI_APP_API_KEY (kiểm tra .pvi.env + env_file).',
    )
    // --- END TEMP DEBUG ---
    return jsonOutput(500, {
      error: 'PVI_APP_API_KEY chưa được cấu hình trên server.',
    })
  }

  const url = `${config.apiBase}${UPSTREAM_PREFIX}${input.subPath}`
  // Upstream's /api/v1/pvi-app/* guard authenticates with the PVI App key under
  // the `x-pvi-app-key` header (NOT `x-api-key`, which is the partner key for a
  // different endpoint). Sending the wrong header name makes the upstream reply
  // 401 "Missing PVI app key". Verified against the DeviceHealthCheck client.
  const headers: Record<string, string> = { 'x-pvi-app-key': config.apiKey }
  // Forward the browser's content-type verbatim — critical for multipart so
  // the upstream parser receives the original boundary.
  if (input.contentType) headers['content-type'] = input.contentType

  let upstream: Response
  try {
    upstream = await fetch(url, {
      method: input.method,
      headers,
      body: input.body ?? undefined,
    })
  } catch {
    return jsonOutput(502, {
      error: 'Không kết nối được dịch vụ thẩm định PVI.',
    })
  }

  const body = new Uint8Array(await upstream.arrayBuffer())
  return {
    status: upstream.status,
    contentType: upstream.headers.get('content-type') ?? 'application/json',
    body,
  }
}

/**
 * Web-standard adapter (Vercel Edge, Cloudflare Workers, Deno, etc.).
 * Reuses {@link proxyToPvi}; see `api/pvi/[...path].ts` for a deploy entry.
 */
export async function handlePviWebRequest(
  request: Request,
  config: PviProxyConfig,
): Promise<Response> {
  const url = new URL(request.url)
  const subPath = url.pathname.startsWith(PROXY_MOUNT)
    ? url.pathname.slice(PROXY_MOUNT.length)
    : url.pathname
  const body =
    request.method.toUpperCase() === 'POST'
      ? new Uint8Array(await request.arrayBuffer())
      : null

  const out = await proxyToPvi(config, {
    method: request.method,
    subPath,
    contentType: request.headers.get('content-type'),
    body,
  })

  return new Response(out.body, {
    status: out.status,
    headers: { 'content-type': out.contentType },
  })
}
