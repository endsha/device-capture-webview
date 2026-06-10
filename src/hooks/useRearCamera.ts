import { useCallback, useEffect, useRef, useState } from 'react'

export type CameraStatus = 'idle' | 'requesting' | 'ready' | 'error'

export type CameraErrorKind =
  | 'insecure-context'
  | 'unsupported'
  | 'permission-denied'
  | 'not-found'
  | 'unknown'

export interface CameraError {
  kind: CameraErrorKind
  message: string
}

interface UseRearCameraResult {
  videoRef: React.RefObject<HTMLVideoElement | null>
  status: CameraStatus
  error: CameraError | null
  /** Manually (re)start the stream — e.g. after a permission error. */
  start: () => void
}

const ERROR_MESSAGES: Record<CameraErrorKind, string> = {
  'insecure-context':
    'Camera chỉ hoạt động trên kết nối an toàn (HTTPS hoặc localhost).',
  unsupported: 'Trình duyệt không hỗ trợ truy cập camera.',
  'permission-denied': 'Bạn cần cấp quyền camera để chụp ảnh thiết bị.',
  'not-found': 'Không tìm thấy camera trên thiết bị.',
  unknown: 'Không thể mở camera. Vui lòng thử lại.',
}

function classifyError(err: unknown): CameraErrorKind {
  if (!(err instanceof DOMException)) return 'unknown'
  switch (err.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'permission-denied'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'not-found'
    default:
      return 'unknown'
  }
}

/**
 * Opens the device's rear ("environment") camera and binds the stream to a
 * video element. Cleans the stream up on unmount and exposes a `start` action
 * so the UI can retry after an error.
 */
export function useRearCamera(): UseRearCameraResult {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  // Start in 'requesting': the effect below opens the camera on mount.
  const [status, setStatus] = useState<CameraStatus>('requesting')
  const [error, setError] = useState<CameraError | null>(null)
  const [attempt, setAttempt] = useState(0)

  const start = useCallback(() => {
    setError(null)
    setStatus('requesting')
    setAttempt((value) => value + 1)
  }, [])

  useEffect(() => {
    let cancelled = false

    const fail = (kind: CameraErrorKind) => {
      if (cancelled) return
      setError({ kind, message: ERROR_MESSAGES[kind] })
      setStatus('error')
    }

    const stopTracks = () => {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }

    async function open() {
      if (!window.isSecureContext) return fail('insecure-context')
      if (!navigator.mediaDevices?.getUserMedia) return fail('unsupported')

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        })

        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop())
          return
        }

        stopTracks()
        streamRef.current = stream
        const video = videoRef.current
        if (video) {
          video.srcObject = stream
          await video.play().catch(() => {})
        }
        setStatus('ready')
      } catch (err) {
        fail(classifyError(err))
      }
    }

    void open()

    return () => {
      cancelled = true
      stopTracks()
    }
  }, [attempt])

  return { videoRef, status, error, start }
}
