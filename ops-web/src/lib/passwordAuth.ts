import {
  EmailAuthProvider,
  fetchSignInMethodsForEmail,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  sendPasswordResetEmail,
  updatePassword,
  type Auth,
  type User,
} from 'firebase/auth'
import { FirebaseError } from 'firebase/app'
import { googleAuthErrorMessage, googleProvider } from './googleAuth'
import { authErrorCode, withAuthTimeout } from './authTimeout'

const EMAIL_PROVIDER_URL =
  'https://console.firebase.google.com/project/globalnetwork-isp/authentication/providers'

export const PASSWORD_RESET_SENT =
  'If that email has a GlobalNetwork account, we sent a link to set or reset the password. Check the inbox and spam folder. After you save a password, come back here and sign in with email and password. Google sign-in still opens the same account and role.'

export const NO_PASSWORD_YET =
  'No password is set on this account yet. It was created with Google. Use Forgot password / Set a password, or Continue with Google.'

export function hasPasswordProvider(user: User | null | undefined): boolean {
  return Boolean(user?.providerData.some((row) => row.providerId === 'password'))
}

export function hasGoogleProvider(user: User | null | undefined): boolean {
  return Boolean(user?.providerData.some((row) => row.providerId === 'google.com'))
}

function firebaseCode(err: unknown): string {
  return err instanceof FirebaseError ? err.code : authErrorCode(err)
}

function firebaseMessage(err: unknown): string {
  return err instanceof Error ? err.message : ''
}

export function emailPasswordProviderDisabledMessage(): string {
  return `Email/password sign-in is not enabled on this Firebase project. In Firebase Console open Authentication → Sign-in method → Email/Password → Enable, then Save. Direct link: ${EMAIL_PROVIDER_URL}`
}

export async function sendDeskPasswordReset(auth: Auth, email: string): Promise<void> {
  const trimmed = email.trim()
  if (!trimmed || !trimmed.includes('@')) {
    throw new Error('Type the email for this account first.')
  }
  await sendPasswordResetEmail(auth, trimmed)
}

export function passwordResetErrorMessage(err: unknown): string {
  const code = firebaseCode(err)
  switch (code) {
    case 'auth/invalid-email':
      return 'Type a valid email address first.'
    case 'auth/missing-email':
      return 'Type the email for this account first.'
    case 'auth/too-many-requests':
      return 'Too many reset emails. Wait a few minutes, then try again.'
    case 'auth/network-request-failed':
      return 'No internet. Check your connection and try again.'
    case 'auth/timeout':
      return 'Sending the password email timed out. Check your connection and try again.'
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return emailPasswordProviderDisabledMessage()
    case 'auth/user-not-found':
      return PASSWORD_RESET_SENT
    default:
      return err instanceof Error ? err.message : 'Could not send the password email.'
  }
}

async function signInMethodsFor(auth: Auth | null, email: string): Promise<string[]> {
  if (!auth) return []
  const trimmed = email.trim()
  if (!trimmed) return []
  try {
    return await withAuthTimeout(
      fetchSignInMethodsForEmail(auth, trimmed),
      8_000,
      'Could not check sign-in methods for this email.',
    )
  } catch {
    return []
  }
}

export async function passwordLoginErrorMessage(
  err: unknown,
  auth: Auth | null,
  email: string,
): Promise<string> {
  const code = firebaseCode(err)
  const raw = firebaseMessage(err)
  if (code.includes('indexed-db') || /database is closing\/hidden/i.test(raw)) {
    return 'This browser blocked sign-in storage. Close extra tabs of this site, turn off private mode, then refresh and try again.'
  }
  switch (code) {
    case 'auth/invalid-email':
      return 'Type a valid email address.'
    case 'auth/missing-email':
      return 'Type the email for this account.'
    case 'auth/missing-password':
      return 'Type a password, or use Forgot password / Set a password.'
    case 'auth/user-disabled':
      return 'This account is disabled. Ask the founding owner to restore it.'
    case 'auth/too-many-requests':
      return 'Too many sign-in attempts. Wait a few minutes, then try again.'
    case 'auth/network-request-failed':
      return 'No internet. Check your connection and try again.'
    case 'auth/timeout':
      return 'Email and password sign-in timed out. Check your connection and try again.'
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return emailPasswordProviderDisabledMessage()
    case 'auth/wrong-password':
      return 'Wrong password. Try again, or use Forgot password / Set a password.'
    case 'auth/user-not-found':
      return 'No password account exists for that email. If you usually use Google, tap Forgot password / Set a password, or Continue with Google.'
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials': {
      const methods = await signInMethodsFor(auth, email)
      if (methods.includes('google.com') && !methods.includes('password')) {
        return NO_PASSWORD_YET
      }
      if (methods.includes('password')) {
        return 'Wrong password. Try again, or use Forgot password / Set a password.'
      }
      return 'Wrong password, or no password is set on this account yet. If you created it with Google, use Forgot password / Set a password, or Continue with Google.'
    }
    default:
      return raw || 'Email and password sign-in failed.'
  }
}

export function passwordChangeErrorMessage(err: unknown): string {
  const code = firebaseCode(err)
  switch (code) {
    case 'auth/weak-password':
      return 'Choose a longer password (at least 6 characters).'
    case 'auth/requires-recent-login':
      return 'Confirm it is you: sign in with Google again, or type your current password, then save.'
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return 'Current password is wrong.'
    case 'auth/provider-already-linked':
      return 'A password is already on this account. Use Change password instead.'
    case 'auth/credential-already-in-use':
    case 'auth/email-already-in-use':
      return 'That email already has a different password account. Sign in with that account, or use Forgot password / Set a password.'
    case 'auth/operation-not-allowed':
    case 'auth/configuration-not-found':
      return emailPasswordProviderDisabledMessage()
    case 'auth/too-many-requests':
      return 'Too many attempts. Wait a few minutes, then try again.'
    case 'auth/network-request-failed':
      return 'No internet. Check your connection and try again.'
    case 'auth/popup-blocked':
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/unauthorized-domain':
      return googleAuthErrorMessage(err)
    default:
      return err instanceof Error ? err.message : 'Could not save the password.'
  }
}

async function reauthForPasswordChange(user: User, currentPassword?: string): Promise<void> {
  const email = (user.email ?? '').trim()
  if (hasPasswordProvider(user) && currentPassword) {
    if (!email) throw new Error('This account has no email address.')
    await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, currentPassword))
    return
  }
  if (hasGoogleProvider(user)) {
    await reauthenticateWithPopup(user, googleProvider())
    return
  }
  if (hasPasswordProvider(user)) {
    throw new Error('Type your current password to confirm it is you.')
  }
  throw new Error('Sign in again, then set the password.')
}

export async function setOrChangePassword(opts: {
  user: User
  newPassword: string
  currentPassword?: string
}): Promise<'set' | 'changed'> {
  const { user, newPassword } = opts
  const currentPassword = opts.currentPassword ?? ''
  if (newPassword.length < 6) {
    throw new Error('Choose a password with at least 6 characters.')
  }
  await user.reload()
  const email = (user.email ?? '').trim()
  if (!email) throw new Error('This account has no email address, so a password cannot be added.')

  const apply = async (): Promise<'set' | 'changed'> => {
    if (hasPasswordProvider(user)) {
      if (currentPassword) {
        await reauthenticateWithCredential(user, EmailAuthProvider.credential(email, currentPassword))
      }
      await updatePassword(user, newPassword)
      return 'changed'
    }
    await linkWithCredential(user, EmailAuthProvider.credential(email, newPassword))
    return 'set'
  }

  try {
    const result = await apply()
    await user.reload()
    return result
  } catch (err) {
    const code = firebaseCode(err)
    if (code === 'auth/provider-already-linked') {
      await updatePassword(user, newPassword)
      await user.reload()
      return 'changed'
    }
    if (code === 'auth/requires-recent-login') {
      await reauthForPasswordChange(user, currentPassword)
      const result = await apply()
      await user.reload()
      return result
    }
    throw err
  }
}
