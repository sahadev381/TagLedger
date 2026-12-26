import React, {useState} from 'react';
import {ArrowRight, KeyRound, Loader2, QrCode, ShieldCheck, UserPlus, WifiOff, Printer} from 'lucide-react';
import {useAuth} from '../contexts/AuthContext';
import {PWAInstallButton} from './UI';

const HERO_IMAGE = '/src/assets/images/hardware_staging_hero_1797610656797.jpg';

export const AuthGate: React.FC = () => {
  const {signIn, register, authError} = useAuth();
  const [mode, setMode] = useState<'signin' | 'register'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    try {
      if (mode === 'register') await register(email.trim(), password, displayName.trim());
      else await signIn(email.trim(), password);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      <header className="w-full max-w-[1380px] mx-auto px-6 py-4 flex items-center justify-between gap-8 border-b border-line">
        <span className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0">
          TagLedger
        </span>
        <div className="flex items-center gap-3 shrink-0">
          <PWAInstallButton />
          <a
            href="#auth-form"
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-accent text-white rounded-lg hover:bg-accent-hover transition-colors whitespace-nowrap shrink-0"
          >
            Sign In
            <ArrowRight className="w-4 h-4" />
          </a>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1380px] mx-auto px-6 py-10 lg:py-16 flex flex-col justify-center">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-stretch">
          <div className="lg:col-span-6 flex flex-col justify-center py-2">
            <p className="text-xs font-medium text-ink-muted mb-3">
              IT Asset Tracking · QR Labels · Local SQLite Sync
            </p>
            <h1 className="text-[clamp(2.15rem,4vw,3.4rem)] font-bold leading-[1.06] tracking-tight text-ink max-w-xl">
              Track every IT asset from receiving bench to desk.
            </h1>
            <p className="text-base text-ink-muted leading-relaxed mt-5 max-w-lg">
              Scan hardware QR tags with your phone camera or quick-tap simulator, log check-outs and depot transfers even offline, print thermal asset labels, and keep pricing and approvals isolated in the admin portal.
            </p>

            <form id="auth-form" onSubmit={onSubmit} className="mt-8 max-w-md w-full">
              <div className="flex rounded-lg border border-line overflow-hidden mb-4">
                <button
                  type="button"
                  onClick={() => setMode('signin')}
                  className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                    mode === 'signin' ? 'bg-accent text-white' : 'bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  Sign in
                </button>
                <button
                  type="button"
                  onClick={() => setMode('register')}
                  className={`flex-1 px-4 py-2 text-sm font-medium transition-colors ${
                    mode === 'register' ? 'bg-accent text-white' : 'bg-surface text-ink-muted hover:text-ink'
                  }`}
                >
                  Create account
                </button>
              </div>

              <div className="space-y-3">
                {mode === 'register' && (
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Your name"
                    maxLength={100}
                    className="w-full px-3.5 py-2.5 min-h-[44px] text-sm bg-surface border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/40"
                  />
                )}
                <input
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  type="email"
                  autoComplete="email"
                  required
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm bg-surface border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
                <input
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password (min 6 characters)"
                  type="password"
                  autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
                  required
                  minLength={6}
                  className="w-full px-3.5 py-2.5 min-h-[44px] text-sm bg-surface border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/40"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="mt-4 inline-flex items-center justify-center gap-2.5 w-full px-6 py-3 min-h-[48px] text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover transition-colors disabled:opacity-60"
              >
                {busy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : mode === 'register' ? (
                  <UserPlus className="w-4 h-4" />
                ) : (
                  <KeyRound className="w-4 h-4" />
                )}
                {busy ? 'Please wait…' : mode === 'register' ? 'Create account' : 'Sign in'}
                {!busy && <ArrowRight className="w-4 h-4" />}
              </button>
              <p className="text-xs text-ink-subtle mt-3">
                {mode === 'register'
                  ? 'The first account created becomes the workspace admin.'
                  : 'Accounts are stored locally in SQLite on your server.'}
              </p>
            </form>

            {authError && (
              <div className="mt-5 p-3.5 rounded-lg border border-alert/30 bg-alert/5 text-sm text-alert max-w-lg">
                {authError}
              </div>
            )}

            <div className="mt-10 pt-8 border-t border-line grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <QrCode className="w-4 h-4 text-accent mb-2" />
                <h2 className="text-sm font-semibold text-ink">Camera & Batch Scan</h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Lookup, unknown-code onboarding, and batch receiving or audits.
                </p>
              </div>
              <div>
                <WifiOff className="w-4 h-4 text-caution mb-2" />
                <h2 className="text-sm font-semibold text-ink">Offline Queue Sync</h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Queue movements in server closets and replay once reconnected.
                </p>
              </div>
              <div>
                <Printer className="w-4 h-4 text-nominal mb-2" />
                <h2 className="text-sm font-semibold text-ink">Thermal Labels & Slips</h2>
                <p className="text-xs text-ink-muted mt-1 leading-relaxed">
                  Print scannable QR stickers and numbered handover receipts.
                </p>
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 flex">
            <div className="relative w-full min-h-[300px] lg:min-h-[460px] rounded-xl overflow-hidden border border-line bg-surface-subtle">
              <img
                src={HERO_IMAGE}
                alt="Enterprise IT hardware staging shelves with QR-tagged laptops, monitors, and coiled cables"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-ink/85 via-ink/45 to-transparent p-6">
                <div className="flex items-center gap-2 text-white text-xs font-medium mb-1">
                  <ShieldCheck className="w-4 h-4 text-white/90" />
                  Zero-trust role separation
                </div>
                <p className="text-sm text-white/85 max-w-md">
                  Staff see scanning and custody tools. Unit costs, purchase orders, adjustments, and approvals stay locked to verified admins.
                </p>
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
};
