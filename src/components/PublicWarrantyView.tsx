import {useEffect, useState} from 'react';
import {doc, getDoc} from '../lib/localdb';
import {CheckCircle2, ShieldAlert, ShieldCheck, Search, ArrowLeft} from 'lucide-react';
import {db} from '../lib/firebase';
import {getWarrantyState} from '../lib/format';
import {PublicWarrantyRecord, STATUS_META} from '../types';

interface PublicWarrantyViewProps {
  initialCode: string;
}

export function PublicWarrantyView({initialCode}: PublicWarrantyViewProps) {
  const [codeInput, setCodeInput] = useState(initialCode.trim().toUpperCase());
  const [loading, setLoading] = useState(Boolean(initialCode.trim()));
  const [record, setRecord] = useState<PublicWarrantyRecord | null>(null);
  const [error, setError] = useState('');

  const lookupCode = async (rawCode: string) => {
    const clean = rawCode.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
    if (!clean) return;
    setLoading(true);
    setError('');
    setRecord(null);
    try {
      const snap = await getDoc(doc(db, 'public_warranty', clean));
      if (!snap.exists()) {
        setError('No warranty record found for this tag. Please check the QR sticker or contact the store.');
      } else {
        setRecord(snap.data() as PublicWarrantyRecord);
      }
    } catch {
      setError('Unable to verify warranty right now. Please try again in a moment.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (initialCode.trim()) {
      void lookupCode(initialCode);
    }
  }, [initialCode]);

  const warrantyState = record ? getWarrantyState(record.warrantyEnd) : null;
  const statusMeta = record ? STATUS_META[record.status] : null;

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface border border-line rounded-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-line bg-surface-subtle flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <ShieldCheck className="w-5 h-5 text-accent" />
            <div>
              <h1 className="text-sm font-semibold tracking-tight text-ink">Warranty Verification</h1>
              <p className="text-[11px] text-ink-subtle">Public read-only serial &amp; coverage check</p>
            </div>
          </div>
          <a
            href={window.location.pathname}
            className="inline-flex items-center gap-1 text-xs font-medium text-accent hover:underline"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            App
          </a>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void lookupCode(codeInput);
          }}
          className="p-5 border-b border-line"
        >
          <label className="block text-[11px] font-medium uppercase tracking-wider text-ink-subtle mb-1.5">
            Asset Tag / Warranty Code
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder="e.g. ONT-2026-001"
              className="flex-1 h-10 px-3 bg-canvas border border-line rounded-sm font-mono text-sm focus:outline-none focus:border-accent"
            />
            <button
              type="submit"
              disabled={loading || !codeInput.trim()}
              className="h-10 px-4 bg-ink text-white text-xs font-medium rounded-sm inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Search className="w-3.5 h-3.5" />
              Check
            </button>
          </div>
        </form>

        <div className="p-5">
          {loading && (
            <div className="py-8 text-center text-xs text-ink-subtle">Checking warranty ledger…</div>
          )}

          {!loading && error && (
            <div className="p-3.5 border border-alert/30 bg-alert/5 rounded-sm flex items-start gap-2.5 text-xs text-alert">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {!loading && record && warrantyState && (
            <div className="space-y-4">
              <div
                className={`p-3.5 rounded-sm border flex items-center gap-3 ${
                  warrantyState.tone === 'nominal'
                    ? 'border-nominal/30 bg-nominal/5 text-nominal'
                    : warrantyState.tone === 'caution'
                    ? 'border-caution/30 bg-caution/5 text-caution'
                    : 'border-alert/30 bg-alert/5 text-alert'
                }`}
              >
                {warrantyState.tone === 'nominal' ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0" />
                ) : (
                  <ShieldAlert className="w-5 h-5 shrink-0" />
                )}
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide">
                    {warrantyState.tone === 'nominal'
                      ? 'Warranty Active'
                      : warrantyState.tone === 'caution'
                      ? 'Expiring Soon'
                      : warrantyState.tone === 'alert'
                      ? 'Warranty Expired'
                      : 'No Warranty Date Recorded'}
                  </div>
                  <div className="text-xs font-mono mt-0.5">{warrantyState.label}</div>
                </div>
              </div>

              <dl className="divide-y divide-line border border-line rounded-sm text-xs">
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-ink-subtle">Product</dt>
                  <dd className="font-medium text-ink text-right">{record.name}</dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-ink-subtle">Asset Tag</dt>
                  <dd className="font-mono font-semibold text-ink">{record.assetTag}</dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-ink-subtle">Serial (Masked)</dt>
                  <dd className="font-mono text-ink">{record.serialMasked || '—'}</dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-ink-subtle">Record Status</dt>
                  <dd className={`font-medium ${statusMeta?.textClass || 'text-ink'}`}>
                    {statusMeta?.label || record.status}
                  </dd>
                </div>
                <div className="px-3.5 py-2.5 flex justify-between gap-4">
                  <dt className="text-ink-subtle">Issued By</dt>
                  <dd className="text-ink text-right">{record.entityName || 'TagLedger'}</dd>
                </div>
              </dl>
            </div>
          )}

          {!loading && !error && !record && (
            <p className="text-xs text-ink-subtle text-center py-6">
              Scan the warranty QR code on your receipt or enter the asset tag above to verify coverage status.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
