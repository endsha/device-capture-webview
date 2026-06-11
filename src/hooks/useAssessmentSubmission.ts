import { useCallback, useState } from 'react'
import {
  AssessmentApiError,
  submitAssessment,
  type AssessmentResult,
} from '../lib/assessment-api'

export type SubmissionState =
  | { phase: 'idle' }
  | { phase: 'submitting' }
  | { phase: 'done'; result: AssessmentResult }
  | { phase: 'error'; message: string }

interface UseAssessmentSubmissionResult {
  state: SubmissionState
  submit: (token: string, images: readonly Blob[]) => Promise<void>
  reset: () => void
}

/** Manages the multipart upload of captured images and its result/error state. */
export function useAssessmentSubmission(): UseAssessmentSubmissionResult {
  const [state, setState] = useState<SubmissionState>({ phase: 'idle' })

  const submit = useCallback(
    async (token: string, images: readonly Blob[]) => {
      setState({ phase: 'submitting' })
      try {
        const result = await submitAssessment(token, images)
        setState({ phase: 'done', result })
      } catch (error: unknown) {
        const message =
          error instanceof AssessmentApiError
            ? error.message
            : 'Gửi ảnh thẩm định thất bại. Vui lòng thử lại.'
        setState({ phase: 'error', message })
      }
    },
    [],
  )

  const reset = useCallback(() => setState({ phase: 'idle' }), [])

  return { state, submit, reset }
}
