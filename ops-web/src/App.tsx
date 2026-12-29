import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { NavLink, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { useAuth } from './lib/authContext'
import { consumeGoogleAuthError, googleAuthErrorMessage } from './lib/googleAuth'
import { PASSWORD_RESET_SENT, passwordLoginErrorMessage, passwordResetErrorMessage } from './lib/passwordAuth'
import { AccountSecurity } from './AccountSecurity'
import * as repo from './lib/repo'
import { completeQboOAuthIfPresent, readQboOAuthCallback } from './lib/qboOAuth'
import { ONLINE_AFTER_MS, auth } from './lib/firebase'
import { deskPulse } from './lib/desk'
import type { Customer, ExtensionRequest, IssueTicket, OrgSettings, Plan } from './lib/types'
import { DEFAULT_ORG_SETTINGS } from './lib/types'
import { Board } from './Board'
import { CustomerPage } from './CustomerPage'
import { ChatDesk } from './ChatDesk'
import { CallOverlay } from './CallOverlay'
import { FieldMap } from './FieldMap'
import { IssuesDesk } from './IssuesDesk'
import { PlansDesk } from './PlansDesk'
import { Er7206LocalDesk } from './Er7206LocalDesk'
import { NetworkDesk } from './NetworkDesk'
import { SettingsDesk } from './SettingsDesk'
import { OutletsDesk } from './OutletsDesk'
import { POS_WEB_URL } from './lib/admin'
import { customerPin } from './lib/geo'

export default function App() {
  const { configured, user, loading, linking, isOwner, canDesk, canOutlets, canPos, deskRole, member, linkError, signIn, signInWithGoogle, sendPasswordReset, signOut, orgId } = useAuth()
  if (!configured) {
    return (
      <div className="auth">
        <div className="auth-card">
          <h1>Owner desk not configured</h1>
          <p className="muted">This GitHub Pages build is missing Firebase keys.</p>
        </div>
      </div>
    )
  }
  if (loading) return <div className="auth">Opening owner desk…</div>
  if (!user) return <Login signIn={signIn} signInWithGoogle={signInWithGoogle} sendPasswordReset={sendPasswordReset} />
  if (linking && !canPos && !canOutlets && !isOwner) {
    return <div className="auth">Checking your desk role…</div>
  }
  if (canDesk) {
    return <Shell orgId={orgId} email={user.email || ''} signOut={signOut} linkError={linkError} />
  }
  if (canOutlets) {
    return <Shell orgId={orgId} email={user.email || ''} signOut={signOut} mode="manager" linkError={linkError} />
  }
  if (canPos) {
    return (
      <AccessGate
        title="Cashiers use field POS"
        body={`${user.email} is a cashier. Collect at a site on the GlobalNetwork POS — this owner desk is for owners and managers.`}
        extra={member?.name ? `Signed in as ${member.name}.` : null}
        onSignOut={signOut}
        pos
        user={user}
      />
    )
  }
  if (deskRole === 'pending') {
    return (
      <AccessGate
        title="Waiting for owner approval"
        body={`${user.email} is signed in, but this account is not approved for the owner desk yet. An approved owner must grant a desk role before you can manage subscriptions.`}
        extra={member?.name ? `Signed in as ${member.name}.` : null}
        onSignOut={signOut}
        user={user}
      />
    )
  }
  if (deskRole === 'rejected') {
    return (
      <AccessGate
        title="Desk access was not approved"
        body={member?.rejectedReason || linkError || 'An owner turned down this account for the GlobalNetwork desk. Customers use the iOS and Android app.'}
        onSignOut={signOut}
        user={user}
      />
    )
  }
  return (
    <AccessGate
      title="Owner approval required"
      body={linkError || `Signed in as ${user.email}. This account is not approved for the owner desk. Ask an existing owner to assign your role.`}
      onSignOut={signOut}
      user={user}
    />
  )
}

function AccessGate({
  title,
  body,
  extra,
  onSignOut,
  pos,
  user,
}: {
  title: string
  body: string
  extra?: string | null
  onSignOut: () => Promise<void>
  pos?: boolean
  user?: import('firebase/auth').User
}) {
  const [showSecurity, setShowSecurity] = useState(false)
  return (
    <div className="auth">
      <div className="auth-card">
        <img src={`${import.meta.env.BASE_URL}logo-gn.png`} alt="" width={56} height={56} className="auth-logo" />
        <p className="eyebrow">GlobalNetwork desk</p>
        <h1>{title}</h1>
        <p className="muted">{body}</p>
        {extra && <p className="muted tiny">{extra}</p>}
        {pos && (
          <a className="btn btn-primary" href={POS_WEB_URL}>
            Open field POS
          </a>
        )}
        {user && (
          <button className="btn btn-ghost" type="button" onClick={() => setShowSecurity((v) => !v)}>
            {showSecurity ? 'Hide account security' : 'Set or change password'}
          </button>
        )}
        {user && showSecurity && <AccountSecurity user={user} />}
        <button className="btn btn-ghost" type="button" onClick={() => void onSignOut()}>
          Sign out
        </button>
      </div>
    </div>
  )
}

function Login({
  signIn,
  signInWithGoogle,
  sendPasswordReset,
}: {
  signIn: (e: string, p: string) => Promise<void>
  signInWithGoogle: () => Promise<void>
  sendPasswordReset: (email: string) => Promise<void>
}) {
  const [email, setEmail] = useState('neuereatec@gmail.com')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(() => consumeGoogleAuthError())
  const [notice, setNotice] = useState<string | null>(null)
  const [pending, setPending] = useState<null | 'password' | 'google' | 'reset'>(null)
  const busy = pending !== null
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setPending('password')
    setError(null)
    setNotice(null)
    try {
      await signIn(email.trim(), password)
    } catch (err) {
      try {
        setError(await passwordLoginErrorMessage(err, auth, email.trim()))
      } catch {
        setError('Email and password sign-in failed. Try again, or use Forgot password / Set a password.')
      }
    } finally {
      setPending(null)
    }
  }
  const onGoogle = async () => {
    setPending('google')
    setError(null)
    setNotice(null)
    try {
      await signInWithGoogle()
    } catch (err) {
      setError(googleAuthErrorMessage(err))
    } finally {
      setPending(null)
    }
  }
  const onReset = async () => {
    setPending('reset')
    setError(null)
    setNotice(null)
    try {
      await sendPasswordReset(email.trim())
      setNotice(PASSWORD_RESET_SENT)
    } catch (err) {
      const friendly = passwordResetErrorMessage(err)
      if (friendly === PASSWORD_RESET_SENT) setNotice(friendly)
      else setError(friendly)
    } finally {
      setPending(null)
    }
  }
  return (
    <div className="auth">
      <form className="auth-card gn-glow" onSubmit={(e) => void submit(e)}>
        <img src={`${import.meta.env.BASE_URL}logo-gn.png`} alt="GlobalNetwork" width={72} height={72} className="auth-logo gn-spin" />
        <p className="eyebrow">GlobalNetwork</p>
        <h1>Owner desk</h1>
        <p className="muted">Sign in with email and password, or Continue with Google. Both open the same approved desk account.</p>
        <input type="email" required placeholder="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
        <input type="password" required minLength={6} placeholder="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        {error && <p className="fail">{error}</p>}
        {notice && <p className="ok-text">{notice}</p>}
        <button className="btn btn-primary" type="submit" disabled={busy}>
          {pending === 'password' ? 'Signing in…' : 'Sign in'}
        </button>
        <button className="auth-text-btn" type="button" disabled={busy} onClick={() => void onReset()}>
          {pending === 'reset' ? 'Sending password email…' : 'Forgot password / Set a password'}
        </button>
        <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => void onGoogle()}>
          {pending === 'google' ? 'Opening Google…' : 'Continue with Google'}
        </button>
        <p className="muted tiny">Founding owner: neuereatec@gmail.com · Other accounts wait for approval. If this account was created with Google, set a password first, then sign in with email.</p>
      </form>
    </div>
  )
}

function Shell({
  orgId,
  email,
  signOut,
  mode = 'owner',
  linkError = null,
}: {
  orgId: string
  email: string
  signOut: () => Promise<void>
  mode?: 'owner' | 'manager'
  linkError?: string | null
}) {
  const owner = mode === 'owner'
  const { user } = useAuth()
  const navigate = useNavigate()
  const [customers, setCustomers] = useState<Customer[]>([])
  const [plans, setPlans] = useState<Plan[]>([])
  const [issues, setIssues] = useState<IssueTicket[]>([])
  const [extRequests, setExtRequests] = useState<ExtensionRequest[]>([])
  const [org, setOrg] = useState<OrgSettings | null>(null)
  const [now, setNow] = useState(Date.now())
  const [error, setError] = useState<string | null>(null)
  const [qboMsg, setQboMsg] = useState<string | null>(null)
  const warnDays = org?.renewalWarnDays ?? DEFAULT_ORG_SETTINGS.renewalWarnDays
  const botEnabled = org?.botEnabled !== false

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 15000)
    return () => window.clearInterval(t)
  }, [])

  useEffect(() => {
    const u1 = repo.observeCustomers(orgId, setCustomers, (e) => setError(e.message))
    const u2 = repo.observePlans(setPlans, (e) => setError(e.message))
    const u3 = repo.observeIssues(setIssues)
    const u4 = repo.observeOrg(orgId, setOrg)
    const u5 = repo.observeExtensionRequests(setExtRequests, (e) => console.warn('extensionRequests', e.message))
    return () => {
      u5()
      u1()
      u2()
      u3()
      u4()
    }
  }, [orgId])

  useEffect(() => {
    if (!owner || !readQboOAuthCallback()) return
    let cancelled = false
    void completeQboOAuthIfPresent()
      .then((msg) => {
        if (cancelled || !msg) return
        setQboMsg(msg)
        navigate('/settings', { replace: true })
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : 'QuickBooks connect failed')
        navigate('/settings', { replace: true })
      })
    return () => {
      cancelled = true
    }
  }, [owner, navigate])

  const pendingExt = useMemo(() => extRequests.filter((r) => r.status === 'pending'), [extRequests])
  const pulse = useMemo(
    () => deskPulse(customers, issues, now, ONLINE_AFTER_MS, warnDays),
    [customers, issues, now, warnDays],
  )

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">
          <img src={`${import.meta.env.BASE_URL}logo-gn.png`} alt="" />
          <div>
            <strong>GlobalNetwork</strong>
            <div className="muted tiny">{owner ? 'Owner desk' : 'Manager desk'}</div>
          </div>
        </div>
        <NavLink to="/outlets">Outlets</NavLink>
        <NavLink to="/" end>
          Roster
          <span className="nav-count">{pulse.total}</span>
        </NavLink>
        <NavLink to="/chat">
          Inbox
          {(pulse.ringing > 0 || pulse.unread.length > 0) && (
            <span className={`nav-count hot ${pulse.ringing ? 'gn-pulse' : ''}`}>
              {pulse.ringing > 0 ? pulse.ringing : pulse.unread.length}
            </span>
          )}
        </NavLink>
        <NavLink to="/issues">
          Issues
          {pulse.openIssues > 0 && <span className="nav-count hot">{pulse.openIssues}</span>}
        </NavLink>
        <NavLink to="/field">
          Field map
          <span className="nav-count">{customers.filter((c) => customerPin(c)).length}</span>
        </NavLink>
        <NavLink to="/plans">Plans</NavLink>
        {owner && (
          <>
            <NavLink to="/network">Network</NavLink>
            <NavLink to="/er7206-local">ER7206 (local users)</NavLink>
            <NavLink to="/settings">Settings</NavLink>
          </>
        )}
        <NavLink to="/account">Account / Security</NavLink>
        <a className="nav-settings" href={POS_WEB_URL}>
          Field POS
        </a>
        <div className="side-pulse">
          <p>
            <b className="live-num">{pulse.active}</b> live
          </p>
          <p>
            <b>{pulse.grace}</b> grace · <b>{pulse.expired}</b> expired
          </p>
          <p className="tiny">{email}</p>
        </div>
        <button className="link" type="button" onClick={() => void signOut()}>
          Sign out
        </button>
      </aside>
      <main className="main">
        <CallOverlay customers={customers} />
        {linkError && <p className="fail">{linkError}</p>}
        {error && <p className="fail">{error}</p>}
        {qboMsg && <p className="ok-text">{qboMsg}</p>}
        <Routes>
          <Route
            path="/"
            element={<Board customers={customers} plans={plans} issues={issues} now={now} renewalWarnDays={warnDays} pendingExtensions={pendingExt} />}
          />
          <Route path="/c/:id" element={<CustomerPage customers={customers} plans={plans} issues={issues} now={now} pendingExtensions={pendingExt} />} />
          <Route path="/chat" element={<ChatDesk customers={customers} issues={issues} botEnabled={botEnabled} />} />
          <Route path="/issues" element={<IssuesDesk issues={issues} />} />
          <Route path="/field" element={<FieldMap customers={customers} issues={issues} />} />
          <Route
            path="/plans"
            element={<PlansDesk plans={plans} customers={customers} now={now} renewalWarnDays={warnDays} />}
          />
          <Route path="/outlets" element={<OutletsDesk />} />
          <Route path="/network" element={owner ? <NetworkDesk customers={customers} /> : <Navigate to="/outlets" replace />} />
          <Route path="/er7206-local" element={owner ? <Er7206LocalDesk customers={customers} /> : <Navigate to="/outlets" replace />} />
          <Route path="/settings" element={owner ? <SettingsDesk org={org} customers={customers} /> : <Navigate to="/outlets" replace />} />
          <Route path="/account" element={user ? <AccountSecurity user={user} /> : <Navigate to="/" replace />} />
          <Route path="/accounts" element={<Navigate to={owner ? '/settings?tab=roles' : '/outlets'} replace />} />
          <Route path="*" element={<Navigate to={owner ? '/' : '/outlets'} replace />} />
        </Routes>
      </main>
    </div>
  )
}
