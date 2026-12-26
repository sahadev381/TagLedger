import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  Camera,
  Lock,
  Receipt,
  Trash2,
  UserCheck,
  Wifi,
} from 'lucide-react';
import {
  createBandwidthCost,
  createFiscalSnapshot,
  createPettyCashVoucher,
  createStaffAttendance,
  deleteBandwidthCost,
  deletePettyCashVoucher,
  deleteStaffAttendance,
} from '../lib/batch4Service';
import {compressPhotoEvidence} from '../lib/comms';
import {formatCurrency} from '../lib/format';
import {nextDocNumber} from '../lib/localdb';
import {
  ActorInfo,
  AssetFinancialRecord,
  AssetRecord,
  AttendanceStatus,
  BandwidthCostRecord,
  FiscalSnapshotRecord,
  PettyCashCategory,
  PettyCashRecord,
  StaffAttendanceRecord,
  ToastMessage,
} from '../types';
import {EmptyState} from './UI';

type GovSubTab = 'petty' | 'bandwidth' | 'attendance' | 'fiscal';

interface FinanceGovPanelProps {
  assets: AssetRecord[];
  financials: Map<string, AssetFinancialRecord>;
  pettyCash: PettyCashRecord[];
  bandwidthCosts: BandwidthCostRecord[];
  staffAttendance: StaffAttendanceRecord[];
  fiscalSnapshots: FiscalSnapshotRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function FinanceGovPanel({
  assets,
  financials,
  pettyCash,
  bandwidthCosts,
  staffAttendance,
  fiscalSnapshots,
  actor,
  onToast,
}: FinanceGovPanelProps) {
  const [subTab, setSubTab] = useState<GovSubTab>('petty');

  // #21 Petty Cash & Field Fuel Vouchers
  const [pcStaff, setPcStaff] = useState('');
  const [pcCat, setPcCat] = useState<PettyCashCategory>('fuel');
  const [pcAmt, setPcAmt] = useState(500);
  const [pcNotes, setPcNotes] = useState('');
  const [pcPhoto, setPcPhoto] = useState<string | undefined>(undefined);

  // #22 ISP Bandwidth / Peering Cost Allocation
  const [bwMonth, setBwMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const [bwProvider, setBwProvider] = useState('');
  const [bwMbps, setBwMbps] = useState(1000);
  const [bwCost, setBwCost] = useState(125000);
  const [bwPop, setBwPop] = useState('Main POP');
  const [bwSubs, setBwSubs] = useState(320);

  // #23 Staff Attendance & Field Dispatch Check-In
  const [atStaff, setAtStaff] = useState(actor.displayName);
  const [atVan, setAtVan] = useState('');
  const [atZone, setAtZone] = useState('');
  const [atStatus, setAtStatus] = useState<AttendanceStatus>('field');

  // #24 Fiscal-Year Stock Freeze Snapshot
  const [fsLabel, setFsLabel] = useState('FY 2082/83 Closing (Ashadh)');
  const [fsStart, setFsStart] = useState('2025-07-17');
  const [fsEnd, setFsEnd] = useState('2026-07-16');
  const [fsNotes, setFsNotes] = useState('');

  const liveValuation = useMemo(() => {
    let totalUnits = 0;
    let totalVal = 0;
    for (const a of assets) {
      totalUnits += a.quantity;
      const fin = financials.get(a.id);
      const cost = (fin?.unitCost || 0) + (fin?.landedCostExtra || 0);
      totalVal += cost * a.quantity;
    }
    return {totalSkus: assets.length, totalUnits, totalVal};
  }, [assets, financials]);

  const tabs: {id: GovSubTab; label: string; icon: React.ComponentType<{className?: string}>}[] = [
    {id: 'petty', label: `Petty Cash (${pettyCash.length})`, icon: Receipt},
    {id: 'bandwidth', label: `Bandwidth (${bandwidthCosts.length})`, icon: Wifi},
    {id: 'attendance', label: `Attendance (${staffAttendance.length})`, icon: UserCheck},
    {id: 'fiscal', label: `Fiscal Freeze (${fiscalSnapshots.length})`, icon: Lock},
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

      {/* #21 Petty Cash & Field Fuel / Allowance Vouchers */}
      {subTab === 'petty' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!pcStaff.trim()) return;
              await createPettyCashVoucher(
                {
                  voucherNo: await nextDocNumber('PC'),
                  voucherDate: localDateIso(),
                  staffName: pcStaff,
                  category: pcCat,
                  amount: pcAmt,
                  currency: 'NPR',
                  photoEvidenceUrl: pcPhoto,
                  notes: pcNotes,
                },
                actor
              );
              setPcStaff('');
              setPcNotes('');
              setPcPhoto(undefined);
              onToast({tone: 'success', title: 'Petty cash voucher saved'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Staff *</span>
              <input required value={pcStaff} onChange={(e) => setPcStaff(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Category</span>
              <select value={pcCat} onChange={(e) => setPcCat(e.target.value as PettyCashCategory)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="fuel">Bike Fuel</option>
                <option value="lunch">Lunch / Allowance</option>
                <option value="site_misc">Site Misc</option>
                <option value="courier">Courier</option>
                <option value="hardware">Hardware Cash Buy</option>
                <option value="other">Other</option>
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Amount (NPR)</span>
              <input type="number" min={0} value={pcAmt} onChange={(e) => setPcAmt(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Note</span>
              <input value={pcNotes} onChange={(e) => setPcNotes(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label className="inline-flex items-center justify-center gap-1 min-h-[38px] px-2 border border-line rounded-md cursor-pointer hover:bg-surface-subtle">
              <Camera className="w-3.5 h-3.5" /> {pcPhoto ? 'Photo Ready' : 'Receipt'}
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (f) setPcPhoto(await compressPhotoEvidence(f));
                }}
              />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Save</button>
          </form>

          {pettyCash.length === 0 ? (
            <EmptyState icon={<Receipt className="w-5 h-5" />} title="No petty cash vouchers" description="Log daily fuel, lunch, and small site expenses with receipt photos." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Voucher</th>
                    <th className="p-3">Date / Staff</th>
                    <th className="p-3">Category</th>
                    <th className="p-3 text-right">Amount</th>
                    <th className="p-3">Note</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {pettyCash.map((v) => (
                    <tr key={v.id}>
                      <td className="p-3 font-mono font-semibold text-ink">{v.voucherNo}</td>
                      <td className="p-3">{v.staffName}<span className="block font-mono text-[11px] text-ink-subtle">{v.voucherDate}</span></td>
                      <td className="p-3 uppercase font-mono">{v.category}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(v.amount, v.currency)}</td>
                      <td className="p-3 text-ink-muted">{v.notes || '—'}</td>
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => void deletePettyCashVoucher(v.id)} className="text-ink-subtle hover:text-alert">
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

      {/* #22 ISP Bandwidth / Upstream Peering Cost Allocation */}
      {subTab === 'bandwidth' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!bwProvider.trim()) return;
              await createBandwidthCost(
                {
                  billingMonth: bwMonth,
                  providerName: bwProvider,
                  capacityMbps: bwMbps,
                  monthlyCost: bwCost,
                  currency: 'NPR',
                  popName: bwPop,
                  subscriberCount: bwSubs,
                  notes: '',
                },
                actor
              );
              setBwProvider('');
              onToast({tone: 'success', title: 'Bandwidth cost logged'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Month</span>
              <input type="month" value={bwMonth} onChange={(e) => setBwMonth(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Upstream Provider *</span>
              <input required value={bwProvider} onChange={(e) => setBwProvider(e.target.value)} placeholder="Subisu / NIX" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Capacity (Mbps)</span>
              <input type="number" min={0} value={bwMbps} onChange={(e) => setBwMbps(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Monthly Cost</span>
              <input type="number" min={0} value={bwCost} onChange={(e) => setBwCost(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Active Subs</span>
              <input type="number" min={0} value={bwSubs} onChange={(e) => setBwSubs(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Save</button>
          </form>

          {bandwidthCosts.length === 0 ? (
            <EmptyState icon={<Wifi className="w-5 h-5" />} title="No upstream costs recorded" description="Compare monthly bandwidth invoices against active subscriber counts per POP." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Month</th>
                    <th className="p-3">Provider / POP</th>
                    <th className="p-3 text-right">Mbps</th>
                    <th className="p-3 text-right">Monthly Cost</th>
                    <th className="p-3 text-right">Cost / Sub</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {bandwidthCosts.map((b) => {
                    const perSub = b.subscriberCount > 0 ? Math.round(b.monthlyCost / b.subscriberCount) : 0;
                    return (
                      <tr key={b.id}>
                        <td className="p-3 font-mono tabular-nums">{b.billingMonth}</td>
                        <td className="p-3 font-medium text-ink">{b.providerName}<span className="block text-ink-subtle">{b.popName} · {b.subscriberCount} subs</span></td>
                        <td className="p-3 text-right font-mono tabular-nums">{b.capacityMbps}</td>
                        <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(b.monthlyCost, b.currency)}</td>
                        <td className="p-3 text-right font-mono font-semibold text-accent tabular-nums">{formatCurrency(perSub, b.currency)}</td>
                        <td className="p-3 text-right">
                          <button type="button" onClick={() => void deleteBandwidthCost(b.id)} className="text-ink-subtle hover:text-alert">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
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

      {/* #23 Staff Attendance & Field Dispatch Check-In */}
      {subTab === 'attendance' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!atStaff.trim()) return;
              const now = new Date();
              await createStaffAttendance(
                {
                  staffName: atStaff,
                  shiftDate: localDateIso(now),
                  checkInTime: now.toTimeString().slice(0, 5),
                  vanLocationName: atVan,
                  routeZone: atZone,
                  status: atStatus,
                  notes: '',
                },
                actor
              );
              setAtVan('');
              setAtZone('');
              onToast({tone: 'success', title: `${atStaff} checked in`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Staff / Tech *</span>
              <input required value={atStaff} onChange={(e) => setAtStaff(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Van / Bike Kit</span>
              <input value={atVan} onChange={(e) => setAtVan(e.target.value)} placeholder="Bike-02" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Route Zone</span>
              <input value={atZone} onChange={(e) => setAtZone(e.target.value)} placeholder="Ward 1–5" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Status</span>
              <select value={atStatus} onChange={(e) => setAtStatus(e.target.value as AttendanceStatus)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="field">Out on Field</option>
                <option value="on_duty">Counter / Store</option>
                <option value="off_duty">Off Duty</option>
              </select>
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Check In</button>
          </form>

          {staffAttendance.length === 0 ? (
            <EmptyState icon={<UserCheck className="w-5 h-5" />} title="No check-ins today" description="Track morning crew check-ins linked to assigned van kits and field routes." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Date / Time</th>
                    <th className="p-3">Staff</th>
                    <th className="p-3">Van / Kit</th>
                    <th className="p-3">Route</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {staffAttendance.map((a) => (
                    <tr key={a.id}>
                      <td className="p-3 font-mono tabular-nums">{a.shiftDate} {a.checkInTime}</td>
                      <td className="p-3 font-medium text-ink">{a.staffName}</td>
                      <td className="p-3 text-ink-muted">{a.vanLocationName || '—'}</td>
                      <td className="p-3 text-ink-muted">{a.routeZone || '—'}</td>
                      <td className="p-3 font-semibold uppercase text-[11px]">{a.status.replace('_', ' ')}</td>
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => void deleteStaffAttendance(a.id)} className="text-ink-subtle hover:text-alert">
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

      {/* #24 Fiscal-Year Opening/Closing Stock Freeze (Immutable) */}
      {subTab === 'fiscal' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!fsLabel.trim()) return;
              await createFiscalSnapshot(
                {
                  fiscalLabel: fsLabel,
                  periodStart: fsStart,
                  periodEnd: fsEnd,
                  totalSkus: liveValuation.totalSkus,
                  totalUnits: liveValuation.totalUnits,
                  totalValuation: liveValuation.totalVal,
                  currency: 'NPR',
                  notes: fsNotes,
                },
                actor
              );
              setFsNotes('');
              onToast({tone: 'success', title: 'Immutable fiscal snapshot locked'});
            }}
            className="bg-surface border border-line rounded-sm p-4 space-y-3 text-xs"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-line">
              <span className="font-semibold text-ink">Current Live Valuation Snapshot</span>
              <span className="font-mono font-bold text-accent tabular-nums">
                {liveValuation.totalSkus} SKUs · {liveValuation.totalUnits} units · {formatCurrency(liveValuation.totalVal, 'NPR')}
              </span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 items-end">
              <label>
                <span className="text-ink-subtle block mb-1">Fiscal Period Label *</span>
                <input required value={fsLabel} onChange={(e) => setFsLabel(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Start Date</span>
                <input type="date" value={fsStart} onChange={(e) => setFsStart(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">End Date</span>
                <input type="date" value={fsEnd} onChange={(e) => setFsEnd(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <button type="submit" className="min-h-[38px] px-3 bg-ink text-white font-semibold rounded-md">Freeze Snapshot</button>
            </div>
            <input value={fsNotes} onChange={(e) => setFsNotes(e.target.value)} placeholder="Auditor note (immutable once frozen)" className="w-full min-h-[36px] px-2.5 bg-surface-subtle border border-line rounded-md" />
          </form>

          {fiscalSnapshots.length === 0 ? (
            <EmptyState icon={<Lock className="w-5 h-5" />} title="No fiscal freeze snapshots" description="Take an immutable Shrawan–Ashadh or annual valuation snapshot for auditors." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Fiscal Period</th>
                    <th className="p-3">Range</th>
                    <th className="p-3 text-right">SKUs / Units</th>
                    <th className="p-3 text-right">Valuation</th>
                    <th className="p-3">Frozen By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {fiscalSnapshots.map((s) => (
                    <tr key={s.id}>
                      <td className="p-3 font-semibold text-ink">{s.fiscalLabel}</td>
                      <td className="p-3 font-mono text-ink-muted">{s.periodStart} → {s.periodEnd}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{s.totalSkus} / {s.totalUnits}</td>
                      <td className="p-3 text-right font-mono font-bold text-ink tabular-nums">{formatCurrency(s.totalValuation, s.currency)}</td>
                      <td className="p-3 text-ink-muted">{s.actorName}</td>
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
