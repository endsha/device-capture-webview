import { useCallback, useRef, type ReactNode } from 'react'
import { useRearCamera } from '../../hooks/useRearCamera'
import './camera.css'

const INSTRUCTION = 'Đưa thiết bị vào khung hình'
const JPEG_QUALITY = 0.9

interface CameraCaptureProps {
  /** Called with a fresh JPEG blob each time the shutter fires. */
  onCapture: (blob: Blob) => void
  /** Number of shots already taken (for the counter + max guard). */
  count: number
  /** Minimum shots required before the set can be submitted. */
  min: number
  /** Maximum shots allowed; the shutter locks once reached. */
  max: number
  /** Disables the shutter while an upload is in flight. */
  busy?: boolean
  /** Bottom tray content — typically the thumbnail strip + submit CTA. */
  children?: ReactNode
}

/**
 * Live rear-camera framing surface. It only produces blobs and renders the
 * shutter; the owning container manages the captured set and submission.
 */
export function CameraCapture({
  onCapture,
  count,
  min,
  max,
  busy = false,
  children,
}: CameraCaptureProps) {
  const { videoRef, status, error, start } = useRearCamera()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  const isReady = status === 'ready'
  const atMax = count >= max
  const canShoot = isReady && !busy && !atMax

  const capture = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !video.videoWidth) return

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    canvas.toBlob(
      (blob) => {
        if (blob) onCapture(blob)
      },
      'image/jpeg',
      JPEG_QUALITY,
    )
  }, [onCapture, videoRef])

  return (
    <main className="capture" aria-label="Chụp ảnh thiết bị">
      <video
        ref={videoRef}
        className="capture__video"
        playsInline
        muted
        aria-hidden={!isReady}
      />
      <canvas ref={canvasRef} className="capture__canvas" />

      <div className="capture__overlay">
        <div className="capture__top">
          <p className="capture__hint" role="status">
            {INSTRUCTION}
          </p>
          <p className="capture__counter" aria-live="polite">
            {count}/{max} ảnh
            {count < min ? ` · cần tối thiểu ${min}` : ''}
          </p>
        </div>

        <div className="capture__frame" aria-hidden="true" />

        <div className="capture__bottom">
          {children}
          <button
            type="button"
            className="capture__shutter"
            onClick={capture}
            disabled={!canShoot}
            aria-label="Chụp ảnh thiết bị"
          >
            <span className="capture__shutter-core" />
          </button>
          {atMax && (
            <p className="capture__note" role="status">
              Đã đạt tối đa {max} ảnh
            </p>
          )}
        </div>
      </div>

      {status === 'requesting' && (
        <p className="capture__status" role="status">
          Đang mở camera sau…
        </p>
      )}

      {error && (
        <div className="capture__status capture__status--error" role="alert">
          <p>{error.message}</p>
          {error.kind === 'permission-denied' && (
            <button type="button" className="pill pill--primary" onClick={start}>
              Thử lại
            </button>
          )}
        </div>
      )}
    </main>
  )
}
