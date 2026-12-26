import React, {useEffect, useRef, useState} from 'react';
import QRCode from 'qrcode';
import {AlertCircle, CheckCircle2, Download, Info, X} from 'lucide-react';
import {usePWAInstall} from '../hooks/usePWAInstall';
import {AssetStatus, STATUS_META, ToastMessage} from '../types';

export const StatusLabel: React.FC<{status: AssetStatus; compact?: boolean}> = ({status, compact}) => {
  const meta = STATUS_META[status] || STATUS_META.available;
  return (
    <span
      className={`inline-flex items-center gap-1.5 font-medium whitespace-nowrap shrink-0 ${
        compact ? 'text-xs' : 'text-xs'
      } ${meta.textClass}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${meta.dotClass}`} aria-hidden="true" />
      {meta.label}
    </span>
  );
};

export const QRCodeCanvas: React.FC<{
  value: string;
  size?: number;
  className?: string;
}> = ({value, size = 128, className = ''}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !value) return;
    void QRCode.toCanvas(canvas, value, {
      width: size,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#0F172A',
        light: '#FFFFFF',
      },
    });
  }, [value, size]);

  return (
    <canvas
      ref={canvasRef}
      width={size}
      height={size}
      aria-label={`QR code for ${value}`}
      className={`block ${className}`}
    />
  );
};

export const PWAInstallButton: React.FC<{compact?: boolean}> = ({compact}) => {
  const {isInstallable, isInstalled, isIOS, isSecure, install} = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        onClick={() => void install()}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink bg-surface-subtle hover:bg-line/70 border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        title="Install TagLedger App"
      >
        <Download className="w-3.5 h-3.5" />
        {!compact && <span>Install App</span>}
      </button>
    );
  }

  return (
    <>
      <button
        onClick={() => setShowGuide(true)}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-ink bg-surface-subtle hover:bg-line/70 border border-line rounded-lg transition-colors whitespace-nowrap shrink-0 min-h-[36px]"
        title="How to install TagLedger"
      >
        <Download className="w-3.5 h-3.5" />
        {!compact && <span>Install</span>}
      </button>
      {showGuide && (
        <ModalShell
          title={isIOS ? 'Install TagLedger on iPhone / iPad' : 'Install TagLedger'}
          onClose={() => setShowGuide(false)}
        >
          {!isSecure && (
            <div className="mb-4 p-3 rounded-lg border border-caution/40 bg-caution/10 text-xs text-ink leading-relaxed">
              Phones need <strong>HTTPS</strong> for app install and camera access. On the server run{' '}
              <code className="font-mono">npm run cert</code>, restart, then open{' '}
              <code className="font-mono">https://&lt;LAN-IP&gt;:3003</code> and trust the certificate once
              (Android: Settings → Security → CA certificate; iOS: install profile + Certificate Trust Settings).
            </div>
          )}
          {isIOS ? (
            <ol className="space-y-3 text-sm text-ink-muted list-decimal list-inside">
              <li>
                Open the app in <strong className="text-ink">Safari</strong>.
              </li>
              <li>
                Tap the <strong className="text-ink">Share</strong> icon.
              </li>
              <li>
                Scroll down and select <strong className="text-ink">Add to Home Screen</strong>.
              </li>
              <li>
                Launch <strong className="text-ink">TagLedger</strong> from the home screen.
              </li>
            </ol>
          ) : (
            <ol className="space-y-3 text-sm text-ink-muted list-decimal list-inside">
              <li>
                Open the app in <strong className="text-ink">Chrome</strong>.
              </li>
              <li>
                Tap the <strong className="text-ink">⋮ menu</strong> →{' '}
                <strong className="text-ink">Install app</strong> (or Add to Home screen).
              </li>
              <li>
                If the option is missing, make sure the page is <strong className="text-ink">HTTPS</strong> and the
                certificate is trusted.
              </li>
            </ol>
          )}
          <button
            onClick={() => setShowGuide(false)}
            className="mt-6 w-full py-2.5 text-sm font-medium bg-ink text-white rounded-lg hover:bg-ink/90 transition-colors"
          >
            Got it
          </button>
        </ModalShell>
      )}
    </>
  );
};

export const ModalShell: React.FC<{
  title: string;
  subtitle?: string;
  onClose: () => void;
  wide?: boolean;
  children: React.ReactNode;
}> = ({title, subtitle, onClose, wide, children}) => {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="print-root fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-ink/45 backdrop-blur-[2px] sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className={`w-full ${
          wide ? 'sm:max-w-2xl' : 'sm:max-w-lg'
        } bg-surface border border-line rounded-t-2xl sm:rounded-xl max-h-[92vh] flex flex-col overflow-hidden`}
      >
        <div className="sm:hidden w-10 h-1 bg-line-strong rounded-full mx-auto mt-2.5 mb-1 shrink-0" />
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-line shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-ink truncate">{title}</h2>
            {subtitle && <p className="text-xs text-ink-muted mt-0.5 truncate">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            aria-label="Close dialog"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center text-ink-muted hover:text-ink hover:bg-surface-subtle rounded-lg transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto flex-1">{children}</div>
      </div>
    </div>
  );
};

export const ToastContainer: React.FC<{
  toasts: ToastMessage[];
  onDismiss: (id: string) => void;
}> = ({toasts, onDismiss}) => {
  if (toasts.length === 0) return null;
  return (
    <div className="fixed bottom-20 lg:bottom-5 right-4 z-[60] flex flex-col gap-2 max-w-sm w-[calc(100vw-2rem)] pointer-events-none no-print">
      {toasts.map((t) => {
        const Icon =
          t.tone === 'success'
            ? CheckCircle2
            : t.tone === 'error'
            ? AlertCircle
            : Info;
        const toneColor =
          t.tone === 'success'
            ? 'text-nominal'
            : t.tone === 'error'
            ? 'text-alert'
            : t.tone === 'warning'
            ? 'text-caution'
            : 'text-accent';
        return (
          <div
            key={t.id}
            className="pointer-events-auto flex items-start gap-3 bg-surface border border-line rounded-lg px-4 py-3 shadow-sm"
          >
            <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${toneColor}`} />
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-ink">{t.title}</p>
              {t.detail && <p className="text-xs text-ink-muted mt-0.5">{t.detail}</p>}
            </div>
            <button
              onClick={() => onDismiss(t.id)}
              aria-label="Dismiss notification"
              className="text-ink-subtle hover:text-ink p-0.5"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};

export const EmptyState: React.FC<{
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({icon, title, description, action}) => (
  <div className="flex flex-col items-center justify-center text-center py-14 px-6 border border-dashed border-line-strong rounded-xl bg-surface">
    <div className="w-11 h-11 rounded-lg bg-surface-subtle text-ink-muted flex items-center justify-center mb-3">
      {icon}
    </div>
    <h3 className="text-base font-semibold text-ink">{title}</h3>
    <p className="text-sm text-ink-muted mt-1 max-w-md">{description}</p>
    {action && <div className="mt-5">{action}</div>}
  </div>
);
