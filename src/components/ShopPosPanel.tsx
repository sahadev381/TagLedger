import {localDateIso} from '../lib/format';
import {useMemo, useState} from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  CheckCircle2,
  Cpu,
  Printer,
  QrCode,
  Receipt,
  Tag,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  ActorInfo,
  createCashbookEntry,
  createCreditEntry,
  createLayawayBooking,
  createPromoCoupon,
  deleteLayawayBooking,
  deletePromoCoupon,
  logAssetMovement,
  publishPublicWarranty,
  togglePromoCoupon,
  updateLayawayBooking,
} from '../lib/inventoryService';
import {addDaysIso, formatCurrency, formatTimestamp} from '../lib/format';
import {nextDocNumber} from '../lib/localdb';
import {
  AssetFinancialRecord,
  AssetRecord,
  CurrencyCode,
  LayawayBookingRecord,
  MovementRecord,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  PaymentSplitItem,
  PromoCouponRecord,
  SlipData,
  TaxEntityRecord,
  ToastMessage,
} from '../types';
import {EmptyState, QRCodeCanvas} from './UI';

type ShopSubTab = 'pos' | 'warranty_qr' | 'promos' | 'pc_compat' | 'layaway' | 'reprint';

interface ShopPosPanelProps {
  assets: AssetRecord[];
  movements: MovementRecord[];
  financialsMap: Map<string, AssetFinancialRecord>;
  promoCoupons: PromoCouponRecord[];
  layawayBookings: LayawayBookingRecord[];
  activeEntity: TaxEntityRecord | null;
  actor: ActorInfo;
  onShowSlip: (slip: SlipData) => void;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function ShopPosPanel({
  assets,
  movements,
  financialsMap,
  promoCoupons,
  layawayBookings,
  activeEntity,
  actor,
  onShowSlip,
  onToast,
}: ShopPosPanelProps) {
  const [subTab, setSubTab] = useState<ShopSubTab>('pos');

  // #8 Split-Payment POS Checkout
  const [posAssetId, setPosAssetId] = useState('');
  const [posQty, setPosQty] = useState(1);
  const [posRate, setPosRate] = useState(0);
  const [posCustomer, setPosCustomer] = useState('');
  const [posPhone, setPosPhone] = useState('');
  const [posPromoCode, setPosPromoCode] = useState('');
  const [posCash, setPosCash] = useState(0);
  const [posQr, setPosQr] = useState(0);
  const [posBank, setPosBank] = useState(0);
  const [posCredit, setPosCredit] = useState(0);
  const [posCurrency, setPosCurrency] = useState<CurrencyCode>('NPR');
  const [posBusy, setPosBusy] = useState(false);

  const selectedPosAsset = assets.find((a) => a.id === posAssetId) || assets[0];
  const selectedFin = selectedPosAsset ? financialsMap.get(selectedPosAsset.id) : undefined;
  const activePromo = useMemo(() => {
    const code = posPromoCode.trim().toUpperCase();
    if (!code) return null;
    const today = localDateIso();
    return (
      promoCoupons.find(
        (c) =>
          c.active &&
          c.code.toUpperCase() === code &&
          (!c.expiresAt || c.expiresAt >= today) &&
          (!c.boundSerial || c.boundSerial === selectedPosAsset?.serialNumber)
      ) || null
    );
  }, [posPromoCode, promoCoupons, selectedPosAsset]);

  const posGross = Math.max(0, posQty * (posRate || selectedFin?.retailPrice || 0));
  const posDiscount = activePromo
    ? Math.min(posGross, posGross * (activePromo.discountPct / 100) + activePromo.flatAmount)
    : 0;
  const posNetTotal = Math.max(0, Number((posGross - posDiscount).toFixed(2)));
  const posSplitSum = Number((posCash + posQr + posBank + posCredit).toFixed(2));
  const marginFloorViolated = Boolean(
    activePromo &&
      selectedFin &&
      selectedFin.unitCost > 0 &&
      posNetTotal / Math.max(1, posQty) < selectedFin.unitCost * (1 + activePromo.marginFloorPct / 100)
  );

  // #9 Public Warranty QR Publisher
  const [pubAssetId, setPubAssetId] = useState('');
  const [publishedUrl, setPublishedUrl] = useState('');
  const [pubBusy, setPubBusy] = useState(false);

  // #10 Promo Coupons (Admin)
  const [cpCode, setCpCode] = useState('');
  const [cpLabel, setCpLabel] = useState('');
  const [cpPct, setCpPct] = useState(5);
  const [cpFlat, setCpFlat] = useState(0);
  const [cpFloor, setCpFloor] = useState(10);
  const [cpScope, setCpScope] = useState('');
  const [cpSerial, setCpSerial] = useState('');
  const [cpExpiry, setCpExpiry] = useState(addDaysIso(30));

  // #11 PC Build Wattage & Compatibility Checker
  const [cpuTdp, setCpuTdp] = useState(65);
  const [cpuSocket, setCpuSocket] = useState('AM5');
  const [moboSocket, setMoboSocket] = useState('AM5');
  const [moboRam, setMoboRam] = useState('DDR5');
  const [ramType, setRamType] = useState('DDR5');
  const [gpuTdp, setGpuTdp] = useState(160);
  const [storageCount, setStorageCount] = useState(2);
  const [psuWatt, setPsuWatt] = useState(650);

  const pcCheck = useMemo(() => {
    const estDraw = Math.round(cpuTdp + gpuTdp + 75 + storageCount * 10);
    const recommended = Math.ceil((estDraw * 1.35) / 50) * 50;
    const issues: string[] = [];
    if (cpuSocket !== moboSocket) issues.push(`Socket mismatch: CPU ${cpuSocket} vs Motherboard ${moboSocket}`);
    if (moboRam !== ramType) issues.push(`RAM mismatch: Board needs ${moboRam}, selected ${ramType}`);
    if (psuWatt < recommended) issues.push(`PSU under-sized: ${psuWatt}W < recommended ${recommended}W`);
    return {estDraw, recommended, issues};
  }, [cpuTdp, cpuSocket, moboSocket, moboRam, ramType, gpuTdp, storageCount, psuWatt]);

  // #13 Layaway / Booking Advance Deposits
  const [bkName, setBkName] = useState('');
  const [bkPhone, setBkPhone] = useState('');
  const [bkAssetId, setBkAssetId] = useState('');
  const [bkTotal, setBkTotal] = useState(0);
  const [bkAdvance, setBkAdvance] = useState(0);
  const [bkDays, setBkDays] = useState(7);

  // #14 Receipt Reprint & Duplicate Stamp
  const [reprintQuery, setReprintQuery] = useState('');
  const matchingMovements = useMemo(() => {
    const q = reprintQuery.trim().toLowerCase();
    return movements
      .filter((m) =>
        !q
          ? m.type === 'issue' || m.type === 'grn'
          : m.referenceNo.toLowerCase().includes(q) ||
            m.custodianName.toLowerCase().includes(q) ||
            m.assetTag.toLowerCase().includes(q) ||
            m.notes.toLowerCase().includes(q)
      )
      .slice(0, 30);
  }, [movements, reprintQuery]);

  const subTabs: {id: ShopSubTab; label: string; icon: typeof Wallet}[] = [
    {id: 'pos', label: 'Split POS', icon: Wallet},
    {id: 'warranty_qr', label: 'Warranty QR', icon: QrCode},
    {id: 'promos', label: 'Promo Coupons', icon: Tag},
    {id: 'pc_compat', label: 'PC Compat', icon: Cpu},
    {id: 'layaway', label: 'Layaway / Hold', icon: BookmarkCheck},
    {id: 'reprint', label: 'Reprint Copy', icon: Receipt},
  ];

  const handlePosCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedPosAsset || posNetTotal <= 0) return;
    if (marginFloorViolated) {
      onToast({tone: 'error', title: 'Margin floor blocked', detail: 'Promo exceeds allowed discount margin.'});
      return;
    }
    const splits: PaymentSplitItem[] = [
      {method: 'cash' as PaymentMethod, amount: posCash},
      {method: 'esewa_khalti' as PaymentMethod, amount: posQr},
      {method: 'bank' as PaymentMethod, amount: posBank},
      {method: 'credit' as PaymentMethod, amount: posCredit},
    ].filter((s) => s.amount > 0);

    if (splits.length === 0) {
      onToast({tone: 'warning', title: 'Enter at least one payment split'});
      return;
    }
    const splitsTotal = splits.reduce((sum, s) => sum + s.amount, 0);
    if (Math.abs(splitsTotal - posNetTotal) >= 0.01) {
      onToast({
        tone: 'error',
        title: 'Payment splits do not match the total',
        detail: `Allocated ${formatCurrency(splitsTotal, posCurrency)} of ${formatCurrency(posNetTotal, posCurrency)}.`,
      });
      return;
    }
    if (posCredit > 0 && !posCustomer.trim()) {
      onToast({tone: 'warning', title: 'Customer name required for credit', detail: 'Udharo needs a party to bill.'});
      return;
    }
    const availableQty = Math.max(0, Number(selectedPosAsset.quantity) || 0);
    if (posQty > availableQty) {
      onToast({
        tone: 'error',
        title: 'Not enough stock',
        detail: `${selectedPosAsset.assetTag}: only ${availableQty} available.`,
      });
      return;
    }
    setPosBusy(true);
    try {
      const prefix = activeEntity?.invoicePrefix || 'INV';
      const refNo = await nextDocNumber(prefix);
      await logAssetMovement(
        {
          assetId: selectedPosAsset.id,
          assetTag: selectedPosAsset.assetTag,
          assetName: selectedPosAsset.name,
          serialNumber: selectedPosAsset.serialNumber,
          type: 'issue',
          quantityDelta: -Math.max(1, posQty),
          newStatus: selectedPosAsset.isSerialized ? 'assigned' : selectedPosAsset.status,
          fromLocationId: selectedPosAsset.locationId,
          fromLocationName: selectedPosAsset.locationName,
          toLocationId: selectedPosAsset.locationId,
          toLocationName: posCustomer || 'Counter Sale',
          custodianName: posCustomer || 'Walk-in Customer',
          subscriberPhone: posPhone,
          notes: `POS Split Sale${activePromo ? ` · Promo ${activePromo.code}` : ''} · ${splits.map((s) => `${PAYMENT_METHOD_LABELS[s.method]} ${s.amount}`).join(', ')}`,
          referenceNo: refNo,
        },
        selectedPosAsset,
        actor
      );

      if (actor.isAdmin) {
        const today = localDateIso();
        for (const s of splits) {
          // Credit is a receivable, not cash: it is booked as an udharo due below.
          if (s.method === 'credit') continue;
          await createCashbookEntry(
            {
              entryDate: today,
              direction: 'in',
              method: s.method,
              amount: s.amount,
              currency: posCurrency,
              category: 'POS Split Sale',
              referenceNo: refNo,
              notes: `${selectedPosAsset.assetTag} ×${posQty} · ${posCustomer || 'Walk-in'}`,
            },
            actor
          );
        }
        if (posCredit > 0 && posCustomer.trim()) {
          await createCreditEntry(
            {
              partyName: posCustomer,
              partyPhone: posPhone,
              kind: 'udharo',
              referenceNo: refNo,
              totalAmount: posCredit,
              paidAmount: 0,
              currency: posCurrency,
              dueDate: addDaysIso(30),
              notes: `Credit split from ${refNo} (${selectedPosAsset.assetTag})`,
            },
            actor
          );
        }
      }

      const code = await publishPublicWarranty(selectedPosAsset, activeEntity?.name || 'TagLedger');
      const warrantyLookupUrl = `${window.location.origin}${window.location.pathname}?warranty=${encodeURIComponent(code)}`;

      onShowSlip({
        referenceNo: refNo,
        type: 'issue',
        createdAtIso: new Date().toISOString(),
        actorName: actor.displayName || actor.email,
        fromLocationName: selectedPosAsset.locationName,
        toLocationName: posCustomer || 'Walk-in Customer',
        custodianName: posCustomer || 'Walk-in Customer',
        subscriberPhone: posPhone || undefined,
        warrantyEnd: selectedPosAsset.warrantyEnd || undefined,
        currency: posCurrency,
        subtotal: posGross,
        totalAmount: posNetTotal,
        paymentSplits: splits,
        entityName: activeEntity?.name,
        entityVatPan: activeEntity?.vatPanNo,
        entityAddress: activeEntity?.address,
        entityPhone: activeEntity?.phone,
        warrantyLookupUrl,
        notes: activePromo ? `Promo applied: ${activePromo.code} (-${posDiscount.toFixed(2)})` : 'Split-payment POS sale',
        items: [
          {
            assetTag: selectedPosAsset.assetTag,
            name: selectedPosAsset.name,
            serialNumber: selectedPosAsset.serialNumber,
            quantityDelta: -Math.max(1, posQty),
            unitRate: posRate || selectedFin?.retailPrice || 0,
          },
        ],
      });

      setPosCash(0);
      setPosQr(0);
      setPosBank(0);
      setPosCredit(0);
      setPosPromoCode('');
      onToast({tone: 'success', title: `Sale ${refNo} completed`});
    } finally {
      setPosBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 pb-2 border-b border-line">
        {subTabs.map((t) => {
          const Icon = t.icon;
          const active = subTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`h-9 px-3 rounded-sm text-xs font-medium inline-flex items-center gap-1.5 border transition-colors ${
                active
                  ? 'bg-ink text-white border-ink'
                  : 'bg-surface text-ink border-line hover:bg-surface-subtle'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* #8 Split-Payment POS Checkout */}
      {subTab === 'pos' && (
        <form onSubmit={handlePosCheckout} className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-surface border border-line rounded-sm p-4 space-y-3">
            <h3 className="text-sm font-semibold">Split-Payment Counter POS</h3>
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <label className="space-y-1 sm:col-span-2">
                <span className="text-ink-subtle font-medium">Item / SKU</span>
                <select
                  value={posAssetId || assets[0]?.id || ''}
                  onChange={(e) => {
                    const id = e.target.value;
                    setPosAssetId(id);
                    const f = financialsMap.get(id);
                    if (f?.retailPrice) setPosRate(f.retailPrice);
                  }}
                  className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm"
                >
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.assetTag} · {a.name} (Qty {a.quantity})
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Qty</span>
                <input type="number" min="1" value={posQty} onChange={(e) => setPosQty(Math.max(1, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Unit Rate ({posCurrency})</span>
                <input type="number" min="0" step="0.01" value={posRate} onChange={(e) => setPosRate(Math.max(0, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Customer Name</span>
                <input value={posCustomer} onChange={(e) => setPosCustomer(e.target.value)} placeholder="Walk-in / Company" className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Phone</span>
                <input value={posPhone} onChange={(e) => setPosPhone(e.target.value)} placeholder="98XXXXXXXX" className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Promo / Coupon Code</span>
                <input value={posPromoCode} onChange={(e) => setPosPromoCode(e.target.value.toUpperCase())} placeholder="DASHAIN10" className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle font-medium">Currency</span>
                <select value={posCurrency} onChange={(e) => setPosCurrency(e.target.value as CurrencyCode)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono">
                  <option value="NPR">NPR</option>
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                </select>
              </label>
            </div>
            {marginFloorViolated && (
              <div className="p-2.5 border border-alert/40 bg-alert/5 text-alert text-xs rounded-sm flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0" /> Promo blocked: discounted unit price breaches margin floor.
              </div>
            )}
          </div>

          <div className="lg:col-span-5 bg-surface border border-line rounded-sm p-4 space-y-3 text-xs">
            <div className="flex justify-between items-baseline border-b border-line pb-2">
              <span className="text-ink-subtle uppercase tracking-wider font-medium">Net Payable</span>
              <span className="text-2xl font-mono font-bold tabular-nums">{formatCurrency(posNetTotal, posCurrency)}</span>
            </div>
            {posDiscount > 0 && (
              <div className="text-nominal font-mono">Discount ({activePromo?.code}): -{formatCurrency(posDiscount, posCurrency)}</div>
            )}
            <div className="grid grid-cols-2 gap-2.5">
              <label className="space-y-1">
                <span className="text-ink-subtle">Cash</span>
                <input type="number" min="0" value={posCash} onChange={(e) => setPosCash(Math.max(0, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle">eSewa / Khalti</span>
                <input type="number" min="0" value={posQr} onChange={(e) => setPosQr(Math.max(0, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle">Bank QR / Transfer</span>
                <input type="number" min="0" value={posBank} onChange={(e) => setPosBank(Math.max(0, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
              <label className="space-y-1">
                <span className="text-ink-subtle">Udharo / Credit Due</span>
                <input type="number" min="0" value={posCredit} onChange={(e) => setPosCredit(Math.max(0, Number(e.target.value)))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              </label>
            </div>
            <div className="flex justify-between font-mono text-[11px] pt-1">
              <span className="text-ink-subtle">Allocated</span>
              <span className={Math.abs(posSplitSum - posNetTotal) < 0.01 ? 'text-nominal font-semibold' : 'text-caution font-semibold'}>
                {formatCurrency(posSplitSum, posCurrency)}
              </span>
            </div>
            <button
              type="submit"
              disabled={posBusy || !selectedPosAsset || marginFloorViolated || Math.abs(posSplitSum - posNetTotal) >= 0.01}
              className="w-full h-11 bg-accent text-white font-semibold rounded-sm disabled:opacity-50"
            >
              {posBusy ? 'Processing…' : 'Complete Split Sale & Print Slip'}
            </button>
          </div>
        </form>
      )}

      {/* #9 Public Self-Service Warranty QR Publisher */}
      {subTab === 'warranty_qr' && (
        <div className="bg-surface border border-line rounded-sm p-4 space-y-4">
          <div>
            <h3 className="text-sm font-semibold">Publish Public Warranty QR Link</h3>
            <p className="text-xs text-ink-subtle mt-0.5">
              Publishes a sanitized, zero-PII record (masked serial, warranty expiry, status only) so customers can scan and verify coverage without logging in.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <select
              value={pubAssetId || assets[0]?.id || ''}
              onChange={(e) => setPubAssetId(e.target.value)}
              className="flex-1 min-w-[220px] h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.assetTag} · {a.name} ({a.warrantyEnd || 'No warranty'})</option>
              ))}
            </select>
            <button
              type="button"
              disabled={pubBusy || assets.length === 0}
              onClick={async () => {
                const target = assets.find((a) => a.id === pubAssetId) || assets[0];
                if (!target) return;
                setPubBusy(true);
                try {
                  const code = await publishPublicWarranty(target, activeEntity?.name || 'TagLedger');
                  const url = `${window.location.origin}${window.location.pathname}?warranty=${encodeURIComponent(code)}`;
                  setPublishedUrl(url);
                  onToast({tone: 'success', title: `Published warranty page for ${code}`});
                } finally {
                  setPubBusy(false);
                }
              }}
              className="h-10 px-4 bg-ink text-white text-xs font-medium rounded-sm disabled:opacity-50"
            >
              Publish Public QR
            </button>
          </div>
          {publishedUrl && (
            <div className="p-4 border border-line bg-surface-subtle rounded-sm flex flex-wrap items-center gap-4">
              <QRCodeCanvas value={publishedUrl} size={112} />
              <div className="space-y-1.5 text-xs min-w-0 flex-1">
                <div className="font-semibold text-nominal inline-flex items-center gap-1">
                  <CheckCircle2 className="w-4 h-4" /> Public Link Ready
                </div>
                <div className="font-mono text-[11px] break-all text-ink-subtle">{publishedUrl}</div>
                <a href={publishedUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-accent font-medium hover:underline">
                  Open Customer Warranty Page →
                </a>
              </div>
            </div>
          )}
        </div>
      )}

      {/* #10 Serial-Bound Promo Coupons */}
      {subTab === 'promos' && (
        <div className="space-y-4">
          {actor.isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!cpCode.trim() || !cpLabel.trim()) return;
                await createPromoCoupon(
                  {
                    code: cpCode,
                    label: cpLabel,
                    discountPct: cpPct,
                    flatAmount: cpFlat,
                    marginFloorPct: cpFloor,
                    categoryScope: cpScope,
                    boundSerial: cpSerial,
                    expiresAt: cpExpiry,
                  },
                  actor
                );
                setCpCode('');
                setCpLabel('');
                setCpSerial('');
                onToast({tone: 'success', title: `Coupon ${cpCode.toUpperCase()} saved`});
              }}
              className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
            >
              <input value={cpCode} onChange={(e) => setCpCode(e.target.value.toUpperCase())} placeholder="Code (e.g. TIHAR10)" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
              <input value={cpLabel} onChange={(e) => setCpLabel(e.target.value)} placeholder="Campaign Name" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
              <input type="number" min="0" max="90" value={cpPct} onChange={(e) => setCpPct(Number(e.target.value))} placeholder="Discount %" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <input type="number" min="0" value={cpFloor} onChange={(e) => setCpFloor(Number(e.target.value))} placeholder="Min Margin %" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <input type="number" min="0" value={cpFlat} onChange={(e) => setCpFlat(Number(e.target.value))} placeholder="Flat Cashback" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <input value={cpSerial} onChange={(e) => setCpSerial(e.target.value)} placeholder="Bound Serial (optional)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <input type="date" value={cpExpiry} onChange={(e) => setCpExpiry(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <button type="submit" className="h-10 px-3 bg-ink text-white font-medium rounded-sm">Create Promo</button>
            </form>
          )}
          {promoCoupons.length === 0 ? (
            <EmptyState icon={<Tag className="w-5 h-5" />} title="No promo coupons" description="Add seasonal Dashain/Tihar/New Year codes with margin-floor protection." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Code / Campaign</th>
                    <th className="px-3 py-2.5">Discount</th>
                    <th className="px-3 py-2.5">Floor / Bound</th>
                    <th className="px-3 py-2.5">Expiry</th>
                    {actor.isAdmin && <th className="px-3 py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {promoCoupons.map((c) => (
                    <tr key={c.id} className={!c.active ? 'opacity-50' : ''}>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold">{c.code}</div>
                        <div className="text-ink-subtle">{c.label}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        {c.discountPct}% {c.flatAmount > 0 ? `+ ${c.flatAmount}` : ''}
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        Min {c.marginFloorPct}% {c.boundSerial ? `· SN ${c.boundSerial}` : ''}
                      </td>
                      <td className="px-3 py-2.5 font-mono">{c.expiresAt || '—'}</td>
                      {actor.isAdmin && (
                        <td className="px-3 py-2.5 text-right space-x-2">
                          <button type="button" onClick={() => togglePromoCoupon(c.id, !c.active)} className="text-accent hover:underline">
                            {c.active ? 'Pause' : 'Enable'}
                          </button>
                          <button type="button" onClick={() => deletePromoCoupon(c.id)} className="text-alert hover:underline">
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #11 PC Build Wattage & Compatibility Checker */}
      {subTab === 'pc_compat' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-ink-subtle">CPU Socket</span>
              <select value={cpuSocket} onChange={(e) => setCpuSocket(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono">
                <option value="AM5">AM5</option><option value="AM4">AM4</option><option value="LGA1700">LGA1700</option><option value="LGA1851">LGA1851</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Motherboard Socket</span>
              <select value={moboSocket} onChange={(e) => setMoboSocket(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono">
                <option value="AM5">AM5</option><option value="AM4">AM4</option><option value="LGA1700">LGA1700</option><option value="LGA1851">LGA1851</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Motherboard RAM Type</span>
              <select value={moboRam} onChange={(e) => setMoboRam(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono">
                <option value="DDR5">DDR5</option><option value="DDR4">DDR4</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Selected RAM Type</span>
              <select value={ramType} onChange={(e) => setRamType(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono">
                <option value="DDR5">DDR5</option><option value="DDR4">DDR4</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">CPU TDP (W)</span>
              <input type="number" min="15" value={cpuTdp} onChange={(e) => setCpuTdp(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">GPU TDP (W)</span>
              <input type="number" min="0" value={gpuTdp} onChange={(e) => setGpuTdp(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Drives / SSD / Fans</span>
              <input type="number" min="1" value={storageCount} onChange={(e) => setStorageCount(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Selected PSU (W)</span>
              <input type="number" min="200" step="50" value={psuWatt} onChange={(e) => setPsuWatt(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
          </div>
          <div className="lg:col-span-5 bg-surface border border-line rounded-sm p-4 space-y-3 text-xs">
            <div className="text-ink-subtle uppercase tracking-wider font-medium">Estimated System Draw</div>
            <div className="text-3xl font-mono font-bold tabular-nums">{pcCheck.estDraw} W</div>
            <div className="font-mono text-ink-subtle">Recommended PSU: <span className="text-ink font-semibold">{pcCheck.recommended} W</span></div>
            {pcCheck.issues.length === 0 ? (
              <div className="p-3 border border-nominal/30 bg-nominal/5 text-nominal rounded-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" /> Build is compatible with healthy PSU headroom.
              </div>
            ) : (
              <div className="p-3 border border-alert/30 bg-alert/5 text-alert rounded-sm space-y-1">
                {pcCheck.issues.map((iss) => (
                  <div key={iss} className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" /> <span>{iss}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* #13 Layaway / Booking Advance Deposits */}
      {subTab === 'layaway' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = assets.find((a) => a.id === bkAssetId) || assets[0];
              if (!bkName.trim() || !target) return;
              const no = await createLayawayBooking(
                {
                  customerName: bkName,
                  customerPhone: bkPhone,
                  assetId: target.id,
                  assetTag: target.assetTag,
                  assetName: target.name,
                  totalAmount: bkTotal,
                  advancePaid: bkAdvance,
                  currency: 'NPR',
                  expiresAt: addDaysIso(Math.max(1, bkDays)),
                  notes: '',
                },
                actor
              );
              setBkName('');
              setBkPhone('');
              setBkTotal(0);
              setBkAdvance(0);
              onToast({tone: 'success', title: `Booking ${no} reserved for ${bkDays}d`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-6 gap-2.5 text-xs"
          >
            <input value={bkName} onChange={(e) => setBkName(e.target.value)} placeholder="Customer Name *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input value={bkPhone} onChange={(e) => setBkPhone(e.target.value)} placeholder="Phone" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <select value={bkAssetId || assets[0]?.id || ''} onChange={(e) => setBkAssetId(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm">
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>
              ))}
            </select>
            <input type="number" min="0" value={bkTotal} onChange={(e) => setBkTotal(Number(e.target.value))} placeholder="Total Price" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <input type="number" min="0" value={bkAdvance} onChange={(e) => setBkAdvance(Number(e.target.value))} placeholder="Advance Paid" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <div className="flex gap-2">
              <input type="number" min="1" value={bkDays} onChange={(e) => setBkDays(Number(e.target.value))} title="Hold days" className="w-16 h-10 px-2 bg-canvas border border-line rounded-sm font-mono" />
              <button type="submit" className="flex-1 h-10 bg-ink text-white font-medium rounded-sm">Book</button>
            </div>
          </form>

          {layawayBookings.length === 0 ? (
            <EmptyState icon={<BookmarkCheck className="w-5 h-5" />} title="No active layaway bookings" description="Reserve high-demand laptops, GPUs, or CCTV kits with an advance token and auto-expiry date." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Booking / Customer</th>
                    <th className="px-3 py-2.5">Item</th>
                    <th className="px-3 py-2.5">Advance / Balance</th>
                    <th className="px-3 py-2.5">Expires</th>
                    <th className="px-3 py-2.5 text-right">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {layawayBookings.map((b) => {
                    const today = localDateIso();
                    const isExpired = b.status === 'active' && b.expiresAt && b.expiresAt < today;
                    return (
                      <tr key={b.id}>
                        <td className="px-3 py-2.5">
                          <div className="font-mono font-semibold">{b.bookingNo}</div>
                          <div className="text-ink-subtle">{b.customerName} {b.customerPhone ? `· ${b.customerPhone}` : ''}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono">{b.assetTag} · {b.assetName}</td>
                        <td className="px-3 py-2.5 font-mono">
                          {formatCurrency(b.advancePaid, b.currency)} / Due {formatCurrency(Math.max(0, b.totalAmount - b.advancePaid), b.currency)}
                        </td>
                        <td className={`px-3 py-2.5 font-mono ${isExpired ? 'text-alert font-semibold' : ''}`}>
                          {b.expiresAt} {isExpired ? '(Expired)' : ''}
                        </td>
                        <td className="px-3 py-2.5 text-right space-x-2">
                          {b.status === 'active' && (
                            <button type="button" onClick={() => updateLayawayBooking(b.id, {status: 'completed'})} className="text-nominal font-medium hover:underline">
                              Complete
                            </button>
                          )}
                          {b.status === 'active' && (
                            <button type="button" onClick={() => updateLayawayBooking(b.id, {status: 'expired'})} className="text-caution font-medium hover:underline">
                              Expire
                            </button>
                          )}
                          {actor.isAdmin && (
                            <button type="button" onClick={() => deleteLayawayBooking(b.id)} className="text-alert">
                              <Trash2 className="w-3.5 h-3.5 inline" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #14 Receipt Reprint & Duplicate Stamp */}
      {subTab === 'reprint' && (
        <div className="space-y-3">
          <input
            value={reprintQuery}
            onChange={(e) => setReprintQuery(e.target.value)}
            placeholder="Search past slip by invoice/ref #, customer name, phone, or asset tag…"
            className="w-full h-10 px-3 bg-surface border border-line rounded-sm text-xs"
          />
          <div className="bg-surface border border-line rounded-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">Ref #</th>
                  <th className="px-3 py-2.5">Asset / Party</th>
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5 text-right">Reprint</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {matchingMovements.map((m) => (
                  <tr key={m.id}>
                    <td className="px-3 py-2.5 font-mono font-semibold">{m.referenceNo}</td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono">{m.assetTag}</span> · {m.custodianName || m.toLocationName}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-ink-subtle">{formatTimestamp(m.createdAt)}</td>
                    <td className="px-3 py-2.5 text-right">
                      <button
                        type="button"
                        onClick={() =>
                          onShowSlip({
                            referenceNo: m.referenceNo,
                            type: m.type,
                            createdAtIso:
                              m.createdAt && typeof m.createdAt.toDate === 'function'
                                ? m.createdAt.toDate().toISOString()
                                : new Date().toISOString(),
                            actorName: m.actorName,
                            fromLocationName: m.fromLocationName,
                            toLocationName: m.toLocationName,
                            custodianName: m.custodianName,
                            notes: m.notes,
                            isDuplicate: true,
                            entityName: activeEntity?.name,
                            entityVatPan: activeEntity?.vatPanNo,
                            entityAddress: activeEntity?.address,
                            entityPhone: activeEntity?.phone,
                            items: [
                              {
                                assetTag: m.assetTag,
                                name: m.assetTag,
                                serialNumber: m.serialNumber,
                                quantityDelta: m.quantityDelta,
                              },
                            ],
                          })
                        }
                        className="h-8 px-2.5 border border-line rounded-sm inline-flex items-center gap-1 hover:bg-surface-subtle font-medium"
                      >
                        <Printer className="w-3.5 h-3.5" /> Duplicate Copy
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
