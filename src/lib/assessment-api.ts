/**
 * Client for the PVI assessment flow. All calls go to our same-origin BFF
 * (`/api/pvi/...`), never the upstream API directly — the secret `x-api-key`
 * lives only on the server. See `server/pvi-proxy.ts`.
 */

/** Base path of the BFF proxy. Override with VITE_BFF_BASE if hosted elsewhere. */
const BFF_BASE = import.meta.env.VITE_BFF_BASE?.trim() || '/api/pvi'

export const MIN_IMAGES = 2
export const MAX_IMAGES = 10
export const MAX_IMAGE_BYTES = 3 * 1024 * 1024 // 3 MiB per image

export type SessionStatus = 'VERIFIED' | (string & {})

export interface VerifiedSession {
  partnerTransactionId: string
  status: SessionStatus
  expiresAt: string
}

export interface AssessmentResult {
  passed: boolean
  statusCode: string
  message: string
  raw: unknown
}

/** Error carrying a user-facing message plus the HTTP status for diagnostics. */
export class AssessmentApiError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.name = 'AssessmentApiError'
    this.status = status
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

async function parseJson(response: Response): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  }
}

/** Pulls a server-provided error message, falling back to a friendly default. */
function errorMessage(payload: unknown, fallback: string): string {
  if (isRecord(payload)) {
    const value = payload.error ?? payload.message
    if (typeof value === 'string' && value) return value
  }
  return fallback
}

/**
 * Step 2 — verify the session token. Resolves with the verified session, or
 * throws {@link AssessmentApiError} when the token is invalid/expired.
 */
export async function verifySession(
  sessionToken: string,
  signal?: AbortSignal,
): Promise<VerifiedSession> {
  const response = await fetch(`${BFF_BASE}/sessions/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ sessionToken }),
    signal,
  })

  const payload = await parseJson(response)
  if (!response.ok) {
    throw new AssessmentApiError(
      errorMessage(payload, 'Phiên thẩm định không hợp lệ hoặc đã hết hạn.'),
      response.status,
    )
  }

  if (!isRecord(payload) || typeof payload.status !== 'string') {
    throw new AssessmentApiError('Phản hồi xác thực không hợp lệ.', response.status)
  }

  return {
    partnerTransactionId: String(payload.partnerTransactionId ?? ''),
    status: payload.status,
    expiresAt: String(payload.expiresAt ?? ''),
  }
}

/** Validates the captured set before upload; throws a friendly error if off-spec. */
export function assertValidImageSet(images: readonly Blob[]): void {
  if (images.length < MIN_IMAGES || images.length > MAX_IMAGES) {
    throw new AssessmentApiError(
      `Cần ${MIN_IMAGES}–${MAX_IMAGES} ảnh để gửi thẩm định.`,
      0,
    )
  }
  const oversized = images.find((image) => image.size > MAX_IMAGE_BYTES)
  if (oversized) {
    throw new AssessmentApiError('Mỗi ảnh phải nhỏ hơn 3 MiB.', 0)
  }
}

/**
 * Step 3 — submit captured images (multipart, field name `images`). The browser
 * sets the multipart boundary automatically; the BFF forwards it verbatim.
 */
export async function submitAssessment(
  sessionToken: string,
  images: readonly Blob[],
  signal?: AbortSignal,
): Promise<AssessmentResult> {
  assertValidImageSet(images)

  const form = new FormData()
  images.forEach((image, index) => {
    form.append('images', image, `image-${index + 1}.jpg`)
  })

  const response = await fetch(
    `${BFF_BASE}/sessions/${encodeURIComponent(sessionToken)}/assessment`,
    { method: 'POST', body: form, signal },
  )

  const payload = await parseJson(response)
  if (!response.ok) {
    throw new AssessmentApiError(
      errorMessage(payload, 'Gửi ảnh thẩm định thất bại. Vui lòng thử lại.'),
      response.status,
    )
  }

  if (!isRecord(payload)) {
    throw new AssessmentApiError('Phản hồi thẩm định không hợp lệ.', response.status)
  }

  return {
    passed: Boolean(payload.passed),
    statusCode: String(payload.statusCode ?? ''),
    message: String(payload.message ?? ''),
    raw: payload.raw ?? payload,
  }
}
