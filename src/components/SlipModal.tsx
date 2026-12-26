import React, {useRef, useState} from 'react';
import {Copy, Languages, MessageCircle, PenTool, Printer, Send, Share2, Trash2} from 'lucide-react';
import {formatDualDate} from '../lib/bsDate';
import {buildSmsUrl, buildWhatsAppUrl} from '../lib/comms';
import {formatCurrency, formatTimestamp} from '../lib/format';
import {MOVEMENT_LABELS, SlipData} from '../types';
import {ModalShell, QRCodeCanvas} from './UI';

interface SlipModalProps {
  slip: SlipData | null;
  onClose: () => void;
  onNotify: (title: string, detail?: string) => void;
  onOpenLabel?: (assetId: string) => void;
}

const SLIP_I18N = {
  en: {
    from: 'From Location',
    to: 'To Location',
    custodian: 'Custodian / Customer',
    loggedBy: 'Logged By',
    subtotal: 'Subtotal',
    grandTotal: 'Grand Total',
    handedBy: 'Handed Over By (Signature)',
    receivedBy: 'Received By (Signature)',
    print: 'Print Slip',
    signTitle: 'Customer / Receiver Digital Signature',
    clear: 'Clear',
  },
  ne: {
    from: 'स्थान बाट',
    to: 'स्थान सम्म',
    custodian: 'जिम्मेवार / ग्राहक',
    loggedBy: 'दर्ता गर्ने',
    subtotal: 'उप-जम्मा',
    grandTotal: 'कुल जम्मा',
    handedBy: 'हस्तान्तरण गर्ने (हस्ताक्षर)',
    receivedBy: 'बुझिलिने (हस्ताक्षर)',
    print: 'प्रिन्ट गर्नुहोस्',
    signTitle: 'ग्राहक / प्राप्तकर्ता डिजिटल हस्ताक्षर',
    clear: 'मेटाउनुहोस्',
  },
} as const;

export const SlipModal: React.FC<SlipModalProps> = ({slip, onClose, onNotify, onOpenLabel}) => {
  const [lang, setLang] = useState<'en' | 'ne'>(() => {
    try {
      return localStorage.getItem('tagledger_print_lang') === 'ne' ? 'ne' : 'en';
    } catch {
      return 'en';
    }
  });
  const [showPad, setShowPad] = useState(false);
  const [sigUrl, setSigUrl] = useState<string>('');
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);

  if (!slip) return null;

  const t = SLIP_I18N[lang];
  const toggleLang = () => {
    const next = lang === 'en' ? 'ne' : 'en';
    setLang(next);
    try {
      localStorage.setItem('tagledger_print_lang', next);
    } catch {
      // ignore
    }
  };

  const getPos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
      y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
    };
  };

  const startDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    drawingRef.current = true;
    const p = getPos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.strokeStyle = '#0f172a';
  };

  const moveDraw = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const p = getPos(e);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
  };

  const endDraw = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (canvasRef.current) {
      setSigUrl(canvasRef.current.toDataURL('image/png'));
    }
  };

  const clearSig = () => {
    const ctx = canvasRef.current?.getContext('2d');
    if (ctx && canvasRef.current) {
      ctx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
    }
    setSigUrl('');
  };

  const typeMeta = MOVEMENT_LABELS[slip.type];
  const hasRates = slip.items.some((i) => typeof i.unitRate === 'number');
  const currency = slip.currency || 'NPR';
  const plainText = [
    `${slip.entityName || 'TagLedger'} ${typeMeta.label} Slip${slip.isDuplicate ? ' (DUPLICATE COPY)' : ''}`,
    slip.entityVatPan ? `VAT/PAN: ${slip.entityVatPan}` : '',
    `Reference: ${slip.referenceNo}`,
    `Date: ${formatTimestamp(slip.createdAtIso)} (${formatDualDate(slip.createdAtIso)})`,
    `Route: ${slip.fromLocationName || 'External'} -> ${slip.toLocationName || '—'}`,
    slip.custodianName ? `Custodian: ${slip.custodianName}` : '',
    slip.subscriberId ? `Subscriber PPPoE: ${slip.subscriberId}` : '',
    slip.subscriberPhone ? `Phone: ${slip.subscriberPhone}` : '',
    slip.macAddress ? `MAC: ${slip.macAddress}` : '',
    slip.gponSn ? `GPON SN: ${slip.gponSn}` : '',
    slip.warrantyEnd ? `Warranty End: ${slip.warrantyEnd}` : '',
    slip.expectedReturnDate ? `Expected Return: ${slip.expectedReturnDate}` : '',
    `Processed By: ${slip.actorName}`,
    '',
    'Items:',
    ...slip.items.map(
      (i) =>
        `- ${i.assetTag} | ${i.name}${i.serialNumber ? ` (S/N: ${i.serialNumber})` : ''} | Qty ${i.quantityDelta >= 0 ? '+' : ''}${i.quantityDelta}${typeof i.unitRate === 'number' ? ` @ ${formatCurrency(i.unitRate, currency)}` : ''}`
    ),
    typeof slip.subtotal === 'number' ? `\nSubtotal: ${formatCurrency(slip.subtotal, currency)}` : '',
    typeof slip.vatRate === 'number' && slip.vatRate > 0 ? `VAT (${slip.vatRate}%): ${formatCurrency((slip.totalAmount || 0) - (slip.subtotal || 0), currency)}` : '',
    typeof slip.totalAmount === 'number' ? `Grand Total: ${formatCurrency(slip.totalAmount, currency)}` : '',
    slip.paymentSplits && slip.paymentSplits.length > 0
      ? `Payments: ${slip.paymentSplits.map((p) => `${p.method.toUpperCase()} ${formatCurrency(p.amount, currency)}`).join(', ')}`
      : '',
    slip.warrantyLookupUrl ? `Verify Warranty: ${slip.warrantyLookupUrl}` : '',
    slip.notes ? `\nNotes: ${slip.notes}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(plainText);
      onNotify('Slip copied to clipboard', slip.referenceNo);
    } catch {
      onNotify('Could not copy automatically');
    }
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({title: `${typeMeta.short} ${slip.referenceNo}`, text: plainText});
        return;
      } catch {
        // Fallback to copy
      }
    }
    await handleCopy();
  };

  return (
    <ModalShell
      title={`${typeMeta.label} Slip`}
      subtitle={`Reference ${slip.referenceNo}`}
      onClose={onClose}
      wide
    >
      <div className="print-surface relative overflow-hidden bg-surface border border-line rounded-lg p-6">
        {slip.isDuplicate && (
          <div className="pointer-events-none select-none absolute top-5 right-24 border-2 border-alert/60 text-alert font-mono text-[11px] font-bold tracking-widest px-2.5 py-0.5 uppercase rotate-[-6deg] bg-alert/5">
            Duplicate Copy
          </div>
        )}
        <div className="flex items-start justify-between gap-4 pb-5 border-b border-line">
          <div>
            <p className="font-display text-lg font-bold text-ink tracking-tight">
              {slip.entityName || 'TagLedger'}
            </p>
            {(slip.entityVatPan || slip.entityAddress || slip.entityPhone) && (
              <p className="font-mono text-[11px] text-ink-subtle mt-0.5">
                {[
                  slip.entityVatPan ? `VAT/PAN: ${slip.entityVatPan}` : '',
                  slip.entityAddress || '',
                  slip.entityPhone || '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            )}
            <p className={`text-xs font-medium mt-0.5 ${typeMeta.colorClass}`}>{typeMeta.label}</p>
            <p className="font-mono text-sm font-semibold text-ink mt-2 tabular-nums">
              {slip.referenceNo}
            </p>
            <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
              {formatTimestamp(slip.createdAtIso)}
            </p>
            <p className="font-mono text-[11px] text-ink-subtle mt-0.5 tabular-nums">
              {formatDualDate(slip.createdAtIso)}
            </p>
          </div>
          <div className="p-2 border border-line rounded-md bg-white shrink-0">
            <QRCodeCanvas value={`TLG-SLIP:${slip.referenceNo}`} size={76} />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-4 border-b border-line text-xs">
          <div>
            <span className="text-ink-subtle block">{t.from}</span>
            <span className="text-sm font-medium text-ink">{slip.fromLocationName || 'External / Receiving'}</span>
          </div>
          <div>
            <span className="text-ink-subtle block">{t.to}</span>
            <span className="text-sm font-medium text-ink">{slip.toLocationName || '—'}</span>
          </div>
          <div>
            <span className="text-ink-subtle block">{t.custodian}</span>
            <span className="text-sm font-medium text-ink">{slip.custodianName || 'Depot Stock'}</span>
          </div>
          <div>
            <span className="text-ink-subtle block">Logged By</span>
            <span className="text-sm font-medium text-ink">{slip.actorName}</span>
          </div>
          {(slip.subscriberId || slip.subscriberPhone) && (
            <div>
              <span className="text-ink-subtle block">Subscriber / Contact</span>
              <span className="font-mono text-sm font-medium text-ink">
                {[slip.subscriberId, slip.subscriberPhone].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
          {(slip.macAddress || slip.gponSn) && (
            <div>
              <span className="text-ink-subtle block">MAC / GPON SN</span>
              <span className="font-mono text-sm font-medium text-ink">
                {[slip.macAddress, slip.gponSn].filter(Boolean).join(' · ')}
              </span>
            </div>
          )}
          {slip.warrantyEnd && (
            <div>
              <span className="text-ink-subtle block">Warranty Valid Until</span>
              <span className="font-mono text-sm font-semibold text-nominal">{slip.warrantyEnd}</span>
            </div>
          )}
          {slip.expectedReturnDate && (
            <div>
              <span className="text-ink-subtle block">Expected Loaner Return Date</span>
              <span className="font-mono text-sm font-semibold text-caution">{slip.expectedReturnDate}</span>
            </div>
          )}
        </div>

        <div className="py-4 overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-line text-ink-subtle">
                <th className="py-2 pr-3 font-medium">Asset Tag</th>
                <th className="py-2 px-3 font-medium">Item</th>
                <th className="py-2 px-3 font-medium">Serial / Lot</th>
                <th className="py-2 px-3 text-right font-medium">Qty</th>
                {hasRates && <th className="py-2 pl-3 text-right font-medium">Rate</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {slip.items.map((item, idx) => (
                <tr key={`${item.assetTag}-${idx}`}>
                  <td className="py-2.5 pr-3 font-mono font-medium text-ink whitespace-nowrap">
                    {item.assetTag}
                  </td>
                  <td className="py-2.5 px-3 text-ink">{item.name}</td>
                  <td className="py-2.5 px-3 font-mono text-ink-muted whitespace-nowrap">
                    {item.serialNumber || '—'}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-right text-ink tabular-nums whitespace-nowrap">
                    {item.quantityDelta > 0 ? `+${item.quantityDelta}` : item.quantityDelta}
                  </td>
                  {hasRates && (
                    <td className="py-2.5 pl-3 font-mono text-right text-ink tabular-nums whitespace-nowrap">
                      {typeof item.unitRate === 'number' ? formatCurrency(item.unitRate, currency) : '—'}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {typeof slip.totalAmount === 'number' && (
          <div className="pt-3 border-t border-line flex flex-col items-end gap-1 text-xs font-mono tabular-nums">
            {typeof slip.subtotal === 'number' && (
              <div className="flex items-center gap-6 text-ink-muted">
                <span>Subtotal</span>
                <span>{formatCurrency(slip.subtotal, currency)}</span>
              </div>
            )}
            {typeof slip.vatRate === 'number' && slip.vatRate > 0 && (
              <div className="flex items-center gap-6 text-ink-muted">
                <span>VAT ({slip.vatRate}%)</span>
                <span>{formatCurrency((slip.totalAmount || 0) - (slip.subtotal || 0), currency)}</span>
              </div>
            )}
            <div className="flex items-center gap-6 text-sm font-bold text-ink pt-1 border-t border-line">
              <span>Grand Total</span>
              <span>{formatCurrency(slip.totalAmount, currency)}</span>
            </div>
            {slip.paymentSplits && slip.paymentSplits.length > 0 && (
              <div className="mt-2 pt-2 border-t border-dashed border-line w-full max-w-xs space-y-0.5">
                {slip.paymentSplits.map((sp, i) => (
                  <div key={`${sp.method}-${i}`} className="flex items-center justify-between text-[11px] text-ink-muted">
                    <span className="uppercase">{sp.method}</span>
                    <span>{formatCurrency(sp.amount, currency)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {slip.warrantyLookupUrl && (
          <div className="pt-3 mt-3 border-t border-line flex items-center gap-3">
            <div className="p-1.5 border border-line rounded-md bg-white shrink-0">
              <QRCodeCanvas value={slip.warrantyLookupUrl} size={56} />
            </div>
            <div className="min-w-0">
              <p className="text-[11px] font-semibold text-ink">Customer Self-Service Warranty Check</p>
              <p className="text-[11px] text-ink-muted">Scan QR anytime to verify warranty status.</p>
              <p className="font-mono text-[10px] text-accent truncate mt-0.5">{slip.warrantyLookupUrl}</p>
            </div>
          </div>
        )}

        {slip.notes && (
          <div className="pt-3 border-t border-line text-xs mt-3">
            <span className="text-ink-subtle">Notes: </span>
            <span className="text-ink-muted">{slip.notes}</span>
          </div>
        )}

        {slip.photoEvidenceUrl && (
          <div className="pt-3 border-t border-line mt-3">
            <span className="text-xs text-ink-subtle block mb-1.5">Handover / Condition Photo Evidence</span>
            <img
              src={slip.photoEvidenceUrl}
              alt="Handover evidence"
              className="max-h-44 rounded-lg border border-line object-cover"
            />
          </div>
        )}

        <div className="grid grid-cols-2 gap-8 pt-10 mt-6 border-t border-line text-xs text-ink-subtle">
          <div>
            <div className="border-b border-line-strong pb-6 mb-1.5" />
            <span>{t.handedBy}</span>
          </div>
          <div>
            <div className="border-b border-line-strong min-h-[44px] mb-1.5 flex items-end">
              {(sigUrl || slip.signatureDataUrl) && (
                <img
                  src={sigUrl || slip.signatureDataUrl}
                  alt="Receiver signature"
                  className="max-h-12 object-contain"
                />
              )}
            </div>
            <span>{t.receivedBy}</span>
          </div>
        </div>
      </div>

      {showPad && (
        <div className="mt-3 p-3 bg-surface-subtle border border-line rounded-lg space-y-2 no-print">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-ink">{t.signTitle}</span>
            <button type="button" onClick={clearSig} className="inline-flex items-center gap-1 text-ink-muted hover:text-alert">
              <Trash2 className="w-3.5 h-3.5" /> {t.clear}
            </button>
          </div>
          <canvas
            ref={canvasRef}
            width={520}
            height={140}
            onPointerDown={startDraw}
            onPointerMove={moveDraw}
            onPointerUp={endDraw}
            onPointerLeave={endDraw}
            className="w-full h-32 bg-white border border-line-strong rounded-md touch-none cursor-crosshair"
          />
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 mt-4 no-print">
        {slip.assetId && onOpenLabel && (
          <button
            type="button"
            onClick={() => onOpenLabel(slip.assetId!)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg transition-colors"
          >
            <Printer className="w-3.5 h-3.5" />
            Print QR Label
          </button>
        )}
        <button
          type="button"
          onClick={toggleLang}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg transition-colors"
        >
          <Languages className="w-3.5 h-3.5" />
          {lang === 'en' ? 'EN / नेपाली' : 'नेपाली / EN'}
        </button>
        <button
          type="button"
          onClick={() => setShowPad((p) => !p)}
          className={`inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border rounded-lg transition-colors ${
            showPad ? 'bg-ink text-white border-ink' : 'border-line bg-surface hover:bg-surface-subtle text-ink'
          }`}
        >
          <PenTool className="w-3.5 h-3.5" />
          Sign
        </button>
        <a
          href={buildWhatsAppUrl(slip.subscriberPhone, plainText)}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-nominal/40 bg-nominal/10 text-nominal rounded-lg hover:opacity-90 transition-opacity"
        >
          <MessageCircle className="w-3.5 h-3.5" />
          WhatsApp
        </a>
        <a
          href={buildSmsUrl(slip.subscriberPhone, plainText)}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg transition-colors"
        >
          <Send className="w-3.5 h-3.5" />
          SMS
        </a>
        <button
          onClick={() => void handleCopy()}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg transition-colors"
        >
          <Copy className="w-3.5 h-3.5" />
          Copy
        </button>
        <button
          onClick={() => void handleShare()}
          className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg transition-colors"
        >
          <Share2 className="w-3.5 h-3.5" />
          Share
        </button>
        <button
          onClick={() => window.print()}
          className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white hover:bg-accent-hover rounded-lg transition-colors"
        >
          <Printer className="w-3.5 h-3.5" />
          {t.print}
        </button>
      </div>
    </ModalShell>
  );
};
