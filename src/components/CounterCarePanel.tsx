import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  Award,
  Copy,
  FileSearch,
  Layers,
  MessageCircle,
  Printer,
  Server,
  Ticket,
  Trash2,
  Wallet,
} from 'lucide-react';
import {
  adjustLoyaltyPoints,
  assignTicketToken,
  createCashierShift,
  createCustomerSpec,
  createLoyaltyAccount,
  deleteCashierShift,
  deleteCustomerSpec,
  deleteLoyaltyAccount,
} from '../lib/batch4Service';
import {buildWhatsAppUrl} from '../lib/comms';
import {formatCurrency, getWarrantyState} from '../lib/format';
import {
  ActorInfo,
  AssetRecord,
  CashierShiftRecord,
  CustomerSpecRecord,
  CustomerSpecType,
  LoyaltyAccountRecord,
  SERVICE_STATUS_META,
  ServiceTicketRecord,
  ToastMessage,
} from '../types';
import {EmptyState} from './UI';

type CareSubTab = 'specs' | 'shifts' | 'bulk_quote' | 'bulk_warranty' | 'tokens' | 'loyalty';

interface CounterCarePanelProps {
  assets: AssetRecord[];
  serviceTickets: ServiceTicketRecord[];
  customerSpecs: CustomerSpecRecord[];
  cashierShifts: CashierShiftRecord[];
  loyaltyAccounts: LoyaltyAccountRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function CounterCarePanel({
  assets,
  serviceTickets,
  customerSpecs,
  cashierShifts,
  loyaltyAccounts,
  actor,
  onToast,
}: CounterCarePanelProps) {
  const [subTab, setSubTab] = useState<CareSubTab>('tokens');

  // #8 Customer PC / CCTV Spec Vault
  const [spName, setSpName] = useState('');
  const [spPhone, setSpPhone] = useState('');
  const [spType, setSpType] = useState<CustomerSpecType>('cctv');
  const [spSummary, setSpSummary] = useState('');
  const [spHint, setSpHint] = useState('');
  const [spTags, setSpTags] = useState('');

  // #10 Cashier Shift Handover & Opening Float (Admin)
  const [shCashier, setShCashier] = useState(actor.displayName);
  const [shFloat, setShFloat] = useState(5000);
  const [shDrops, setShDrops] = useState(0);
  const [shExpected, setShExpected] = useState(0);
  const [shCounted, setShCounted] = useState(0);
  const [shNotes, setShNotes] = useState('');

  // #11 Multi-Price-List Bulk Quote Generator (Budget / Standard / Pro)
  const [bqClient, setBqClient] = useState('');
  const [bqPhone, setBqPhone] = useState('');
  const [bqType, setBqType] = useState('CCTV Security Package');
  const [bqBudget, setBqBudget] = useState('4× 2MP Bullet + 4CH DVR + 500GB HDD');
  const [bqBudgetPrice, setBqBudgetPrice] = useState(24500);
  const [bqStd, setBqStd] = useState('4× 4MP IP Cam + 8CH NVR + 1TB HDD');
  const [bqStdPrice, setBqStdPrice] = useState(38500);
  const [bqPro, setBqPro] = useState('8× 5MP ColorVu + 16CH PoE NVR + 4TB HDD');
  const [bqProPrice, setBqProPrice] = useState(74000);

  const quoteProposalText = useMemo(
    () =>
      [
        `Proposal: ${bqType}`,
        bqClient ? `Prepared For: ${bqClient}` : '',
        '',
        `1) BUDGET — ${formatCurrency(bqBudgetPrice, 'NPR')}`,
        `   ${bqBudget}`,
        `2) STANDARD — ${formatCurrency(bqStdPrice, 'NPR')}`,
        `   ${bqStd}`,
        `3) PRO — ${formatCurrency(bqProPrice, 'NPR')}`,
        `   ${bqPro}`,
        '',
        'Valid for 15 days · Prices exclusive of 13% VAT unless noted.',
      ]
        .filter(Boolean)
        .join('\n'),
    [bqType, bqClient, bqBudget, bqBudgetPrice, bqStd, bqStdPrice, bqPro, bqProPrice]
  );

  // #12 Bulk Serial Warranty Verification Tool
  const [bulkInput, setBulkInput] = useState('');
  const bulkResults = useMemo(() => {
    const tokens = bulkInput
      .split(/[\r\n,;]+/)
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 200);
    if (tokens.length === 0) return [];
    return tokens.map((raw) => {
      const match = assets.find(
        (a) =>
          a.assetTag.toLowerCase() === raw ||
          a.serialNumber.toLowerCase() === raw ||
          (a.secondarySerial && a.secondarySerial.toLowerCase() === raw)
      );
      return {
        query: raw.toUpperCase(),
        match,
        warranty: match ? getWarrantyState(match.warrantyEnd) : null,
      };
    });
  }, [bulkInput, assets]);

  // #14 Loyalty Points & Referral Credits
  const [lyName, setLyName] = useState('');
  const [lyPhone, setLyPhone] = useState('');
  const [lySub, setLySub] = useState('');
  const [lyPts, setLyPts] = useState(100);
  const [lyRefs, setLyRefs] = useState(0);

  // #13 Service-Center Token / Repair Queue Board
  const activeTickets = useMemo(
    () => serviceTickets.filter((t) => t.status !== 'returned'),
    [serviceTickets]
  );

  const tabs: {id: CareSubTab; label: string; icon: React.ComponentType<{className?: string}>}[] = [
    {id: 'tokens', label: `Queue Board (${activeTickets.length})`, icon: Ticket},
    {id: 'bulk_warranty', label: 'Bulk Warranty', icon: FileSearch},
    {id: 'bulk_quote', label: '3-Tier Quote', icon: Layers},
    {id: 'specs', label: `Spec Vault (${customerSpecs.length})`, icon: Server},
    {id: 'loyalty', label: `Loyalty (${loyaltyAccounts.length})`, icon: Award},
    ...(actor.isAdmin ? [{id: 'shifts' as CareSubTab, label: `Shifts (${cashierShifts.length})`, icon: Wallet}] : []),
  ];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-1.5 pb-2 border-b border-line">
        {tabs.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors ${
                subTab === t.id
                  ? 'bg-ink text-white border-ink'
                  : 'bg-surface border-line text-ink-muted hover:text-ink'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* #13 Service-Center Token / Repair Queue Display */}
      {subTab === 'tokens' && (
        <div className="space-y-3">
          {activeTickets.length === 0 ? (
            <EmptyState icon={<Ticket className="w-5 h-5" />} title="Queue clear" description="Open an RMA / repair ticket in ISP Ops to display customer claim tokens here." />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              {[
                {label: 'Waiting / Intake', statuses: ['received'], tone: 'text-ink'},
                {label: 'Sent / Waiting Parts', statuses: ['sent_to_distributor'], tone: 'text-caution'},
                {label: 'Ready for Pickup', statuses: ['repaired', 'replaced'], tone: 'text-nominal'},
              ].map((col) => {
                const list = activeTickets.filter((t) => col.statuses.includes(t.status));
                return (
                  <div key={col.label} className="bg-surface border border-line rounded-sm p-3 space-y-2 md:col-span-1">
                    <div className="flex items-center justify-between border-b border-line pb-1.5">
                      <span className={`text-xs font-semibold ${col.tone}`}>{col.label}</span>
                      <span className="font-mono text-xs text-ink-subtle tabular-nums">{list.length}</span>
                    </div>
                    {list.length === 0 ? (
                      <p className="text-[11px] text-ink-subtle py-2">None</p>
                    ) : (
                      list.map((t, idx) => (
                        <div key={t.id} className="p-2.5 bg-surface-subtle border border-line rounded-md text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-sm font-bold text-ink">{t.tokenNo || `T-${String(idx + 1).padStart(2, '0')}`}</span>
                            {!t.tokenNo && (
                              <button
                                type="button"
                                onClick={async () => {
                                  const tok = `T-${String(activeTickets.indexOf(t) + 1).padStart(2, '0')}`;
                                  await assignTicketToken(t.id, tok);
                                  onToast({tone: 'success', title: `Assigned token ${tok}`});
                                }}
                                className="text-[10px] font-medium text-accent hover:underline"
                              >
                                Lock Token
                              </button>
                            )}
                          </div>
                          <p className="font-medium text-ink truncate">{t.assetName}</p>
                          <p className="text-[11px] text-ink-subtle truncate">{t.customerName || t.assetTag} · {SERVICE_STATUS_META[t.status].label}</p>
                        </div>
                      ))
                    )}
                  </div>
                );
              })}
              <div className="bg-surface border border-line rounded-sm p-4 flex flex-col justify-between text-xs">
                <div>
                  <p className="font-semibold text-ink">Counter Display Board</p>
                  <p className="text-ink-muted mt-1">Show this screen on your service desk monitor so customers can track token readiness without asking staff.</p>
                </div>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 min-h-[38px] px-3 border border-line rounded-md font-medium hover:bg-surface-subtle"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Token Board
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* #12 Bulk Serial Warranty Verification Tool */}
      {subTab === 'bulk_warranty' && (
        <div className="space-y-3">
          <div className="bg-surface border border-line rounded-sm p-4 space-y-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-ink">Paste 20–200 Serial Numbers or Asset Tags (one per line or CSV)</span>
              <label className="px-2.5 py-1 border border-line rounded-md cursor-pointer hover:bg-surface-subtle">
                Upload CSV/TXT
                <input
                  type="file"
                  accept=".csv,.txt"
                  className="sr-only"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const text = await f.text();
                    setBulkInput(text);
                  }}
                />
              </label>
            </div>
            <textarea
              rows={4}
              value={bulkInput}
              onChange={(e) => setBulkInput(e.target.value)}
              placeholder="TLG-LAP-001&#10;SN-88392019&#10;TLG-ONT-004"
              className="w-full p-3 font-mono bg-surface-subtle border border-line rounded-md"
            />
            {bulkResults.length > 0 && (
              <div className="flex items-center justify-between pt-1">
                <span className="text-ink-muted font-mono tabular-nums">
                  Checked {bulkResults.length} · Matched {bulkResults.filter((r) => r.match).length}
                </span>
                <button
                  type="button"
                  onClick={() => window.print()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-ink text-white rounded-md font-medium"
                >
                  <Printer className="w-3.5 h-3.5" /> Print Certificate
                </button>
              </div>
            )}
          </div>

          {bulkResults.length > 0 && (
            <div className="print-surface bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Input Serial / Tag</th>
                    <th className="p-3">Asset</th>
                    <th className="p-3">Warranty End</th>
                    <th className="p-3">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {bulkResults.map((r, i) => (
                    <tr key={`${r.query}-${i}`}>
                      <td className="p-3 font-mono font-semibold text-ink">{r.query}</td>
                      <td className="p-3">{r.match ? `${r.match.assetTag} — ${r.match.name}` : <span className="text-ink-subtle">Not Found</span>}</td>
                      <td className="p-3 font-mono tabular-nums">{r.match?.warrantyEnd || '—'}</td>
                      <td className={`p-3 font-semibold ${r.warranty?.tone === 'nominal' ? 'text-nominal' : r.warranty?.tone === 'caution' ? 'text-caution' : 'text-alert'}`}>
                        {r.warranty ? r.warranty.label : 'Unverified'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #11 Multi-Price-List Bulk Quote Generator (Budget / Standard / Pro) */}
      {subTab === 'bulk_quote' && (
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="bg-surface border border-line rounded-sm p-4 space-y-2.5">
            <p className="font-semibold text-ink">3-Tier Package Proposal Builder</p>
            <div className="grid grid-cols-2 gap-2">
              <input value={bqClient} onChange={(e) => setBqClient(e.target.value)} placeholder="School / Office Name" className="min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input value={bqPhone} onChange={(e) => setBqPhone(e.target.value)} placeholder="WhatsApp Phone" className="min-h-[36px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </div>
            <input value={bqType} onChange={(e) => setBqType(e.target.value)} placeholder="Package Title" className="w-full min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            <div className="grid grid-cols-3 gap-2 items-center">
              <input value={bqBudget} onChange={(e) => setBqBudget(e.target.value)} className="col-span-2 min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input type="number" value={bqBudgetPrice} onChange={(e) => setBqBudgetPrice(Number(e.target.value) || 0)} className="min-h-[36px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </div>
            <div className="grid grid-cols-3 gap-2 items-center">
              <input value={bqStd} onChange={(e) => setBqStd(e.target.value)} className="col-span-2 min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input type="number" value={bqStdPrice} onChange={(e) => setBqStdPrice(Number(e.target.value) || 0)} className="min-h-[36px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </div>
            <div className="grid grid-cols-3 gap-2 items-center">
              <input value={bqPro} onChange={(e) => setBqPro(e.target.value)} className="col-span-2 min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input type="number" value={bqProPrice} onChange={(e) => setBqProPrice(Number(e.target.value) || 0)} className="min-h-[36px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </div>
          </div>
          <div className="bg-surface border border-line rounded-sm p-4 flex flex-col justify-between space-y-3">
            <pre className="whitespace-pre-wrap font-mono text-[11px] bg-surface-subtle border border-line rounded-md p-3 text-ink">
              {quoteProposalText}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(quoteProposalText);
                    onToast({tone: 'success', title: 'Proposal copied to clipboard'});
                  } catch {
                    onToast({tone: 'warning', title: 'Copy failed'});
                  }
                }}
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 border border-line rounded-md font-medium hover:bg-surface-subtle"
              >
                <Copy className="w-3.5 h-3.5" /> Copy
              </button>
              <a
                href={buildWhatsAppUrl(bqPhone, quoteProposalText)}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 min-h-[38px] px-3 bg-nominal/10 border border-nominal/40 text-nominal rounded-md font-medium"
              >
                <MessageCircle className="w-3.5 h-3.5" /> Send WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* #8 Customer PC / CCTV Spec Vault */}
      {subTab === 'specs' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!spName.trim() || !spSummary.trim()) return;
              await createCustomerSpec(
                {
                  customerName: spName,
                  customerPhone: spPhone,
                  systemType: spType,
                  specSummary: spSummary,
                  upgradeHint: spHint,
                  assetTags: spTags,
                  notes: '',
                },
                actor
              );
              setSpName('');
              setSpPhone('');
              setSpSummary('');
              setSpHint('');
              setSpTags('');
              onToast({tone: 'success', title: 'Customer spec sheet saved'});
            }}
            className="bg-surface border border-line rounded-sm p-4 space-y-2.5 text-xs"
          >
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
              <input required value={spName} onChange={(e) => setSpName(e.target.value)} placeholder="Customer Name *" className="min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input value={spPhone} onChange={(e) => setSpPhone(e.target.value)} placeholder="Phone" className="min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              <select value={spType} onChange={(e) => setSpType(e.target.value as CustomerSpecType)} className="min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="cctv">CCTV Install</option>
                <option value="pc_build">Custom PC Build</option>
                <option value="network">Office Network</option>
                <option value="server">Server / NAS</option>
                <option value="other">Other</option>
              </select>
              <input value={spTags} onChange={(e) => setSpTags(e.target.value)} placeholder="Linked Asset Tags" className="min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input required value={spSummary} onChange={(e) => setSpSummary(e.target.value)} placeholder="Specs (e.g. 6× cam, 2TB HDD, RAM slots 2/4 used) *" className="sm:col-span-2 min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              <input value={spHint} onChange={(e) => setSpHint(e.target.value)} placeholder="Upgrade note / hint" className="min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </div>
            <button type="submit" className="min-h-[38px] px-4 bg-accent text-white font-semibold rounded-md">Save Spec Sheet</button>
          </form>

          {customerSpecs.length === 0 ? (
            <EmptyState icon={<Server className="w-5 h-5" />} title="No customer spec sheets" description="Save buyer PC builds and CCTV camera layouts for instant future upgrade quotes." />
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {customerSpecs.map((s) => (
                <div key={s.id} className="bg-surface border border-line rounded-sm p-4 text-xs space-y-1">
                  <div className="flex items-start justify-between">
                    <div>
                      <p className="font-semibold text-ink">{s.customerName} <span className="font-mono text-[10px] uppercase text-accent ml-1">{s.systemType}</span></p>
                      <p className="font-mono text-[11px] text-ink-subtle">{s.customerPhone || '—'}{s.assetTags ? ` · ${s.assetTags}` : ''}</p>
                    </div>
                    {actor.isAdmin && (
                      <button type="button" onClick={() => void deleteCustomerSpec(s.id)} className="text-ink-subtle hover:text-alert">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <p className="text-ink-muted">{s.specSummary}</p>
                  {s.upgradeHint && <p className="text-[11px] text-nominal">Upgrade path: {s.upgradeHint}</p>}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* #14 Loyalty Points & Referral Credits */}
      {subTab === 'loyalty' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!lyName.trim()) return;
              await createLoyaltyAccount(
                {
                  customerName: lyName,
                  customerPhone: lyPhone,
                  subscriberId: lySub,
                  pointsBalance: lyPts,
                  referralCount: lyRefs,
                  creditValue: lyPts,
                  notes: '',
                },
                actor
              );
              setLyName('');
              setLyPhone('');
              setLySub('');
              onToast({tone: 'success', title: 'Loyalty account added'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Customer *</span>
              <input required value={lyName} onChange={(e) => setLyName(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Phone</span>
              <input value={lyPhone} onChange={(e) => setLyPhone(e.target.value)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">PPPoE ID</span>
              <input value={lySub} onChange={(e) => setLySub(e.target.value)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Points</span>
              <input type="number" min={0} value={lyPts} onChange={(e) => setLyPts(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Referrals</span>
              <input type="number" min={0} value={lyRefs} onChange={(e) => setLyRefs(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Add Member</button>
          </form>

          {loyaltyAccounts.length === 0 ? (
            <EmptyState icon={<Award className="w-5 h-5" />} title="No loyalty accounts" description="Reward referrals with bill credits or shop discount points." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Customer</th>
                    <th className="p-3">PPPoE / Phone</th>
                    <th className="p-3 text-right">Points</th>
                    <th className="p-3 text-right">Referrals</th>
                    <th className="p-3 text-right">Quick Adjust</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {loyaltyAccounts.map((acc) => (
                    <tr key={acc.id}>
                      <td className="p-3 font-medium text-ink">{acc.customerName}</td>
                      <td className="p-3 font-mono text-ink-muted">{[acc.subscriberId, acc.customerPhone].filter(Boolean).join(' · ') || '—'}</td>
                      <td className="p-3 text-right font-mono font-semibold text-nominal tabular-nums">{acc.pointsBalance}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{acc.referralCount}</td>
                      <td className="p-3 text-right space-x-1.5">
                        <button
                          type="button"
                          onClick={() => void adjustLoyaltyPoints(acc.id, acc.pointsBalance + 250, acc.referralCount + 1, acc.creditValue + 250)}
                          className="px-2 py-1 text-[11px] border border-nominal/40 text-nominal rounded hover:bg-nominal/10"
                        >
                          +1 Referral (+250)
                        </button>
                        {actor.isAdmin && (
                          <button type="button" onClick={() => void deleteLoyaltyAccount(acc.id)} className="text-ink-subtle hover:text-alert ml-1">
                            <Trash2 className="w-3.5 h-3.5 inline" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #10 Cashier Shift Handover & Opening Float (Admin) */}
      {subTab === 'shifts' && actor.isAdmin && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await createCashierShift(
                {
                  shiftDate: localDateIso(),
                  cashierName: shCashier || actor.displayName,
                  openingFloat: shFloat,
                  cashDropsToSafe: shDrops,
                  expectedCloseCash: shExpected,
                  countedCloseCash: shCounted,
                  currency: 'NPR',
                  notes: shNotes,
                },
                actor
              );
              setShDrops(0);
              setShExpected(0);
              setShCounted(0);
              setShNotes('');
              onToast({tone: 'success', title: 'Cashier shift closed & logged'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Cashier</span>
              <input value={shCashier} onChange={(e) => setShCashier(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Opening Float</span>
              <input type="number" min={0} value={shFloat} onChange={(e) => setShFloat(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Safe Drops</span>
              <input type="number" min={0} value={shDrops} onChange={(e) => setShDrops(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Expected Close</span>
              <input type="number" min={0} value={shExpected} onChange={(e) => setShExpected(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Blind Counted</span>
              <input type="number" min={0} value={shCounted} onChange={(e) => setShCounted(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Close Shift</button>
          </form>

          {cashierShifts.length === 0 ? (
            <EmptyState icon={<Wallet className="w-5 h-5" />} title="No cashier shifts logged" description="Record morning float, safe drops, and blind drawer counts at every shift handover." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">Cashier</th>
                    <th className="p-3 text-right">Float</th>
                    <th className="p-3 text-right">Safe Drop</th>
                    <th className="p-3 text-right">Counted / Exp</th>
                    <th className="p-3 text-right">Variance</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {cashierShifts.map((s) => (
                    <tr key={s.id}>
                      <td className="p-3 font-mono tabular-nums">{s.shiftDate}</td>
                      <td className="p-3 font-medium text-ink">{s.cashierName}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(s.openingFloat, s.currency)}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(s.cashDropsToSafe, s.currency)}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(s.countedCloseCash, s.currency)} / {formatCurrency(s.expectedCloseCash, s.currency)}</td>
                      <td className={`p-3 text-right font-mono font-semibold tabular-nums ${s.variance === 0 ? 'text-nominal' : s.variance < 0 ? 'text-alert' : 'text-caution'}`}>
                        {s.variance > 0 ? `+${s.variance}` : s.variance}
                      </td>
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => void deleteCashierShift(s.id)} className="text-ink-subtle hover:text-alert">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
