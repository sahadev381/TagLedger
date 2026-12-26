import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  BadgeCheck,
  Banknote,
  Building2,
  Download,
  Lock,
  MessageCircle,
  PackagePlus,
  Plus,
  Repeat,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {formatDualDate} from '../lib/bsDate';
import {buildSmsUrl, buildWhatsAppUrl} from '../lib/comms';
import {
  downloadCsv,
  formatCurrency,
  generateReferenceNo,
  getWarrantyState,
  makeQrPayload,
  normalizeAssetTag,
} from '../lib/format';
import {
  ActorInfo,
  AmcContractRecord,
  AssetCategory,
  AssetFinancialRecord,
  AssetRecord,
  CashbookEntryRecord,
  CommercialOrderRecord,
  CreditLedgerEntryRecord,
  CurrencyCode,
  CashierShiftRecord,
  CustomerSpecRecord,
  LayawayBookingRecord,
  LocationRecord,
  LoyaltyAccountRecord,
  MovementRecord,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  PromoCouponRecord,
  RegisterAssetPayload,
  ServiceTicketRecord,
  SlipData,
  TaxEntityRecord,
  ToastMessage,
} from '../types';
import {CounterCarePanel} from './CounterCarePanel';
import {ShopPosPanel} from './ShopPosPanel';
import {EmptyState, ModalShell} from './UI';

type CounterTab = 'pos' | 'care' | 'warranty' | 'credit' | 'cashbook' | 'amc' | 'tradein' | 'pricing' | 'imports';

interface CounterFinanceViewProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  financials: Map<string, AssetFinancialRecord>;
  quotes: CommercialOrderRecord[];
  creditEntries: CreditLedgerEntryRecord[];
  cashbookEntries: CashbookEntryRecord[];
  amcContracts: AmcContractRecord[];
  isAdmin: boolean;
  onCreateCredit: (input: {
    partyName: string;
    partyPhone: string;
    kind: 'udharo' | 'emi';
    referenceNo: string;
    totalAmount: number;
    paidAmount: number;
    currency: CurrencyCode;
    dueDate: string;
    monthsTotal?: number;
    notes: string;
  }) => Promise<void>;
  onRecordPayment: (
    entry: CreditLedgerEntryRecord,
    amount: number,
    method: PaymentMethod,
    note: string
  ) => Promise<void>;
  onDeleteCredit: (id: string) => Promise<void>;
  onCreateCashbook: (input: {
    entryDate: string;
    direction: 'in' | 'out';
    method: PaymentMethod;
    amount: number;
    currency: CurrencyCode;
    category: string;
    referenceNo: string;
    notes: string;
  }) => Promise<void>;
  onDeleteCashbook: (id: string) => Promise<void>;
  onCreateAmc: (input: {
    clientName: string;
    clientPhone: string;
    coveredSerials: string[];
    startDate: string;
    renewalDate: string;
    visitsIncluded: number;
    contractValue?: number;
    notes: string;
  }) => Promise<void>;
  onLogAmcVisit: (id: string, nextVisitsUsed: number) => Promise<void>;
  onDeleteAmc: (id: string) => Promise<void>;
  onRegisterTradeIn: (payload: RegisterAssetPayload) => Promise<void>;
  onAllocateFreight: (order: CommercialOrderRecord) => Promise<void>;
  movements?: MovementRecord[];
  promoCoupons?: PromoCouponRecord[];
  layawayBookings?: LayawayBookingRecord[];
  serviceTickets?: ServiceTicketRecord[];
  customerSpecs?: CustomerSpecRecord[];
  cashierShifts?: CashierShiftRecord[];
  loyaltyAccounts?: LoyaltyAccountRecord[];
  activeEntity?: TaxEntityRecord | null;
  actor?: ActorInfo;
  onShowSlip?: (slip: SlipData) => void;
  onToast?: (t: Omit<ToastMessage, 'id'>) => void;
}

export const CounterFinanceView: React.FC<CounterFinanceViewProps> = ({
  assets,
  locations,
  financials,
  quotes,
  creditEntries,
  cashbookEntries,
  amcContracts,
  isAdmin,
  onCreateCredit,
  onRecordPayment,
  onDeleteCredit,
  onCreateCashbook,
  onDeleteCashbook,
  onCreateAmc,
  onLogAmcVisit,
  onDeleteAmc,
  onRegisterTradeIn,
  onAllocateFreight,
  movements = [],
  promoCoupons = [],
  layawayBookings = [],
  serviceTickets = [],
  customerSpecs = [],
  cashierShifts = [],
  loyaltyAccounts = [],
  activeEntity = null,
  actor,
  onShowSlip,
  onToast,
}) => {
  const [tab, setTab] = useState<CounterTab>('warranty');
  const [warrantyQuery, setWarrantyQuery] = useState('');

  // Cashbook day filter & form
  const [cashDate, setCashDate] = useState(() => localDateIso());
  const [cbModal, setCbModal] = useState(false);
  const [cbDir, setCbDir] = useState<'in' | 'out'>('in');
  const [cbMethod, setCbMethod] = useState<PaymentMethod>('cash');
  const [cbAmount, setCbAmount] = useState('');
  const [cbCategory, setCbCategory] = useState('Counter Sale');
  const [cbRef, setCbRef] = useState('');
  const [cbNotes, setCbNotes] = useState('');

  // Credit / Udharo / EMI modal
  const [creditModal, setCreditModal] = useState(false);
  const [crName, setCrName] = useState('');
  const [crPhone, setCrPhone] = useState('');
  const [crKind, setCrKind] = useState<'udharo' | 'emi'>('udharo');
  const [crRef, setCrRef] = useState('');
  const [crTotal, setCrTotal] = useState('');
  const [crPaid, setCrPaid] = useState('0');
  const [crDue, setCrDue] = useState('');
  const [crMonths, setCrMonths] = useState('6');
  const [crNotes, setCrNotes] = useState('');
  const [payTarget, setPayTarget] = useState<CreditLedgerEntryRecord | null>(null);
  const [payAmt, setPayAmt] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('esewa_khalti');
  const [payNote, setPayNote] = useState('');

  // AMC modal
  const [amcModal, setAmcModal] = useState(false);
  const [amcClient, setAmcClient] = useState('');
  const [amcPhone, setAmcPhone] = useState('');
  const [amcSerials, setAmcSerials] = useState('');
  const [amcStart, setAmcStart] = useState(() => localDateIso());
  const [amcRenew, setAmcRenew] = useState('');
  const [amcVisits, setAmcVisits] = useState('4');
  const [amcVal, setAmcVal] = useState('');
  const [amcNotes, setAmcNotes] = useState('');

  // Trade-In / Buyback form
  const [tiName, setTiName] = useState('');
  const [tiTag, setTiTag] = useState('');
  const [tiCategory, setTiCategory] = useState<AssetCategory>('laptop');
  const [tiSerial, setTiSerial] = useState('');
  const [tiIdNote, setTiIdNote] = useState('');
  const [tiCostNote, setTiCostNote] = useState('');
  const [tiCond, setTiCond] = useState<'good' | 'fair' | 'damaged'>('good');
  const [tiLocation, setTiLocation] = useState(locations[0]?.id || '');
  const [saving, setSaving] = useState(false);

  // Warranty lookup matches
  const warrantyMatches = useMemo(() => {
    const q = warrantyQuery.trim().toLowerCase();
    if (!q) return [];
    return assets
      .filter((a) => {
        const hay = [
          a.assetTag,
          a.serialNumber,
          a.secondarySerial,
          a.macAddress,
          a.gponSn,
          a.subscriberId,
          a.name,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      })
      .slice(0, 12);
  }, [assets, warrantyQuery]);

  // Cashbook daily summary
  const dayEntries = useMemo(
    () => cashbookEntries.filter((e) => e.entryDate === cashDate),
    [cashbookEntries, cashDate]
  );

  const dayTotals = useMemo(() => {
    const out = {cash: 0, esewa_khalti: 0, bank: 0, credit: 0, expenses: 0, netIn: 0};
    for (const e of dayEntries) {
      if (e.direction === 'out') {
        out.expenses += e.amount;
      } else {
        out[e.method] += e.amount;
        out.netIn += e.amount;
      }
    }
    return out;
  }, [dayEntries]);

  // Supplier Price History derived from POs
  const supplierPriceHistory = useMemo(() => {
    const map: Record<string, {name: string; tag: string; rows: {vendor: string; docNo: string; rate: number; currency: CurrencyCode}[]}> = {};
    for (const o of quotes) {
      if (o.docType !== 'po') continue;
      for (const item of o.items) {
        if (!map[item.assetId]) {
          map[item.assetId] = {name: item.name, tag: item.assetTag, rows: []};
        }
        map[item.assetId].rows.push({
          vendor: o.partyName,
          docNo: o.docNo,
          rate: item.unitRate,
          currency: o.currency,
        });
      }
    }
    return Object.entries(map).map(([assetId, v]) => {
      const sorted = [...v.rows].sort((a, b) => a.rate - b.rate);
      const minRate = sorted[0]?.rate ?? 0;
      const maxRate = sorted[sorted.length - 1]?.rate ?? 0;
      const hikePct = minRate > 0 ? Math.round(((maxRate - minRate) / minRate) * 100) : 0;
      return {assetId, ...v, minRate, maxRate, hikePct};
    });
  }, [quotes]);

  const poWithFreight = useMemo(
    () => quotes.filter((o) => o.docType === 'po'),
    [quotes]
  );

  const tradeInAssets = useMemo(() => assets.filter((a) => a.isTradeIn), [assets]);

  const todayIso = localDateIso();

  return (
    <div className="space-y-5">
      <div>
        <h1 className="font-display text-xl font-bold text-ink tracking-tight">Shop Counter &amp; Finance</h1>
        <p className="text-xs text-ink-muted mt-0.5">
          Instant warranty lookup, Udharo &amp; EMI ledger, daily cashbook, AMC contracts, trade-ins, and landed import freight.
        </p>
      </div>

      {/* Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {(
          [
            {id: 'pos', label: 'POS & Tools'},
            {id: 'care', label: 'Care & Queue'},
            {id: 'warranty', label: 'Warranty Checker'},
            {id: 'amc', label: `AMC (${amcContracts.length})`},
            {id: 'tradein', label: `Trade-In (${tradeInAssets.length})`},
            ...(isAdmin
              ? [
                  {id: 'credit' as CounterTab, label: `Udharo / EMI (${creditEntries.length})`},
                  {id: 'cashbook' as CounterTab, label: 'Cashbook'},
                  {id: 'pricing' as CounterTab, label: 'Supplier Prices'},
                  {id: 'imports' as CounterTab, label: 'Customs / Freight'},
                ]
              : []),
          ] as {id: CounterTab; label: string}[]
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id)}
            className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border transition-colors ${
              tab === t.id
                ? 'bg-ink text-white border-ink'
                : 'bg-surface border-line text-ink-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 0. Batch 3: Split-Payment POS, Warranty QR, Promos, PC Compat, Layaway, Reprint */}
      {tab === 'pos' && actor && onShowSlip && onToast && (
        <ShopPosPanel
          assets={assets}
          movements={movements}
          financialsMap={financials}
          promoCoupons={promoCoupons}
          layawayBookings={layawayBookings}
          activeEntity={activeEntity}
          actor={actor}
          onShowSlip={onShowSlip}
          onToast={onToast}
        />
      )}

      {/* 0b. Batch 4: Spec Vault, Cashier Shift, Bulk Quotes, Bulk Warranty, Queue, Loyalty */}
      {tab === 'care' && actor && onToast && (
        <CounterCarePanel
          assets={assets}
          serviceTickets={serviceTickets}
          customerSpecs={customerSpecs}
          cashierShifts={cashierShifts}
          loyaltyAccounts={loyaltyAccounts}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* 1. Quick Barcode / Serial Warranty Checker */}
      {tab === 'warranty' && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-lg p-5">
            <label className="text-xs font-semibold text-ink block mb-2">
              Scan or type Serial, IMEI, MAC, GPON SN, Tag, or PPPoE ID
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-ink-subtle absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                autoFocus
                value={warrantyQuery}
                onChange={(e) => setWarrantyQuery(e.target.value)}
                placeholder="e.g. SN-2025-8841, A4:2B:8C, HWTC1234, or RT-014"
                className="w-full pl-10 pr-4 py-3 min-h-[48px] border border-line rounded-lg text-sm font-mono bg-canvas text-ink"
              />
            </div>
          </div>

          {warrantyQuery && warrantyMatches.length === 0 && (
            <EmptyState icon={<Search className="w-5 h-5" />} title="No matching device" description="Check the tag or serial number and try again." />
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {warrantyMatches.map((a) => {
              const w = getWarrantyState(a.warrantyEnd);
              const fin = financials.get(a.id);
              const msg = `Warranty Status for ${a.name} (${a.assetTag}${a.serialNumber ? ` / S/N ${a.serialNumber}` : ''}): ${w.label}${a.warrantyEnd ? ` (${formatDualDate(a.warrantyEnd)})` : ''}.`;
              return (
                <div key={a.id} className="bg-surface border border-line rounded-lg p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-sm font-bold text-ink">{a.name}</p>
                      <p className="font-mono text-xs text-ink-muted">
                        {a.assetTag}
                        {a.serialNumber ? ` · S/N ${a.serialNumber}` : ''}
                      </p>
                    </div>
                    <span
                      className={`inline-flex items-center gap-1 font-mono text-xs font-bold ${
                        w.tone === 'nominal'
                          ? 'text-nominal'
                          : w.tone === 'caution'
                          ? 'text-caution'
                          : w.tone === 'alert'
                          ? 'text-alert'
                          : 'text-ink-subtle'
                      }`}
                    >
                      <ShieldCheck className="w-4 h-4" />
                      {w.tone === 'nominal' ? 'VALID' : w.tone === 'alert' ? 'EXPIRED' : w.tone === 'caution' ? 'SOON' : 'NONE'}
                    </span>
                  </div>
                  <div className="text-xs text-ink-muted grid grid-cols-2 gap-2 pt-2 border-t border-line">
                    <div>
                      <span className="text-ink-subtle block">Customer / Custodian</span>
                      <span className="font-medium text-ink">{a.subscriberName || a.assignedTo || 'Depot Stock'}</span>
                    </div>
                    <div>
                      <span className="text-ink-subtle block">Location</span>
                      <span className="font-medium text-ink">{a.locationName}</span>
                    </div>
                    <div className="col-span-2">
                      <span className="text-ink-subtle block">Warranty End (AD / BS)</span>
                      <span className="font-mono text-ink">{a.warrantyEnd ? formatDualDate(a.warrantyEnd) : 'Not recorded'}</span>
                    </div>
                    {isAdmin && fin?.purchaseDate && (
                      <div className="col-span-2">
                        <span className="text-ink-subtle block">Purchase Date (Admin)</span>
                        <span className="font-mono text-ink">{formatDualDate(fin.purchaseDate)}</span>
                      </div>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <a
                      href={buildWhatsAppUrl(a.subscriberPhone, msg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-nominal/40 bg-nominal/10 text-nominal text-xs font-medium"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Send Warranty Card
                    </a>
                    <a
                      href={buildSmsUrl(a.subscriberPhone, msg)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-surface-subtle text-ink text-xs font-medium"
                    >
                      <Send className="w-3.5 h-3.5" />
                      SMS
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 2. Customer Credit / Udharo & EMI Ledger (Admin-only) */}
      {tab === 'credit' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">Customer Credit (Udharo) &amp; EMI Plans</h3>
              <p className="text-xs text-ink-muted">Track partial payments, balances, due dates, and monthly installments.</p>
            </div>
            <button
              onClick={() => setCreditModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              New Udharo / EMI
            </button>
          </div>
          {creditEntries.length === 0 ? (
            <EmptyState
              icon={<Banknote className="w-5 h-5" />}
              title="No credit accounts yet"
              description="Record dealer credit, shop Udharo dues, or corporate EMI installment plans here."
            />
          ) : (
            <div className="space-y-3">
              {creditEntries.map((c) => {
                const due = Math.max(0, c.totalAmount - c.paidAmount);
                const overdue = c.dueDate && c.dueDate < todayIso && c.status !== 'paid';
                const reminderMsg = `Payment reminder from TagLedger: ${c.partyName}, balance due on ${c.referenceNo || c.kind.toUpperCase()} is ${formatCurrency(due, c.currency)}${c.dueDate ? ` (due ${c.dueDate})` : ''}. Thank you!`;
                return (
                  <div key={c.id} className="bg-surface border border-line rounded-lg p-4 space-y-2">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink flex items-center gap-2">
                          {c.partyName}
                          <span className="font-mono text-[10px] uppercase text-ink-subtle border border-line px-1.5 py-0.5 rounded">
                            {c.kind === 'emi' ? `EMI ${c.monthsPaid || 0}/${c.monthsTotal || 0}` : 'Udharo'}
                          </span>
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          {c.referenceNo || 'No ref'}{c.partyPhone ? ` · ${c.partyPhone}` : ''}
                          {c.dueDate ? ` · Due ${formatDualDate(c.dueDate)}` : ''}
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <p className={`text-sm font-bold ${due === 0 ? 'text-nominal' : overdue ? 'text-alert' : 'text-caution'}`}>
                          Due: {formatCurrency(due, c.currency)}
                        </p>
                        <p className="text-[11px] text-ink-subtle">
                          Paid {formatCurrency(c.paidAmount, c.currency)} / {formatCurrency(c.totalAmount, c.currency)}
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line text-xs">
                      {due > 0 && (
                        <>
                          <a
                            href={buildWhatsAppUrl(c.partyPhone, reminderMsg)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-nominal/40 bg-nominal/10 text-nominal font-medium"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            Remind
                          </a>
                          <button
                            onClick={() => {
                              setPayTarget(c);
                              setPayAmt(String(due));
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-accent text-white font-semibold"
                          >
                            <Banknote className="w-3.5 h-3.5" />
                            Record Payment
                          </button>
                        </>
                      )}
                      <button onClick={() => void onDeleteCredit(c.id)} className="text-alert p-1.5">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 3. Daily Counter Cashbook & Day-End Closing (Admin-only) */}
      {tab === 'cashbook' && isAdmin && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">Daily Counter Cashbook</h3>
              <p className="font-mono text-xs text-ink-muted">{formatDualDate(cashDate)}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                value={cashDate}
                onChange={(e) => setCashDate(e.target.value)}
                className="px-3 py-2 min-h-[40px] border border-line rounded-lg font-mono text-xs bg-surface text-ink"
              />
              <button
                onClick={() =>
                  downloadCsv(
                    `cashbook-${cashDate}.csv`,
                    ['Date (AD)', 'Date (BS)', 'Direction', 'Method', 'Category', 'Ref', 'Amount', 'Notes'],
                    dayEntries.map((e) => [
                      e.entryDate,
                      formatDualDate(e.entryDate).split(' · ')[1] || '',
                      e.direction,
                      PAYMENT_METHOD_LABELS[e.method],
                      e.category,
                      e.referenceNo,
                      e.direction === 'out' ? -e.amount : e.amount,
                      e.notes,
                    ])
                  )
                }
                className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] border border-line bg-surface rounded-lg text-xs font-medium text-ink"
              >
                <Download className="w-3.5 h-3.5" />
                Export
              </button>
              <button
                onClick={() => setCbModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Entry
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            <div className="bg-surface border border-line rounded-lg p-3">
              <span className="text-[11px] text-ink-subtle block">Cash Drawer</span>
              <span className="font-mono text-sm font-bold text-ink tabular-nums">
                {formatCurrency(dayTotals.cash - dayTotals.expenses, 'NPR')}
              </span>
            </div>
            <div className="bg-surface border border-line rounded-lg p-3">
              <span className="text-[11px] text-ink-subtle block">eSewa / Khalti / QR</span>
              <span className="font-mono text-sm font-bold text-accent tabular-nums">
                {formatCurrency(dayTotals.esewa_khalti, 'NPR')}
              </span>
            </div>
            <div className="bg-surface border border-line rounded-lg p-3">
              <span className="text-[11px] text-ink-subtle block">Bank Transfer</span>
              <span className="font-mono text-sm font-bold text-ink tabular-nums">
                {formatCurrency(dayTotals.bank, 'NPR')}
              </span>
            </div>
            <div className="bg-surface border border-line rounded-lg p-3">
              <span className="text-[11px] text-ink-subtle block">Credit Sales</span>
              <span className="font-mono text-sm font-bold text-caution tabular-nums">
                {formatCurrency(dayTotals.credit, 'NPR')}
              </span>
            </div>
            <div className="bg-surface border border-line rounded-lg p-3">
              <span className="text-[11px] text-ink-subtle block">Expenses Out</span>
              <span className="font-mono text-sm font-bold text-alert tabular-nums">
                {formatCurrency(dayTotals.expenses, 'NPR')}
              </span>
            </div>
          </div>

          {dayEntries.length === 0 ? (
            <EmptyState icon={<Banknote className="w-5 h-5" />} title="No cashbook entries on this date" description="Add sales, collections, or expenses to balance your drawer." />
          ) : (
            <div className="bg-surface border border-line rounded-lg divide-y divide-line">
              {dayEntries.map((e) => (
                <div key={e.id} className="px-4 py-3 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {e.direction === 'in' ? (
                      <ArrowDownLeft className="w-4 h-4 text-nominal shrink-0" />
                    ) : (
                      <ArrowUpRight className="w-4 h-4 text-alert shrink-0" />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-ink truncate">
                        {e.category} <span className="text-ink-subtle font-normal">· {PAYMENT_METHOD_LABELS[e.method]}</span>
                      </p>
                      <p className="text-[11px] text-ink-muted truncate">
                        {e.referenceNo ? `${e.referenceNo} · ` : ''}{e.notes || '—'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 shrink-0">
                    <span className={`font-mono font-bold tabular-nums ${e.direction === 'in' ? 'text-nominal' : 'text-alert'}`}>
                      {e.direction === 'in' ? '+' : '−'}{formatCurrency(e.amount, e.currency)}
                    </span>
                    <button onClick={() => void onDeleteCashbook(e.id)} className="text-alert">
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 4. AMC (Annual Maintenance Contract) Tracker */}
      {tab === 'amc' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">AMC Contracts</h3>
              <p className="text-xs text-ink-muted">Office &amp; school service agreements, covered serials, renewals, and visit counts.</p>
            </div>
            {isAdmin && (
              <button
                onClick={() => setAmcModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" />
                New AMC
              </button>
            )}
          </div>
          {amcContracts.length === 0 ? (
            <EmptyState icon={<ShieldCheck className="w-5 h-5" />} title="No AMC contracts" description="Add annual maintenance contracts to track covered serials and visits." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {amcContracts.map((a) => {
                const expired = a.renewalDate && a.renewalDate < todayIso;
                const msg = `AMC Notice for ${a.clientName}: Renewal date is ${a.renewalDate}. Visits used: ${a.visitsUsed}/${a.visitsIncluded}.`;
                return (
                  <div key={a.id} className="bg-surface border border-line rounded-lg p-4 space-y-2.5 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-bold text-ink flex items-center gap-1.5">
                          <Building2 className="w-4 h-4 text-accent" />
                          {a.clientName}
                        </p>
                        <p className="font-mono text-[11px] text-ink-muted">
                          Renews: {formatDualDate(a.renewalDate)}
                        </p>
                      </div>
                      <span className={`font-mono font-semibold text-[11px] ${expired ? 'text-alert' : 'text-nominal'}`}>
                        {expired ? 'EXPIRED' : 'ACTIVE'}
                      </span>
                    </div>
                    <p className="text-ink-muted">
                      Visits: <strong className="font-mono text-ink">{a.visitsUsed} / {a.visitsIncluded}</strong>
                      {a.contractValue ? ` · Value: ${formatCurrency(a.contractValue, 'NPR')}` : ''}
                    </p>
                    <div className="flex flex-wrap gap-1">
                      {a.coveredSerials.map((s) => (
                        <span key={s} className="font-mono text-[10px] bg-surface-subtle border border-line px-1.5 py-0.5 rounded">
                          {s}
                        </span>
                      ))}
                    </div>
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                      <a
                        href={buildWhatsAppUrl(a.clientPhone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-nominal/40 bg-nominal/10 text-nominal font-medium"
                      >
                        <MessageCircle className="w-3 h-3" />
                        Notify
                      </a>
                      <button
                        onClick={() => void onLogAmcVisit(a.id, a.visitsUsed + 1)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-line bg-surface-subtle text-ink font-semibold"
                      >
                        <BadgeCheck className="w-3 h-3 text-accent" />
                        +1 Visit
                      </button>
                      {isAdmin && (
                        <button onClick={() => void onDeleteAmc(a.id)} className="text-alert p-1">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 5. Trade-In / Buyback Used Hardware Intake */}
      {tab === 'tradein' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <form
            className="bg-surface border border-line rounded-lg p-5 space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              const targetLoc = locations.find((l) => l.id === tiLocation) || locations[0];
              if (!targetLoc) return;
              const tag = normalizeAssetTag(tiTag || `TI-${Date.now().toString(36).slice(-4)}`);
              setSaving(true);
              try {
                await onRegisterTradeIn({
                  assetTag: tag,
                  qrPayload: makeQrPayload(tag),
                  name: tiName,
                  category: tiCategory,
                  manufacturer: '',
                  model: 'Used Trade-In',
                  serialNumber: tiSerial,
                  isSerialized: true,
                  quantity: 1,
                  locationId: targetLoc.id,
                  locationName: targetLoc.name,
                  condition: tiCond,
                  warrantyEnd: '',
                  isTradeIn: true,
                  tradeInIdNote: tiIdNote,
                  buybackCostNote: tiCostNote,
                  notes: `Trade-in / buyback (${tiCond}). Seller ID: ${tiIdNote || 'N/A'}`,
                  referenceNo: generateReferenceNo('grn'),
                });
                setTiName('');
                setTiTag('');
                setTiSerial('');
                setTiIdNote('');
                setTiCostNote('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <h3 className="font-display text-sm font-bold text-ink flex items-center gap-2">
              <Repeat className="w-4 h-4 text-accent" />
              Trade-In / Buyback Intake
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Device Name *</span>
                <input required value={tiName} onChange={(e) => setTiName(e.target.value)} placeholder="Dell Latitude 5420" className="w-full px-3 py-2 border border-line rounded-lg" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Asset Tag</span>
                <input value={tiTag} onChange={(e) => setTiTag(e.target.value)} placeholder="TI-104" className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Category</span>
                <select value={tiCategory} onChange={(e) => setTiCategory(e.target.value as AssetCategory)} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  <option value="laptop">Laptop / PC</option>
                  <option value="cpe">Router / ONT</option>
                  <option value="monitor">Monitor / CCTV</option>
                  <option value="network">Switch / Network</option>
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Condition Grade</span>
                <select value={tiCond} onChange={(e) => setTiCond(e.target.value as 'good' | 'fair' | 'damaged')} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  <option value="good">Grade A / Good</option>
                  <option value="fair">Grade B / Fair</option>
                  <option value="damaged">Needs Repair</option>
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Serial Number</span>
                <input value={tiSerial} onChange={(e) => setTiSerial(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Intake Location</span>
                <select value={tiLocation} onChange={(e) => setTiLocation(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>{l.name}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Seller Name / ID Note</span>
                <input value={tiIdNote} onChange={(e) => setTiIdNote(e.target.value)} placeholder="Citizenship / License note" className="w-full px-3 py-2 border border-line rounded-lg" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Buyback Cost Note</span>
                <input value={tiCostNote} onChange={(e) => setTiCostNote(e.target.value)} placeholder="NPR 18,000" className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <button disabled={saving} type="submit" className="w-full py-2.5 min-h-[42px] bg-accent hover:bg-accent-hover text-white font-semibold rounded-lg inline-flex items-center justify-center gap-1.5">
              <PackagePlus className="w-4 h-4" />
              {saving ? 'Logging…' : 'Log Used Hardware'}
            </button>
          </form>

          <div className="space-y-2.5">
            <h3 className="font-display text-sm font-bold text-ink">Active Trade-In Stock ({tradeInAssets.length})</h3>
            {tradeInAssets.length === 0 ? (
              <EmptyState icon={<Repeat className="w-5 h-5" />} title="No trade-ins logged" description="Second-hand hardware bought back from customers appears here." />
            ) : (
              tradeInAssets.map((a) => (
                <div key={a.id} className="bg-surface border border-line rounded-lg p-3.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <p className="font-semibold text-ink">{a.name}</p>
                    <span className="font-mono text-ink-muted">{a.assetTag}</span>
                  </div>
                  <p className="text-ink-muted mt-1">
                    Condition: <strong className="capitalize text-ink">{a.condition}</strong>
                    {a.buybackCostNote ? ` · Buyback: ${a.buybackCostNote}` : ''}
                  </p>
                  {a.tradeInIdNote && <p className="text-[11px] text-ink-subtle mt-0.5">ID Note: {a.tradeInIdNote}</p>}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* 6. Supplier Price History & Comparison (Admin-only) */}
      {tab === 'pricing' && isAdmin && (
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-accent" />
              Supplier Price History &amp; Comparison
            </h3>
            <p className="text-xs text-ink-muted">Lowest quoted/PO landed rate per SKU across suppliers with hike alerts.</p>
          </div>
          {supplierPriceHistory.length === 0 ? (
            <EmptyState icon={<TrendingUp className="w-5 h-5" />} title="No PO pricing history yet" description="Create Supplier POs in ISP & Shop → Quotes/POs to compare distributor prices." />
          ) : (
            <div className="space-y-3">
              {supplierPriceHistory.map((item) => (
                <div key={item.assetId} className="bg-surface border border-line rounded-lg p-4 text-xs">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <div>
                      <p className="font-semibold text-ink">{item.name}</p>
                      <p className="font-mono text-[11px] text-ink-muted">{item.tag}</p>
                    </div>
                    {item.hikePct >= 10 && (
                      <span className="font-mono text-[11px] font-bold text-alert">
                        +{item.hikePct}% SPREAD
                      </span>
                    )}
                  </div>
                  <div className="divide-y divide-line">
                    {item.rows.map((r, i) => (
                      <div key={`${r.docNo}-${i}`} className="py-1.5 flex items-center justify-between">
                        <span className="text-ink-muted">{r.vendor} <span className="font-mono text-[10px]">({r.docNo})</span></span>
                        <span className={`font-mono font-semibold tabular-nums ${r.rate === item.minRate ? 'text-nominal' : 'text-ink'}`}>
                          {formatCurrency(r.rate, r.currency)}{r.rate === item.minRate ? ' · LOWEST' : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 7. Import Batch / Customs Doc Vault & Freight Allocator (Admin-only) */}
      {tab === 'imports' && isAdmin && (
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <Lock className="w-4 h-4 text-ink-subtle" />
              Import Batch &amp; Freight Cost Allocator
            </h3>
            <p className="text-xs text-ink-muted">
              Distribute LC, shipping, and customs charges recorded on a PO evenly across every item in the shipment.
            </p>
          </div>
          {poWithFreight.length === 0 ? (
            <EmptyState icon={<Building2 className="w-5 h-5" />} title="No purchase orders found" description="Create a Supplier PO with freight/customs info to allocate landed cost." />
          ) : (
            <div className="space-y-3">
              {poWithFreight.map((o) => {
                const totalUnits = o.items.reduce((s, i) => s + Math.max(1, i.qty), 0);
                const perUnit = Number(o.freightCostTotal || 0) / Math.max(1, totalUnits);
                return (
                  <div key={o.id} className="bg-surface border border-line rounded-lg p-4 text-xs flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-mono font-bold text-ink">{o.docNo} · {o.partyName}</p>
                      <p className="text-ink-muted mt-0.5">
                        {o.items.length} SKU(s) · {totalUnits} units · Freight:{' '}
                        <strong className="font-mono text-ink">{formatCurrency(o.freightCostTotal || 0, o.currency)}</strong>
                        {o.customsDocRef ? ` · Customs: ${o.customsDocRef}` : ''}
                      </p>
                    </div>
                    <button
                      disabled={!o.freightCostTotal || o.freightCostTotal <= 0}
                      onClick={() => void onAllocateFreight(o)}
                      className="px-3 py-2 rounded-lg bg-ink text-white font-semibold disabled:opacity-40"
                    >
                      Allocate +{formatCurrency(perUnit, o.currency)}/unit
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: New Cashbook Entry */}
      {cbModal && (
        <ModalShell title="Add Cashbook Entry" onClose={() => setCbModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onCreateCashbook({
                  entryDate: cashDate,
                  direction: cbDir,
                  method: cbMethod,
                  amount: Number(cbAmount) || 0,
                  currency: 'NPR',
                  category: cbCategory,
                  referenceNo: cbRef,
                  notes: cbNotes,
                });
                setCbModal(false);
                setCbAmount('');
                setCbRef('');
                setCbNotes('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Type</span>
                <select value={cbDir} onChange={(e) => setCbDir(e.target.value as 'in' | 'out')} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  <option value="in">Money In (Sale / Collection)</option>
                  <option value="out">Money Out (Expense / Payout)</option>
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Payment Method</span>
                <select value={cbMethod} onChange={(e) => setCbMethod(e.target.value as PaymentMethod)} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Amount (NPR) *</span>
                <input required type="number" min={0} step="0.01" value={cbAmount} onChange={(e) => setCbAmount(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Category</span>
                <input value={cbCategory} onChange={(e) => setCbCategory(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Invoice / Ref #</span>
              <input value={cbRef} onChange={(e) => setCbRef(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
            </label>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <input value={cbNotes} onChange={(e) => setCbNotes(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
            </label>
            <button disabled={saving} type="submit" className="w-full py-2.5 min-h-[42px] bg-accent text-white font-semibold rounded-lg">
              {saving ? 'Saving…' : 'Save Entry'}
            </button>
          </form>
        </ModalShell>
      )}

      {/* Modal: New Udharo / EMI */}
      {creditModal && (
        <ModalShell title="New Credit (Udharo) / EMI Account" onClose={() => setCreditModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onCreateCredit({
                  partyName: crName,
                  partyPhone: crPhone,
                  kind: crKind,
                  referenceNo: crRef,
                  totalAmount: Number(crTotal) || 0,
                  paidAmount: Number(crPaid) || 0,
                  currency: 'NPR',
                  dueDate: crDue,
                  monthsTotal: crKind === 'emi' ? Number(crMonths) || 6 : undefined,
                  notes: crNotes,
                });
                setCreditModal(false);
                setCrName('');
                setCrPhone('');
                setCrTotal('');
                setCrPaid('0');
                setCrRef('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Customer / Dealer *</span>
                <input required value={crName} onChange={(e) => setCrName(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Phone</span>
                <input value={crPhone} onChange={(e) => setCrPhone(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Account Type</span>
                <select value={crKind} onChange={(e) => setCrKind(e.target.value as 'udharo' | 'emi')} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                  <option value="udharo">Credit / Udharo</option>
                  <option value="emi">Installment / EMI Plan</option>
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Ref / Invoice</span>
                <input value={crRef} onChange={(e) => setCrRef(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Total Amount (NPR) *</span>
                <input required type="number" min={0} value={crTotal} onChange={(e) => setCrTotal(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Paid Upfront</span>
                <input type="number" min={0} value={crPaid} onChange={(e) => setCrPaid(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Due Date</span>
                <input type="date" value={crDue} onChange={(e) => setCrDue(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              {crKind === 'emi' && (
                <label className="block">
                  <span className="text-ink-muted block mb-1">Total Months</span>
                  <input type="number" min={2} max={60} value={crMonths} onChange={(e) => setCrMonths(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
                </label>
              )}
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <input value={crNotes} onChange={(e) => setCrNotes(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
            </label>
            <button disabled={saving} type="submit" className="w-full py-2.5 min-h-[42px] bg-accent text-white font-semibold rounded-lg">
              {saving ? 'Saving…' : 'Create Credit Account'}
            </button>
          </form>
        </ModalShell>
      )}

      {/* Modal: Record Payment */}
      {payTarget && (
        <ModalShell title={`Record Payment — ${payTarget.partyName}`} onClose={() => setPayTarget(null)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onRecordPayment(payTarget, Number(payAmt) || 0, payMethod, payNote);
                setPayTarget(null);
                setPayNote('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <label className="block">
              <span className="text-ink-muted block mb-1">Amount ({payTarget.currency})</span>
              <input required type="number" min={1} step="0.01" value={payAmt} onChange={(e) => setPayAmt(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
            </label>
            <label className="block">
              <span className="text-ink-muted block mb-1">Method</span>
              <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as PaymentMethod)} className="w-full px-3 py-2 border border-line rounded-lg bg-surface">
                {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>{v}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-ink-muted block mb-1">Note</span>
              <input value={payNote} onChange={(e) => setPayNote(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
            </label>
            <button disabled={saving} type="submit" className="w-full py-2.5 min-h-[42px] bg-accent text-white font-semibold rounded-lg">
              {saving ? 'Recording…' : 'Confirm Payment'}
            </button>
          </form>
        </ModalShell>
      )}

      {/* Modal: New AMC Contract */}
      {amcModal && (
        <ModalShell title="New AMC Contract" onClose={() => setAmcModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onCreateAmc({
                  clientName: amcClient,
                  clientPhone: amcPhone,
                  coveredSerials: amcSerials.split(',').map((s) => s.trim()).filter(Boolean),
                  startDate: amcStart,
                  renewalDate: amcRenew,
                  visitsIncluded: Number(amcVisits) || 4,
                  contractValue: amcVal ? Number(amcVal) : undefined,
                  notes: amcNotes,
                });
                setAmcModal(false);
                setAmcClient('');
                setAmcSerials('');
                setAmcNotes('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Client / Office *</span>
                <input required value={amcClient} onChange={(e) => setAmcClient(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Phone</span>
                <input value={amcPhone} onChange={(e) => setAmcPhone(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Covered Serials / Tags (comma separated)</span>
              <input value={amcSerials} onChange={(e) => setAmcSerials(e.target.value)} placeholder="PC-01, CCTV-NVR-02, RT-08" className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Start Date</span>
                <input type="date" value={amcStart} onChange={(e) => setAmcStart(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Renewal Date *</span>
                <input required type="date" value={amcRenew} onChange={(e) => setAmcRenew(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Visits Included</span>
                <input type="number" min={1} value={amcVisits} onChange={(e) => setAmcVisits(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Contract Value (NPR)</span>
                <input type="number" min={0} value={amcVal} onChange={(e) => setAmcVal(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg font-mono" />
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <input value={amcNotes} onChange={(e) => setAmcNotes(e.target.value)} className="w-full px-3 py-2 border border-line rounded-lg" />
            </label>
            <button disabled={saving} type="submit" className="w-full py-2.5 min-h-[42px] bg-accent text-white font-semibold rounded-lg">
              {saving ? 'Saving…' : 'Create AMC'}
            </button>
          </form>
        </ModalShell>
      )}
    </div>
  );
};
