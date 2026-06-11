import { useEffect, useState } from 'react'
import { getSessionTokenFromUrl } from '../lib/session'
import {
  AssessmentApiError,
  verifySession,
  type VerifiedSession,
} from '../lib/assessment-api'

export type SessionState =
  | { phase: 'verifying' }
  | { phase: 'verified'; token: string; session: VerifiedSession }
  | { phase: 'invalid'; reason: string }

interface UseSessionVerificationResult {
  state: SessionState
  /** Re-run verification (e.g. after a transient network error). */
  retry: () => void
}

/**
 * Reads the session token from the URL and verifies it against the BFF on
 * mount. Drives the guard screen before the capture flow is allowed.
 */
export function useSessionVerification(): UseSessionVerificationResult {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<SessionState>({ phase: 'verifying' })

  useEffect(() => {
    const token = getSessionTokenFromUrl()
    if (!token) {
      setState({
        phase: 'invalid',
        reason: 'Thiếu mã phiên thẩm định trong đường dẫn.',
      })
      return
    }

    const controller = new AbortController()
    setState({ phase: 'verifying' })

    verifySession(token, controller.signal)
      .then((session) => {
        if (controller.signal.aborted) return
        if (session.status !== 'VERIFIED') {
          setState({ phase: 'invalid', reason: 'Phiên chưa được xác thực.' })
          return
        }
        setState({ phase: 'verified', token, session })
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        const reason =
          error instanceof AssessmentApiError
            ? error.message
            : 'Không xác thực được phiên thẩm định.'
        setState({ phase: 'invalid', reason })
      })

    return () => controller.abort()
  }, [attempt])

  return { state, retry: () => setAttempt((value) => value + 1) }
}
