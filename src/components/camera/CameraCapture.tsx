import { useCallback, useRef, useState } from 'react'
import { useRearCamera } from '../../hooks/useRearCamera'
import './camera.css'

const INSTRUCTION = 'Đưa thiết bị vào khung hình'

interface CameraCaptureProps {
  /** Called with a JPEG data URL when the user confirms a shot. */
  onCapture?: (dataUrl: string) => void
  /** Called when the user cancels the capture flow. */
  onCancel?: () => void
}

export function CameraCapture({ onCapture, onCancel }: CameraCaptureProps) {
  const { videoRef, status, error, start } = useRearCamera()
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [shot, setShot] = useState<string | null>(null)

  const isReady = status === 'ready'

  const capture = useCallback(() => {
    const video = videoRef.current
    const canvas = canvasRef.current
    if (!video || !canvas || !video.videoWidth) return

    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.drawImage(video, 0, 0, canvas.width, canvas.height)
    setShot(canvas.toDataURL('image/jpeg', 0.92))
  }, [videoRef])

  const retake = useCallback(() => setShot(null), [])

  const confirm = useCallback(() => {
    if (shot) onCapture?.(shot)
  }, [shot, onCapture])

  return (
    <main className="capture" aria-label="Chụp ảnh thiết bị">
      <video
        ref={videoRef}
        className="capture__video"
        playsInline
        muted
        aria-hidden={!isReady}
        data-hidden={shot !== null}
      />

      {shot && (
        <img className="capture__shot" src={shot} alt="Ảnh thiết bị vừa chụp" />
      )}

      <canvas ref={canvasRef} className="capture__canvas" />

      {/* Live framing UI */}
      {!shot && (
        <div className="capture__overlay">
          <p className="capture__hint" role="status">
            {INSTRUCTION}
          </p>

          <div className="capture__frame" aria-hidden="true" />

          <div className="capture__controls">
            <button
              type="button"
              className="pill pill--primary"
              onClick={capture}
              disabled={!isReady}
            >
              Chụp thủ công
            </button>
            <button type="button" className="pill" onClick={onCancel}>
              Hủy
            </button>
          </div>
        </div>
      )}

      {/* Captured-photo review UI */}
      {shot && (
        <div className="capture__overlay capture__overlay--review">
          <div className="capture__controls">
            <button
              type="button"
              className="pill pill--primary"
              onClick={confirm}
            >
              Dùng ảnh
            </button>
            <button type="button" className="pill" onClick={retake}>
              Chụp lại
            </button>
          </div>
        </div>
      )}

      {/* Loading + error states */}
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
