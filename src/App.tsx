import { CameraCapture } from './components/camera/CameraCapture'

function App() {
  const handleCapture = (dataUrl: string) => {
    // TODO: forward the captured device photo to the upload / save flow.
    void dataUrl
  }

  const handleCancel = () => {
    // TODO: navigate away or reset the host flow.
  }

  return <CameraCapture onCapture={handleCapture} onCancel={handleCancel} />
}

export default App
