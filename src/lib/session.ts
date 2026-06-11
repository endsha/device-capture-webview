/** Session token utilities for the assessment webview. */

/** PVI session tokens are issued with this prefix (see assessment link). */
const TOKEN_PREFIX = 'pses_'
const SESSION_PARAM = 'session'

/**
 * Reads the session token the partner embedded in the assessment link
 * (`https://applink.pviplus.com.vn/?session=pses_...`). Returns `null` when the
 * param is absent or clearly malformed so the caller can show a guard screen.
 */
export function getSessionTokenFromUrl(
  search: string = window.location.search,
): string | null {
  const raw = new URLSearchParams(search).get(SESSION_PARAM)?.trim()
  if (!raw) return null
  return raw.startsWith(TOKEN_PREFIX) ? raw : null
}
