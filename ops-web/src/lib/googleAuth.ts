import { GoogleAuthProvider, getRedirectResult, signInWithPopup, type Auth } from 'firebase/auth'
import { FirebaseError } from 'firebase/app'
import { AuthTimeoutError, authErrorCode, withAuthTimeout } from './authTimeout'

const ERROR_KEY = 'gn.googleAuthError'
const FIREBASE_GOOGLE_PROVIDER_URL =
  'https://console.firebase.google.com/project/globalnetwork-isp/authentication/providers'
const GOOGLE_POPUP_TIMEOUT_MS = 90_000
const GOOGLE_FOCUS_GRACE_MS = 2_500

export function googleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider()
  provider.addScope('email')
  provider.setCustomParameters({ prompt: 'select_account' })
  return provider
}

export function googleAuthErrorMessage(err: unknown): string {
  const code = err instanceof FirebaseError ? err.code : authErrorCode(err)
  const raw = err instanceof Error ? err.message : ''
  if (code.includes('indexed-db') || /database is closing\/hidden/i.test(raw)) {
    return 'This browser blocked sign-in storage. Close extra tabs of this site, turn off private mode, then refresh and try again.'
  }
  switch (code) {
    case 'auth/configuration-not-found':
    case 'auth/operation-not-allowed':
      return `Google sign-in is not enabled on this Firebase project yet. Enable the Google provider at ${FIREBASE_GOOGLE_PROVIDER_URL}`
    case 'auth/unauthorized-domain': {
      const host = typeof location !== 'undefined' ? location.hostname : 'this site'
      return `This site (${host}) is not an authorized domain. Add ${host} and bbscalton.github.io in Authentication → Settings → Authorized domains.`
    }
    case 'auth/popup-blocked':
      return 'The Google sign-in popup was blocked. Allow popups for this site and try again.'
    case 'auth/popup-closed-by-user':
      return 'Google sign-in was closed before it finished. Try Continue with Google again, or sign in with email and password.'
    case 'auth/cancelled-popup-request':
      return 'Another Google sign-in was already in progress. Try again.'
    case 'auth/timeout':
      return raw || 'Google sign-in timed out or the popup was closed. Try again, or use email and password.'
    case 'auth/account-exists-with-different-credential':
      return 'This email already has a password account — sign in with email and password instead.'
    default:
      return err instanceof Error ? err.message : 'Google sign-in failed'
  }
}

export function consumeGoogleAuthError(): string | null {
  if (typeof sessionStorage === 'undefined') return null
  const msg = sessionStorage.getItem(ERROR_KEY)
  if (msg) sessionStorage.removeItem(ERROR_KEY)
  return msg
}

export async function completeGoogleRedirect(auth: Auth): Promise<string | null> {
  try {
    await getRedirectResult(auth)
    if (typeof sessionStorage !== 'undefined') sessionStorage.removeItem(ERROR_KEY)
    return null
  } catch (err) {
    const msg = googleAuthErrorMessage(err)
    if (typeof sessionStorage !== 'undefined') sessionStorage.setItem(ERROR_KEY, msg)
    return msg
  }
}

function popupClosedError(): AuthTimeoutError {
  return new AuthTimeoutError(
    'Google sign-in was closed before it finished. Try Continue with Google again, or sign in with email and password.',
    'auth/popup-closed-by-user',
  )
}

export async function signInWithGoogle(auth: Auth): Promise<void> {
  // Never use signInWithRedirect on GitHub Pages: the return trip drops the
  // session and the user lands back on the login screen with no error.
  let settled = false
  const popup = signInWithPopup(auth, googleProvider()).finally(() => {
    settled = true
  })

  const closedOrTimedOut = new Promise<never>((_, reject) => {
    let graceTimer: number | undefined
    const onFocus = () => {
      if (graceTimer !== undefined) window.clearTimeout(graceTimer)
      graceTimer = window.setTimeout(() => {
        if (settled || auth.currentUser) return
        reject(popupClosedError())
      }, GOOGLE_FOCUS_GRACE_MS)
    }
    window.addEventListener('focus', onFocus)
    const hardTimer = window.setTimeout(() => {
      if (settled || auth.currentUser) return
      reject(
        new AuthTimeoutError(
          'Google sign-in timed out or the popup was closed. Try Continue with Google again, or use email and password.',
        ),
      )
    }, GOOGLE_POPUP_TIMEOUT_MS)
    void popup.finally(() => {
      window.removeEventListener('focus', onFocus)
      if (graceTimer !== undefined) window.clearTimeout(graceTimer)
      window.clearTimeout(hardTimer)
    })
  })

  await withAuthTimeout(
    Promise.race([popup, closedOrTimedOut]),
    GOOGLE_POPUP_TIMEOUT_MS + 1_000,
    'Google sign-in timed out or the popup was closed. Try Continue with Google again, or use email and password.',
  )
}
