import {localDateIso} from '../lib/format';
import {useMemo, useState} from 'react';
import {
  Award,
  Building2,
  CalendarClock,
  Download,
  History,
  MessageCircle,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  ActorInfo,
  createSubscription,
  createTaxEntity,
  deleteSubscription,
  deleteTaxEntity,
  renewSubscription,
  setDefaultTaxEntity,
} from '../lib/inventoryService';
import {buildWhatsAppUrl} from '../lib/comms';
import {addDaysIso, downloadCsv, formatCurrency, formatTimestamp, isLowStock} from '../lib/format';
import {
  AssetRecord,
  CashbookEntryRecord,
  ChangeDiffRecord,
  CreditLedgerEntryRecord,
  MovementRecord,
  ServiceTicketRecord,
  SubscriptionBillingCycle,
  SubscriptionRecord,
  SubscriptionType,
  TaxEntityRecord,
  TechSettlementRecord,
  ToastMessage,
} from '../types';
import {EmptyState} from './UI';

type EntSubTab = 'subs' | 'commission' | 'digest' | 'entities' | 'backup';

interface EnterpriseAdminPanelProps {
  assets: AssetRecord[];
  movements: MovementRecord[];
  tickets: ServiceTicketRecord[];
  cashbook: CashbookEntryRecord[];
  creditLedger: CreditLedgerEntryRecord[];
  settlements: TechSettlementRecord[];
  subscriptions: SubscriptionRecord[];
  taxEntities: TaxEntityRecord[];
  changeDiffs: ChangeDiffRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function EnterpriseAdminPanel({
  assets,
  movements,
  tickets,
  cashbook,
  creditLedger,
  settlements,
  subscriptions,
  taxEntities,
  changeDiffs,
  actor,
  onToast,
}: EnterpriseAdminPanelProps) {
  const [subTab, setSubTab] = useState<EntSubTab>('digest');

  // #21 Recurring Subscriptions
  const [subName, setSubName] = useState('');
  const [subVendor, setSubVendor] = useState('');
  const [subType, setSubType] = useState<SubscriptionType>('license');
  const [subAssignee, setSubAssignee] = useState('');
  const [subRenewal, setSubRenewal] = useState(addDaysIso(30));
  const [subCost, setSubCost] = useState(0);
  const [subCycle, setSubCycle] = useState<SubscriptionBillingCycle>('annual');

  // #22 Commission & Incentive Calculator
  const [salesCommPct, setSalesCommPct] = useState(2);
  const [installBonus, setInstallBonus] = useState(250);
  const [lowScrapBonus, setLowScrapBonus] = useState(1000);

  const commRows = useMemo(() => {
    const byTech = new Map<string, {installs: number; cash: number; fiber: number}>();
    for (const s of settlements) {
      const cur = byTech.get(s.techName) || {installs: 0, cash: 0, fiber: 0};
      cur.installs += Math.max(0, s.ontsIssued - s.ontsReturned);
      cur.cash += s.cashCollected;
      cur.fiber += s.fiberMetersUsed;
      byTech.set(s.techName, cur);
    }
    return Array.from(byTech.entries()).map(([name, stats]) => {
      const salesComm = stats.cash * (salesCommPct / 100);
      const instPay = stats.installs * installBonus;
      const scrapPay = stats.installs >= 3 && stats.fiber / Math.max(1, stats.installs) <= 150 ? lowScrapBonus : 0;
      return {name, ...stats, salesComm, instPay, scrapPay, total: salesComm + instPay + scrapPay};
    });
  }, [settlements, salesCommPct, installBonus, lowScrapBonus]);

  // #23 Daily WhatsApp Owner Digest
  const [ownerPhone, setOwnerPhone] = useState('');
  const digestText = useMemo(() => {
    const today = localDateIso();
    const todayIn = cashbook.filter((c) => c.entryDate === today && c.direction === 'in');
    const cashSum = todayIn.filter((c) => c.method === 'cash').reduce((s, c) => s + c.amount, 0);
    const qrSum = todayIn.filter((c) => c.method === 'esewa_khalti').reduce((s, c) => s + c.amount, 0);
    const bankSum = todayIn.filter((c) => c.method === 'bank').reduce((s, c) => s + c.amount, 0);
    const openDue = creditLedger.reduce((s, c) => s + Math.max(0, c.totalAmount - c.paidAmount), 0);
    const lowCount = assets.filter((a) => isLowStock(a)).length;
    const openRmas = tickets.filter((t) => t.status !== 'returned').length;
    const expiringSubs = subscriptions.filter((s) => s.renewalDate && s.renewalDate <= addDaysIso(30)).length;
    return [
      `TAGLEDGER DAILY DIGEST (${today})`,
      `Cash: NPR ${cashSum.toFixed(0)} | QR: NPR ${qrSum.toFixed(0)} | Bank: NPR ${bankSum.toFixed(0)}`,
      `Total In: NPR ${(cashSum + qrSum + bankSum).toFixed(0)}`,
      `Open Udharo/EMI Due: NPR ${openDue.toFixed(0)}`,
      `Low-Stock SKUs: ${lowCount}`,
      `Open RMAs: ${openRmas}`,
      `Renewals <=30d: ${expiringSubs}`,
    ].join('\n');
  }, [cashbook, creditLedger, assets, tickets, subscriptions]);

  // #24 Multi-Company / Tax Entity Switcher
  const [entName, setEntName] = useState('');
  const [entCode, setEntCode] = useState('');
  const [entVat, setEntVat] = useState('');
  const [entPrefix, setEntPrefix] = useState('INV');
  const [entAddress, setEntAddress] = useState('');
  const [entPhone, setEntPhone] = useState('');

  // #25 Encrypted Snapshot Backup
  const [backupPass, setBackupPass] = useState('');
  const handleSnapshotDownload = async (encrypted: boolean) => {
    const payloadObj = {
      exportedAt: new Date().toISOString(),
      assetsCount: assets.length,
      assets,
      movements: movements.slice(0, 500),
      tickets,
      cashbook,
      creditLedger,
      subscriptions,
      taxEntities,
    };
    const jsonStr = JSON.stringify(payloadObj, null, 2);

    let blob: Blob;
    let filename = `tagledger-snapshot-${localDateIso()}.json`;

    if (encrypted && backupPass.trim().length >= 6 && typeof crypto !== 'undefined' && crypto.subtle) {
      const enc = new TextEncoder();
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const keyMat = await crypto.subtle.importKey('raw', enc.encode(backupPass), 'PBKDF2', false, ['deriveKey']);
      const key = await crypto.subtle.deriveKey(
        {name: 'PBKDF2', salt, iterations: 100000, hash: 'SHA-256'},
        keyMat,
        {name: 'AES-GCM', length: 256},
        false,
        ['encrypt']
      );
      const cipher = await crypto.subtle.encrypt({name: 'AES-GCM', iv}, key, enc.encode(jsonStr));
      const wrapper = {
        alg: 'AES-256-GCM',
        kdf: 'PBKDF2-SHA256-100000',
        saltB64: btoa(String.fromCharCode(...salt)),
        ivB64: btoa(String.fromCharCode(...iv)),
        dataB64: btoa(String.fromCharCode(...new Uint8Array(cipher))),
      };
      blob = new Blob([JSON.stringify(wrapper, null, 2)], {type: 'application/json'});
      filename = `tagledger-snapshot-${localDateIso()}.enc.json`;
    } else {
      blob = new Blob([jsonStr], {type: 'application/json'});
    }

    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onToast({tone: 'success', title: encrypted ? 'Encrypted backup downloaded' : 'JSON snapshot downloaded'});
  };

  const subTabs: {id: EntSubTab; label: string; icon: typeof CalendarClock}[] = [
    {id: 'digest', label: 'Owner Digest', icon: MessageCircle},
    {id: 'subs', label: 'Renewals', icon: CalendarClock},
    {id: 'commission', label: 'Commissions', icon: Award},
    {id: 'entities', label: 'Tax Entities', icon: Building2},
    {id: 'backup', label: 'Backup & Diffs', icon: History},
  ];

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
                active ? 'bg-ink text-white border-ink' : 'bg-surface text-ink border-line hover:bg-surface-subtle'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              {t.label}
            </button>
          );
        })}
      </div>

      {/* #23 Daily WhatsApp Owner Digest */}
      {subTab === 'digest' && (
        <div className="bg-surface border border-line rounded-sm p-4 space-y-3 text-xs">
          <h3 className="text-sm font-semibold">Daily WhatsApp Owner Digest Summary</h3>
          <pre className="p-3.5 bg-canvas border border-line rounded-sm font-mono text-[11px] whitespace-pre-wrap">
            {digestText}
          </pre>
          <div className="flex flex-wrap gap-2">
            <input
              value={ownerPhone}
              onChange={(e) => setOwnerPhone(e.target.value)}
              placeholder="Owner WhatsApp (e.g. 97798XXXXXXXX)"
              className="flex-1 min-w-[200px] h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
            />
            <a
              href={buildWhatsAppUrl(ownerPhone, digestText)}
              target="_blank"
              rel="noopener noreferrer"
              className="h-10 px-4 bg-nominal text-white font-medium rounded-sm inline-flex items-center gap-1.5"
            >
              <MessageCircle className="w-4 h-4" /> Send Digest on WhatsApp
            </a>
          </div>
        </div>
      )}

      {/* #21 Recurring Subscriptions & Renewal Alerts */}
      {subTab === 'subs' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!subName.trim()) return;
              await createSubscription(
                {
                  name: subName,
                  vendor: subVendor,
                  subType,
                  assignedTo: subAssignee,
                  renewalDate: subRenewal,
                  costAmount: subCost,
                  currency: 'NPR',
                  billingCycle: subCycle,
                  notes: '',
                },
                actor
              );
              setSubName('');
              setSubVendor('');
              setSubCost(0);
              onToast({tone: 'success', title: 'Recurring subscription added'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs"
          >
            <input value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Service (e.g. SSL / Firewall License) *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input value={subVendor} onChange={(e) => setSubVendor(e.target.value)} placeholder="Vendor" className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <select value={subType} onChange={(e) => setSubType(e.target.value as SubscriptionType)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm">
              <option value="license">Software License</option>
              <option value="domain_ssl">Domain / SSL</option>
              <option value="cloud_backup">Cloud Backup</option>
              <option value="firewall">Firewall / UTM</option>
              <option value="isp_upstream">ISP Upstream</option>
              <option value="other">Other</option>
            </select>
            <select value={subCycle} onChange={(e) => setSubCycle(e.target.value as SubscriptionBillingCycle)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm">
              <option value="monthly">Monthly</option>
              <option value="quarterly">Quarterly</option>
              <option value="annual">Annual</option>
            </select>
            <input value={subAssignee} onChange={(e) => setSubAssignee(e.target.value)} placeholder="Owner / Dept" className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input type="number" min="0" value={subCost} onChange={(e) => setSubCost(Number(e.target.value))} placeholder="Cost (NPR)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <input type="date" value={subRenewal} onChange={(e) => setSubRenewal(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <button type="submit" className="h-10 bg-ink text-white font-medium rounded-sm">Add Renewal</button>
          </form>

          {subscriptions.length === 0 ? (
            <EmptyState icon={<CalendarClock className="w-5 h-5" />} title="No recurring renewals" description="Track licenses, SSL certificates, cloud backups, and firewall subscriptions." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Subscription</th>
                    <th className="px-3 py-2.5">Cycle / Cost</th>
                    <th className="px-3 py-2.5">Renewal Date</th>
                    <th className="px-3 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {subscriptions.map((s) => {
                    const soon = s.renewalDate && s.renewalDate <= addDaysIso(30);
                    return (
                      <tr key={s.id} className={soon ? 'bg-caution/5' : ''}>
                        <td className="px-3 py-2.5">
                          <div className="font-semibold">{s.name}</div>
                          <div className="text-ink-subtle">{s.vendor || '—'} · {s.subType}</div>
                        </td>
                        <td className="px-3 py-2.5 font-mono">{s.billingCycle} · {formatCurrency(s.costAmount, s.currency)}</td>
                        <td className={`px-3 py-2.5 font-mono ${soon ? 'text-alert font-semibold' : ''}`}>{s.renewalDate}</td>
                        <td className="px-3 py-2.5 text-right space-x-2">
                          <button type="button" onClick={() => renewSubscription(s.id, s.billingCycle)} className="text-nominal font-medium hover:underline">Mark Renewed</button>
                          <button type="button" onClick={() => deleteSubscription(s.id)} className="text-alert"><Trash2 className="w-3.5 h-3.5 inline" /></button>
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

      {/* #22 Commission & Incentive Calculator */}
      {subTab === 'commission' && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-3 gap-3 text-xs">
            <label className="space-y-1">
              <span className="text-ink-subtle">Sales Commission (%)</span>
              <input type="number" min="0" step="0.5" value={salesCommPct} onChange={(e) => setSalesCommPct(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Per-Install Bonus (NPR)</span>
              <input type="number" min="0" value={installBonus} onChange={(e) => setInstallBonus(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
            <label className="space-y-1">
              <span className="text-ink-subtle">Low-Scrap Bonus (NPR)</span>
              <input type="number" min="0" value={lowScrapBonus} onChange={(e) => setLowScrapBonus(Number(e.target.value))} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </label>
          </div>
          {commRows.length === 0 ? (
            <EmptyState icon={<Award className="w-5 h-5" />} title="No settlement data yet" description="Log technician shift settlements in ISP Ops to auto-calculate commissions and install bonuses." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Technician / Staff</th>
                    <th className="px-3 py-2.5">Net Installs</th>
                    <th className="px-3 py-2.5">Cash Collected</th>
                    <th className="px-3 py-2.5">Total Payout</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono">
                  {commRows.map((r) => (
                    <tr key={r.name}>
                      <td className="px-3 py-2.5 font-sans font-semibold">{r.name}</td>
                      <td className="px-3 py-2.5">{r.installs} ({r.fiber}m)</td>
                      <td className="px-3 py-2.5">{formatCurrency(r.cash, 'NPR')}</td>
                      <td className="px-3 py-2.5 font-bold text-nominal">{formatCurrency(r.total, 'NPR')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #24 Multi-Company / Multi-Branch Tax Entity Switcher */}
      {subTab === 'entities' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!entName.trim() || !entCode.trim()) return;
              await createTaxEntity(
                {
                  name: entName,
                  shortCode: entCode,
                  vatPanNo: entVat,
                  invoicePrefix: entPrefix,
                  address: entAddress,
                  phone: entPhone,
                  isDefault: taxEntities.length === 0,
                },
                actor
              );
              setEntName('');
              setEntCode('');
              setEntVat('');
              setEntAddress('');
              setEntPhone('');
              onToast({tone: 'success', title: 'Tax entity created'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs"
          >
            <input value={entName} onChange={(e) => setEntName(e.target.value)} placeholder="Legal Entity Name (e.g. Mero Fiber ISP) *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input value={entCode} onChange={(e) => setEntCode(e.target.value.toUpperCase())} placeholder="Short Code (e.g. ISP) *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
            <input value={entVat} onChange={(e) => setEntVat(e.target.value)} placeholder="VAT / PAN Number" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <input value={entPrefix} onChange={(e) => setEntPrefix(e.target.value.toUpperCase())} placeholder="Invoice Prefix (e.g. ISP-INV)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
            <input value={entAddress} onChange={(e) => setEntAddress(e.target.value)} placeholder="Registered Address" className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <div className="flex gap-2">
              <input value={entPhone} onChange={(e) => setEntPhone(e.target.value)} placeholder="Phone" className="flex-1 h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <button type="submit" className="h-10 px-3 bg-ink text-white font-medium rounded-sm">Add</button>
            </div>
          </form>

          {taxEntities.length === 0 ? (
            <EmptyState icon={<Building2 className="w-5 h-5" />} title="No tax entities configured" description="Configure separate VAT/PAN numbers and invoice prefixes for your ISP division vs ICT retail shop." />
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {taxEntities.map((ent) => (
                <div key={ent.id} className={`bg-surface border rounded-sm p-4 text-xs space-y-1.5 ${ent.isDefault ? 'border-accent' : 'border-line'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-semibold text-sm">{ent.name}</div>
                    {ent.isDefault ? (
                      <span className="text-[11px] font-mono text-accent font-semibold">ACTIVE DEFAULT</span>
                    ) : (
                      <button
                        type="button"
                        onClick={async () => {
                          await setDefaultTaxEntity(ent.id, taxEntities);
                          onToast({tone: 'success', title: `Switched default entity to ${ent.name}`});
                        }}
                        className="text-accent font-medium hover:underline"
                      >
                        Set Active
                      </button>
                    )}
                  </div>
                  <div className="font-mono text-ink-subtle">Code: {ent.shortCode} · Prefix: {ent.invoicePrefix} · PAN/VAT: {ent.vatPanNo || '—'}</div>
                  <div className="flex justify-between items-center pt-1">
                    <span className="text-ink-subtle">{ent.address || '—'}</span>
                    <button type="button" onClick={() => deleteTaxEntity(ent.id)} className="text-alert"><Trash2 className="w-3.5 h-3.5" /></button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* #25 Snapshot Backups & Change-History Diff */}
      {subTab === 'backup' && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-sm p-4 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sm">
              <ShieldCheck className="w-4 h-4 text-nominal" /> Snapshot Backup (AES-256-GCM Optional)
            </div>
            <div className="flex flex-wrap gap-2">
              <input
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Optional passphrase (6+ chars) to encrypt backup"
                className="flex-1 min-w-[220px] h-10 px-3 bg-canvas border border-line rounded-sm"
              />
              <button
                type="button"
                onClick={() => void handleSnapshotDownload(backupPass.trim().length >= 6)}
                className="h-10 px-4 bg-ink text-white font-medium rounded-sm inline-flex items-center gap-1.5"
              >
                <Download className="w-4 h-4" />
                {backupPass.trim().length >= 6 ? 'Download Encrypted Backup' : 'Download JSON Snapshot'}
              </button>
              <button
                type="button"
                onClick={() =>
                  downloadCsv(
                    `tagledger-assets-${localDateIso()}.csv`,
                    ['Tag', 'Name', 'Serial', 'Qty', 'Status', 'Location', 'Bin', 'IP', 'VLAN', 'Warranty'],
                    assets.map((a) => [a.assetTag, a.name, a.serialNumber, a.quantity, a.status, a.locationName, a.binAddress || '', a.ipAddress || '', a.vlanId || '', a.warrantyEnd])
                  )
                }
                className="h-10 px-4 border border-line rounded-sm font-medium inline-flex items-center gap-1.5 hover:bg-surface-subtle"
              >
                CSV Export
              </button>
            </div>
          </div>

          <div className="space-y-2">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-ink-subtle">Change-History Field Diffs</h4>
            {changeDiffs.length === 0 ? (
              <EmptyState icon={<History className="w-5 h-5" />} title="No change diffs logged yet" description="Signal readings, IP/VLAN changes, and bin address updates record before/after diffs here." />
            ) : (
              <div className="bg-surface border border-line rounded-sm divide-y divide-line text-xs">
                {changeDiffs.slice(0, 40).map((d) => (
                  <div key={d.id} className="p-3 space-y-1">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-mono font-semibold">{d.entityLabel} · {d.summary}</span>
                      <span className="font-mono text-[11px] text-ink-subtle">{d.actorName} · {formatTimestamp(d.createdAt)}</span>
                    </div>
                    <div className="grid sm:grid-cols-2 gap-2 font-mono text-[10px]">
                      <div className="p-1.5 bg-alert/5 border border-alert/20 rounded-sm break-all">− {d.beforeJson}</div>
                      <div className="p-1.5 bg-nominal/5 border border-nominal/20 rounded-sm break-all">+ {d.afterJson}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
