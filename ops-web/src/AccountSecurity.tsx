import { useEffect, useState, type FormEvent } from 'react'
import type { User } from 'firebase/auth'
import {
  hasGoogleProvider,
  hasPasswordProvider,
  passwordChangeErrorMessage,
  setOrChangePassword,
} from './lib/passwordAuth'

export function AccountSecurity({ user }: { user: User }) {
  const [passwordLinked, setPasswordLinked] = useState(() => hasPasswordProvider(user))
  const [googleLinked, setGoogleLinked] = useState(() => hasGoogleProvider(user))
  const [currentPassword, setCurrentPassword] = useState('')
  const [nextPassword, setNextPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void user.reload().then(() => {
      if (cancelled) return
      setPasswordLinked(hasPasswordProvider(user))
      setGoogleLinked(hasGoogleProvider(user))
    }).catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [user])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    setErr(null)
    setMsg(null)
    if (nextPassword !== confirmPassword) {
      setErr('The two new password fields do not match.')
      return
    }
    setBusy(true)
    void setOrChangePassword({
      user,
      newPassword: nextPassword,
      currentPassword: passwordLinked ? currentPassword : undefined,
    })
      .then((result) => {
        setPasswordLinked(true)
        setCurrentPassword('')
        setNextPassword('')
        setConfirmPassword('')
        setMsg(
          result === 'set'
            ? 'Password saved. You can now sign in with this email and password, or with Google. Both open the same desk account and role.'
            : 'Password updated. Email and password sign-in, and Google sign-in, still open the same desk account and role.',
        )
      })
      .catch((e) => setErr(passwordChangeErrorMessage(e)))
      .finally(() => setBusy(false))
  }

  return (
    <div className="desk">
      <header className="desk-hero compact">
        <div>
          <p className="eyebrow">Account</p>
          <h1>Security</h1>
          <p className="muted">
            Set or change the password for {user.email || 'this account'}. Google sign-in keeps working on the same user.
          </p>
        </div>
      </header>
      <form className="card" onSubmit={submit}>
        <div className="card-head">
          <h2>{passwordLinked ? 'Change password' : 'Set a password'}</h2>
        </div>
        <p className="muted">
          {passwordLinked
            ? 'This account already has email and password sign-in.'
            : 'This account was created with Google, so email and password sign-in needs a password first.'}
          {googleLinked ? ' Google is linked.' : ''}
        </p>
        {passwordLinked && (
          <label>
            Current password
            <input
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              required
              minLength={6}
            />
          </label>
        )}
        <label>
          {passwordLinked ? 'New password' : 'Password'}
          <input
            type="password"
            autoComplete="new-password"
            value={nextPassword}
            onChange={(e) => setNextPassword(e.target.value)}
            required
            minLength={6}
          />
        </label>
        <label>
          Confirm password
          <input
            type="password"
            autoComplete="new-password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            minLength={6}
          />
        </label>
        {err && <p className="fail">{err}</p>}
        {msg && <p className="ok-text">{msg}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {busy ? 'Saving…' : passwordLinked ? 'Change password' : 'Set password'}
        </button>
        {!passwordLinked && googleLinked && (
          <p className="muted tiny">If the browser asks, confirm with the same Google account. Then save the password again if needed.</p>
        )}
      </form>
    </div>
  )
}
