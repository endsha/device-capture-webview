/**
 * Notifies the embedding mobile host of the assessment verdict through a
 * JS→native bridge. Best-effort: it posts to every bridge it can detect and
 * no-ops in a plain browser (no bridge present).
 *
 * Supported hosts:
 *  - React Native WebView  → window.ReactNativeWebView.postMessage(json)
 *  - iOS WKWebView         → window.webkit.messageHandlers.PviAssessment.postMessage(obj)
 *  - Android WebView       → window.AndroidPvi.onResult(json)   (addJavascriptInterface)
 *  - Flutter webview_flutter → window.PviAssessment.postMessage(json)   (JavascriptChannel)
 *  - Flutter inappwebview  → window.flutter_inappwebview.callHandler('PviAssessment', obj)
 *
 * SECURITY: the host MUST treat this as a UX hint only, never as proof of a
 * passed assessment — a client can forge it. Confirm the real verdict
 * server-side (PVI session callbackUrl or a session-status poll) before
 * granting anything of value.
 */

/** Result payload sent to the host. */
export interface HostAssessmentResult {
  passed: boolean
  statusCode: string
  message: string
  /** Ties the result back to the partner's transaction for correlation. */
  partnerTransactionId: string
}

/** Stable discriminator so the host can filter unrelated postMessage traffic. */
export const HOST_MESSAGE_TYPE = 'PVI_ASSESSMENT_RESULT'

/** WKScriptMessageHandler / JavascriptChannel / inappwebview handler name. */
const BRIDGE_NAME = 'PviAssessment'

interface HostMessage extends HostAssessmentResult {
  type: typeof HOST_MESSAGE_TYPE
}

interface StringBridge {
  postMessage: (data: string) => void
}
interface ObjectBridge {
  postMessage: (data: unknown) => void
}
interface AndroidPviBridge {
  onResult: (data: string) => void
}
interface FlutterInAppWebView {
  callHandler: (handlerName: string, ...args: unknown[]) => void
}

interface HostWindow {
  ReactNativeWebView?: StringBridge
  webkit?: { messageHandlers?: Record<string, ObjectBridge | undefined> }
  AndroidPvi?: AndroidPviBridge
  PviAssessment?: StringBridge
  flutter_inappwebview?: FlutterInAppWebView
}

/**
 * Posts the verdict to whichever native bridge is available. Safe to call in a
 * plain browser — every access is guarded, so a missing bridge is a no-op.
 */
export function notifyHostResult(result: HostAssessmentResult): void {
  const message: HostMessage = { type: HOST_MESSAGE_TYPE, ...result }
  const json = JSON.stringify(message)
  const host = window as unknown as HostWindow

  try {
    host.ReactNativeWebView?.postMessage(json)
    host.webkit?.messageHandlers?.[BRIDGE_NAME]?.postMessage(message)
    host.AndroidPvi?.onResult(json)
    host.PviAssessment?.postMessage(json)
    host.flutter_inappwebview?.callHandler(BRIDGE_NAME, message)
  } catch (error: unknown) {
    // A present bridge threw — surface it for diagnostics rather than hide it.
    console.warn('[pvi] notifyHostResult failed', error)
  }
}
