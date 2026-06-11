/**
 * Production BFF entry (Vercel Edge / any Web-standard runtime).
 *
 * Catches every `/api/pvi/*` request and forwards it through the shared
 * {@link handlePviWebRequest} handler, which injects the secret key from the
 * server environment. Mirrors the dev-only Vite middleware so local and
 * deployed behaviour stay identical.
 *
 * On platforms other than Vercel, import `handlePviWebRequest` directly and
 * wire it to your router — the handler only depends on the Web Fetch API.
 */
import {
  DEFAULT_API_BASE,
  handlePviWebRequest,
} from '../../server/pvi-proxy'

export const config = { runtime: 'edge' }

export default function handler(request: Request): Promise<Response> {
  return handlePviWebRequest(request, {
    apiBase: process.env.PVI_API_BASE?.trim() || DEFAULT_API_BASE,
    apiKey: process.env.PVI_APP_API_KEY?.trim() || '',
  })
}
