import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  RefreshCw,
  X,
} from 'lucide-react';
import {
  cloudSync,
  type CloudIdentityCapabilities,
  type CloudSyncStatus,
} from '../lib/cloudSync';

export interface AuthDialogProps {
  open: boolean;
  initialMode?: 'signin' | 'invite' | 'recovery';
  inviteToken?: string;
  cloudStatus: CloudSyncStatus;
  onClose: () => void;
  onAuthSuccess?: () => void;
}

type AuthFormMode = 'signin' | 'signup' | 'forgot' | 'invite' | 'recovery';

export function AuthDialog({
  open,
  initialMode = 'signin',
  inviteToken = '',
  cloudStatus,
  onClose,
  onAuthSuccess,
}: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const emailId = useId();
  const passwordId = useId();

  const [caps, setCaps] = useState<CloudIdentityCapabilities>({
    available: false,
    disableSignup: true,
    providers: [],
  });
  const [mode, setMode] = useState<AuthFormMode>(initialMode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const cloudUser = cloudStatus.user;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      if (!dialog.open) dialog.showModal();
      setMode(initialMode);
      setNotice(null);
      setPassword('');
      void cloudSync.getCapabilities().then((c) => setCaps(c));
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, initialMode]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    const handleClose = () => {
      dialog.returnValue = '';
      onClose();
    };
    dialog.addEventListener('close', handleClose);

    if (!('closedBy' in HTMLDialogElement.prototype)) {
      const outside = (e: PointerEvent) => {
        const r = dialog.getBoundingClientRect();
        return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
      };
      let pressedOutside = false;
      const onDown = (e: PointerEvent) => {
        pressedOutside = outside(e);
      };
      const onUp = (e: PointerEvent) => {
        if (pressedOutside && outside(e)) dialog.close();
        pressedOutside = false;
      };
      dialog.addEventListener('pointerdown', onDown);
      dialog.addEventListener('pointerup', onUp);
      return () => {
        dialog.removeEventListener('close', handleClose);
        dialog.removeEventListener('pointerdown', onDown);
        dialog.removeEventListener('pointerup', onUp);
      };
    }

    return () => {
      dialog.removeEventListener('close', handleClose);
    };
  }, [onClose]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);
    setSubmitting(true);
    try {
      if (mode === 'invite' && inviteToken) {
        const user = await cloudSync.acceptInvite(inviteToken, password);
        const resolvedEmail = user?.email || email.trim();
        await cloudSync.storePasswordCredential({
          id: resolvedEmail,
          password,
          name: user?.name || resolvedEmail,
        });
        onAuthSuccess?.();
        dialogRef.current?.close();
      } else if (mode === 'recovery') {
        await cloudSync.completeRecoveryPassword(password);
        const resolvedEmail = cloudUser?.email || email.trim();
        await cloudSync.storePasswordCredential({
          id: resolvedEmail,
          password,
          name: cloudUser?.name || resolvedEmail,
        });
        onAuthSuccess?.();
        dialogRef.current?.close();
      } else if (mode === 'forgot') {
        await cloudSync.requestPasswordRecovery(email.trim());
        setNotice({
          kind: 'ok',
          text: 'If that email exists, a password recovery link has been sent.',
        });
      } else if (mode === 'signup') {
        await cloudSync.signup(email.trim(), password);
        const signedIn = cloudSync.getStatus().user;
        if (signedIn) {
          const resolvedEmail = signedIn.email || email.trim();
          await cloudSync.storePasswordCredential({
            id: resolvedEmail,
            password,
            name: signedIn.name || resolvedEmail,
          });
          onAuthSuccess?.();
          dialogRef.current?.close();
        } else {
          setNotice({ kind: 'ok', text: 'Check your email to confirm your account.' });
        }
      } else {
        const user = await cloudSync.login(email.trim(), password);
        const resolvedEmail = user?.email || email.trim();
        await cloudSync.storePasswordCredential({
          id: resolvedEmail,
          password,
          name: user?.name || resolvedEmail,
        });
        onAuthSuccess?.();
        dialogRef.current?.close();
      }
    } catch (err: any) {
      setNotice({ kind: 'error', text: err?.message || 'Authentication failed.' });
    } finally {
      setSubmitting(false);
    }
  };

  const heading = cloudUser
    ? 'PAWEL-DOS Cloud Account'
    : mode === 'invite'
      ? 'Accept Invitation'
      : mode === 'recovery'
        ? 'Set New Password'
        : mode === 'forgot'
          ? 'Reset Password'
          : mode === 'signup'
            ? 'Create Account'
            : 'Sign In to CruxLab';

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as any)}
      className="m-auto w-[min(92vw,460px)] rounded-2xl border border-[var(--border-strong)] bg-[var(--bg-surface)] p-0 text-[var(--text-primary)] shadow-[var(--shadow-elevated)]"
    >
      <div className="flex items-start justify-between gap-3 border-b border-[var(--border-subtle)] px-5 py-4">
        <div>
          <div className="text-[11px] font-mono-telemetry uppercase tracking-wider text-[var(--accent-lead)]">
            Unified Account · Fieldwork + BiegaTak + CruxLab
          </div>
          <h1 id={titleId} className="mt-0.5 font-display text-lg font-bold">
            {heading}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => dialogRef.current?.close()}
          aria-label="Close account dialog"
          className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-1.5 text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="p-5 space-y-4">
        {cloudUser ? (
          <>
            <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2 text-sm font-semibold">
                  <Cloud className="h-4 w-4 text-[var(--accent-optimal)]" aria-hidden="true" />
                  Connected
                </span>
                <span className="font-mono-telemetry text-xs text-[var(--text-muted)]">
                  {cloudStatus.state}
                  {cloudStatus.revision > 0 ? ` · rev ${cloudStatus.revision}` : ''}
                </span>
              </div>
              <div className="font-mono-telemetry text-xs text-[var(--text-primary)]">
                {cloudUser.email}
              </div>
              <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
                Your climbing benchmarks, session logs, readiness, macrocycle plan, and cross-lab
                coach handoffs sync automatically across PAWEL-DOS, Fieldwork, BiegaTak, and
                CruxLab.
              </p>
              {cloudStatus.error && (
                <div className="text-xs text-[var(--accent-risk)]">{cloudStatus.error}</div>
              )}
            </div>

            {notice && (
              <div
                role={notice.kind === 'error' ? 'alert' : 'status'}
                className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                  notice.kind === 'error'
                    ? 'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                    : 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                }`}
              >
                {notice.kind === 'error' ? (
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span>{notice.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  setNotice(null);
                  try {
                    await cloudSync.syncNow('push');
                    await cloudSync.refreshCrossAppContext();
                    onAuthSuccess?.();
                    setNotice({ kind: 'ok', text: 'Cloud sync & cross-lab refresh complete.' });
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${submitting ? 'animate-spin' : ''}`} aria-hidden="true" />
                Sync Now
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={async () => {
                  setSubmitting(true);
                  try {
                    await cloudSync.signOut();
                    dialogRef.current?.close();
                  } finally {
                    setSubmitting(false);
                  }
                }}
                className="rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] cursor-pointer"
              >
                Sign Out
              </button>
            </div>
          </>
        ) : !caps.available ? (
          <div className="rounded-xl border border-[var(--accent-warning-border)] bg-[var(--accent-warning-soft)] p-4 text-xs leading-relaxed text-[var(--text-primary)]">
            Cloud authentication is only reachable when hosted on <strong>www.pawelpiela.com</strong>{' '}
            (or a Netlify Deploy Preview). Your progress is currently saved locally in this browser.
          </div>
        ) : (
          <>
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              Sign in once with your PAWEL-DOS account to save CruxLab progress in the cloud and
              share training load &amp; fatigue handoffs with Fieldwork and BiegaTak.
            </p>

            {caps.providers.length > 0 && mode === 'signin' && (
              <div className="flex flex-wrap gap-2">
                {caps.providers.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => cloudSync.oauthLogin(p)}
                    className="flex-1 rounded-xl border border-[var(--border-strong)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs font-semibold hover:bg-[var(--bg-surface-hover)] cursor-pointer"
                  >
                    Continue with {p.charAt(0).toUpperCase() + p.slice(1)}
                  </button>
                ))}
              </div>
            )}

            {mode !== 'invite' && mode !== 'recovery' && (
              <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5 w-full">
                <button
                  type="button"
                  onClick={() => {
                    setMode('signin');
                    setNotice(null);
                  }}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                    mode === 'signin'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Sign In
                </button>
                {!caps.disableSignup && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('signup');
                      setNotice(null);
                    }}
                    className={`flex-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                      mode === 'signup'
                        ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                        : 'text-[var(--text-secondary)]'
                    }`}
                  >
                    Register
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setMode('forgot');
                    setNotice(null);
                  }}
                  className={`flex-1 rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                    mode === 'forgot'
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  Reset
                </button>
              </div>
            )}

            <form onSubmit={handleSubmit} method="post" action="/cruxlab/login" className="space-y-3">
              {mode === 'recovery' && (
                <input
                  type="email"
                  name="username"
                  autoComplete="username"
                  value={email}
                  readOnly
                  hidden
                />
              )}
              {mode !== 'invite' && mode !== 'recovery' && (
                <div className="space-y-1">
                  <label htmlFor={emailId} className="block text-xs font-medium text-[var(--text-secondary)]">
                    Email
                  </label>
                  <input
                    id={emailId}
                    name="username"
                    type="email"
                    required
                    autoFocus
                    autoComplete="username"
                    spellCheck={false}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="climber@example.com"
                    className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                  />
                </div>
              )}

              {mode !== 'forgot' && (
                <div className="space-y-1">
                  <label htmlFor={passwordId} className="block text-xs font-medium text-[var(--text-secondary)]">
                    {mode === 'invite' || mode === 'recovery' ? 'New Password' : 'Password'}
                  </label>
                  <div className="flex gap-2">
                    <input
                      id={passwordId}
                      name="password"
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={mode === 'signin' ? 1 : 8}
                      autoFocus={mode === 'invite' || mode === 'recovery'}
                      autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={mode === 'signin' ? 'Enter password' : 'At least 8 characters'}
                      className="flex-1 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-sm text-[var(--text-primary)] outline-none focus:border-[var(--accent-lead)]"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-elevated)] px-3 py-2 text-xs font-mono-telemetry text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                    >
                      {showPassword ? 'HIDE' : 'SHOW'}
                    </button>
                  </div>
                </div>
              )}

              {notice && (
                <div
                  role={notice.kind === 'error' ? 'alert' : 'status'}
                  className={`flex items-start gap-2 rounded-xl border px-3 py-2.5 text-xs ${
                    notice.kind === 'error'
                      ? 'border-[var(--accent-risk-border)] bg-[var(--accent-risk-soft)] text-[var(--accent-risk)]'
                      : 'border-[var(--accent-optimal-border)] bg-[var(--accent-optimal-soft)] text-[var(--accent-optimal)]'
                  }`}
                >
                  {notice.kind === 'error' ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <span>{notice.text}</span>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => dialogRef.current?.close()}
                  className="rounded-xl border border-[var(--border-subtle)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent-lead)] px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-60"
                >
                  {submitting && <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}
                  {mode === 'invite'
                    ? 'Activate Account'
                    : mode === 'recovery'
                      ? 'Update Password'
                      : mode === 'forgot'
                        ? 'Send Reset Link'
                        : mode === 'signup'
                          ? 'Create Account'
                          : 'Sign In'}
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </dialog>
  );
}
