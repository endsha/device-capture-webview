import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { CameraCapture } from '../camera/CameraCapture'
import { useSessionVerification } from '../../hooks/useSessionVerification'
import { useAssessmentSubmission } from '../../hooks/useAssessmentSubmission'
import { MAX_IMAGES, MIN_IMAGES } from '../../lib/assessment-api'
import { notifyHostResult } from '../../lib/host-bridge'
import './assessment.css'

interface Shot {
  id: number
  url: string
  blob: Blob
}

type ScreenTone = 'neutral' | 'pass' | 'fail'

interface StatusScreenProps {
  tone: ScreenTone
  title: string
  message?: string
  loading?: boolean
  children?: ReactNode
}

function StatusScreen({ tone, title, message, loading, children }: StatusScreenProps) {
  return (
    <main className={`assess assess--${tone}`}>
      <div className="assess__card" role={tone === 'fail' ? 'alert' : 'status'}>
        {loading && <span className="assess__spinner" aria-hidden="true" />}
        <h1 className="assess__title">{title}</h1>
        {message && <p className="assess__message">{message}</p>}
        {children}
      </div>
    </main>
  )
}

/**
 * Orchestrates the assessment webview: verify the session from the URL, let the
 * user capture 2–10 rear-camera shots, submit them, then show the verdict.
 */
export function DeviceAssessment() {
  const { state: session } = useSessionVerification()
  const { state: submission, submit, reset } = useAssessmentSubmission()
  const [shots, setShots] = useState<Shot[]>([])
  const idRef = useRef(0)

  // Revoke any outstanding object URLs when the view unmounts.
  const shotsRef = useRef<Shot[]>([])
  shotsRef.current = shots
  useEffect(
    () => () => shotsRef.current.forEach((shot) => URL.revokeObjectURL(shot.url)),
    [],
  )

  const addShot = useCallback((blob: Blob) => {
    idRef.current += 1
    const shot: Shot = { id: idRef.current, url: URL.createObjectURL(blob), blob }
    setShots((prev) => {
      if (prev.length >= MAX_IMAGES) {
        URL.revokeObjectURL(shot.url)
        return prev
      }
      return [...prev, shot]
    })
  }, [])

  const removeShot = useCallback((id: number) => {
    setShots((prev) => {
      const target = prev.find((shot) => shot.id === id)
      if (target) URL.revokeObjectURL(target.url)
      return prev.filter((shot) => shot.id !== id)
    })
  }, [])

  const handleSubmit = useCallback(() => {
    if (session.phase !== 'verified') return
    void submit(
      session.token,
      shots.map((shot) => shot.blob),
    )
  }, [session, shots, submit])

  const restart = useCallback(() => {
    shotsRef.current.forEach((shot) => URL.revokeObjectURL(shot.url))
    setShots([])
    reset()
  }, [reset])

  // Notify the embedding mobile host when a verdict is available. UX hint only —
  // the host must confirm server-side before trusting it. No-op in a browser.
  useEffect(() => {
    if (submission.phase !== 'done') return
    notifyHostResult({
      passed: submission.result.passed,
      statusCode: submission.result.statusCode,
      message: submission.result.message,
      partnerTransactionId:
        session.phase === 'verified' ? session.session.partnerTransactionId : '',
    })
  }, [submission, session])

  if (session.phase === 'verifying') {
    return <StatusScreen tone="neutral" title="Đang xác thực phiên…" loading />
  }

  if (session.phase === 'invalid') {
    return (
      <StatusScreen
        tone="fail"
        title="Không mở được phiên thẩm định"
        message={session.reason}
      >
      </StatusScreen>
    )
  }

  if (submission.phase === 'done') {
    const { result } = submission
    return (
      <StatusScreen
        tone={result.passed ? 'pass' : 'fail'}
        title={result.passed ? 'Thẩm định đạt' : 'Thẩm định chưa đạt'}
        message={
          result.message ||
          (result.passed
            ? 'Ảnh thiết bị hợp lệ.'
            : 'Vui lòng chụp lại theo hướng dẫn.')
        }
      >
        {!result.passed && (
          <button type="button" className="pill pill--primary" onClick={restart}>
            Thẩm định lại
          </button>
        )}
      </StatusScreen>
    )
  }

  const isSubmitting = submission.phase === 'submitting'
  const canSubmit = shots.length >= MIN_IMAGES && !isSubmitting

  return (
    <CameraCapture
      onCapture={addShot}
      count={shots.length}
      min={MIN_IMAGES}
      max={MAX_IMAGES}
      busy={isSubmitting}
    >
      <div className="assess__tray">
        {shots.length > 0 && (
          <ul className="assess__thumbs" aria-label="Ảnh đã chụp">
            {shots.map((shot, index) => (
              <li key={shot.id} className="assess__thumb">
                <img src={shot.url} alt={`Ảnh thiết bị ${index + 1}`} />
                <button
                  type="button"
                  className="assess__thumb-remove"
                  onClick={() => removeShot(shot.id)}
                  disabled={isSubmitting}
                  aria-label={`Xóa ảnh ${index + 1}`}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}

        {submission.phase === 'error' && (
          <p className="assess__error" role="alert">
            {submission.message}
          </p>
        )}

        <button
          type="button"
          className="pill pill--primary assess__submit"
          onClick={handleSubmit}
          disabled={!canSubmit}
        >
          {isSubmitting ? 'Đang gửi…' : `Gửi thẩm định (${shots.length})`}
        </button>
      </div>
    </CameraCapture>
  )
}
