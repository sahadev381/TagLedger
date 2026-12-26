import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  Box,
  Calculator,
  Clock,
  ClipboardCheck,
  Download,
  FileWarning,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import {
  createDistributorCredit,
  deleteDistributorCredit,
  updateAssetQuarantine,
  updateAssetSupplyMeta,
  updateDistributorCreditStatus,
} from '../lib/batch4Service';
import {addDaysIso, downloadCsv, formatCurrency, generateReferenceNo} from '../lib/format';
import {logAssetMovement} from '../lib/inventoryService';
import {
  ActorInfo,
  AssetRecord,
  DistributorClaimType,
  DistributorCreditRecord,
  DistributorCreditStatus,
  ToastMessage,
} from '../types';
import {EmptyState} from './UI';

type ControlSubTab = 'blind_audit' | 'quarantine' | 'doa' | 'carton' | 'leadtime' | 'hscode';

interface WarehouseControlPanelProps {
  assets: AssetRecord[];
  distributorCredits: DistributorCreditRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function WarehouseControlPanel({
  assets,
  distributorCredits,
  actor,
  onToast,
}: WarehouseControlPanelProps) {
  const [subTab, setSubTab] = useState<ControlSubTab>('blind_audit');

  // #15 Cycle-Count Variance & Blind Stocktake Mode
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [revealVariance, setRevealVariance] = useState(false);

  // #16 Quarantine / Hold Bin
  const [qAssetId, setQAssetId] = useState('');
  const [qReason, setQReason] = useState('Suspect batch — awaiting QA check');
  const quarantinedAssets = useMemo(() => assets.filter((a) => a.quarantined), [assets]);

  // #17 Distributor Credit-Note & DOA Tracker (Admin)
  const [dcVendor, setDcVendor] = useState('');
  const [dcType, setDcType] = useState<DistributorClaimType>('doa');
  const [dcTag, setDcTag] = useState('');
  const [dcAmt, setDcAmt] = useState(0);

  // #18 Pallet / Carton Master-Case Breakdown
  const [ctAssetId, setCtAssetId] = useState('');
  const [ctBoxes, setCtBoxes] = useState(1);
  const [ctUnitsPer, setCtUnitsPer] = useState(40);
  const [ctBusy, setCtBusy] = useState(false);

  // #19 Lead-Time & Safety Stock Planner
  const [ltAssetId, setLtAssetId] = useState('');
  const [ltDays, setLtDays] = useState(7);

  // #20 HS-Code & Duty/VAT Landed Cost Estimator
  const [hsAssetId, setHsAssetId] = useState('');
  const [hsCode, setHsCode] = useState('8517.62.00');
  const [hsDutyPct, setHsDutyPct] = useState(10);
  const [estFob, setEstFob] = useState(2500);
  const [estFreightPct, setEstFreightPct] = useState(6);

  const landedEst = useMemo(() => {
    const freight = (estFob * estFreightPct) / 100;
    const cif = estFob + freight;
    const duty = (cif * hsDutyPct) / 100;
    const vat = ((cif + duty) * 13) / 100;
    return {freight, cif, duty, vat, total: cif + duty + vat};
  }, [estFob, estFreightPct, hsDutyPct]);

  const tabs: {id: ControlSubTab; label: string; icon: React.ComponentType<{className?: string}>}[] = [
    {id: 'blind_audit', label: 'Blind Stocktake', icon: ClipboardCheck},
    {id: 'quarantine', label: `Quarantine (${quarantinedAssets.length})`, icon: ShieldAlert},
    {id: 'carton', label: 'Carton Unpack', icon: Box},
    {id: 'leadtime', label: 'Lead-Time Plan', icon: Clock},
    {id: 'hscode', label: 'HS-Code / Duty', icon: Calculator},
    ...(actor.isAdmin ? [{id: 'doa' as ControlSubTab, label: `DOA Credits (${distributorCredits.length})`, icon: FileWarning}] : []),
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

      {/* #15 Blind Stocktake Mode */}
      {subTab === 'blind_audit' && (
        <div className="space-y-3">
          <div className="bg-surface border border-line rounded-sm p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="text-ink-muted">
              Expected quantities are <strong className="text-ink">{revealVariance ? 'REVEALED' : 'HIDDEN'}</strong> for honest blind shelf counts.
            </span>
            <div className="flex flex-wrap gap-2">
              {actor.isAdmin && (
                <button
                  type="button"
                  onClick={() => setRevealVariance((v) => !v)}
                  className="px-3 py-1.5 min-h-[36px] border border-line rounded-md font-medium hover:bg-surface-subtle"
                >
                  {revealVariance ? 'Hide Expected' : 'Reveal Variance'}
                </button>
              )}
              {revealVariance && (
                <button
                  type="button"
                  onClick={() => {
                    const rows = assets
                      .filter((a) => counts[a.id] !== undefined && counts[a.id] !== '')
                      .map((a) => {
                        const c = Number(counts[a.id]) || 0;
                        return [a.assetTag, a.name, a.locationName, String(a.quantity), String(c), String(c - a.quantity)];
                      });
                    downloadCsv('blind_stocktake_variance.csv', ['Tag', 'Item', 'Location', 'Expected', 'Counted', 'Variance'], rows);
                    onToast({tone: 'success', title: 'Variance CSV exported'});
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] bg-accent text-white rounded-md font-semibold"
                >
                  <Download className="w-3.5 h-3.5" /> Export CSV
                </button>
              )}
            </div>
          </div>

          <div className="bg-surface border border-line rounded-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-line text-ink-subtle">
                <tr>
                  <th className="p-3">Tag</th>
                  <th className="p-3">Item</th>
                  <th className="p-3">Location</th>
                  <th className="p-3 text-right">Physical Count</th>
                  {revealVariance && <th className="p-3 text-right">Expected</th>}
                  {revealVariance && <th className="p-3 text-right">Variance</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {assets.slice(0, 40).map((a) => {
                  const val = counts[a.id];
                  const has = val !== undefined && val !== '';
                  const diff = has ? (Number(val) || 0) - a.quantity : 0;
                  return (
                    <tr key={a.id}>
                      <td className="p-3 font-mono font-semibold text-ink">{a.assetTag}</td>
                      <td className="p-3">{a.name}</td>
                      <td className="p-3 text-ink-muted">{a.locationName}</td>
                      <td className="p-3 text-right">
                        <input
                          type="number"
                          min={0}
                          value={val ?? ''}
                          onChange={(e) => setCounts((prev) => ({...prev, [a.id]: e.target.value}))}
                          placeholder="—"
                          className="w-20 min-h-[32px] px-2 text-right font-mono bg-surface-subtle border border-line rounded"
                        />
                      </td>
                      {revealVariance && <td className="p-3 text-right font-mono tabular-nums">{a.quantity}</td>}
                      {revealVariance && (
                        <td className={`p-3 text-right font-mono font-semibold tabular-nums ${!has ? 'text-ink-subtle' : diff === 0 ? 'text-nominal' : 'text-alert'}`}>
                          {has ? (diff > 0 ? `+${diff}` : diff) : '—'}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* #16 Automated Quarantine / Hold Bin Status */}
      {subTab === 'quarantine' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!qAssetId) return;
              await updateAssetQuarantine(qAssetId, true, qReason);
              setQAssetId('');
              onToast({tone: 'warning', title: 'Asset placed in Quarantine Hold'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Hold Asset / Batch</span>
              <select required value={qAssetId} onChange={(e) => setQAssetId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="">Select item…</option>
                {assets.filter((a) => !a.quarantined).map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Hold Reason</span>
              <input value={qReason} onChange={(e) => setQReason(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-alert text-white font-semibold rounded-md">Quarantine Hold</button>
          </form>

          {quarantinedAssets.length === 0 ? (
            <EmptyState icon={<ShieldAlert className="w-5 h-5" />} title="No items on quarantine hold" description="Lock suspect or recalled stock from being issued until an admin releases it." />
          ) : (
            <div className="space-y-2">
              {quarantinedAssets.map((a) => (
                <div key={a.id} className="bg-alert/5 border border-alert/30 rounded-sm p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div>
                    <p className="font-semibold text-alert">{a.assetTag} — {a.name}</p>
                    <p className="text-ink-muted mt-0.5">{a.quarantineReason || 'Quarantined pending review'} · {a.locationName}</p>
                  </div>
                  {actor.isAdmin && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateAssetQuarantine(a.id, false, '');
                        onToast({tone: 'success', title: `${a.assetTag} released from quarantine`});
                      }}
                      className="px-3 py-1.5 min-h-[36px] bg-surface border border-nominal/40 text-nominal font-semibold rounded-md hover:bg-nominal/10"
                    >
                      Release Hold
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* #18 Pallet / Carton Master-Case Breakdown */}
      {subTab === 'carton' && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const target = assets.find((a) => a.id === ctAssetId);
            if (!target) return;
            setCtBusy(true);
            try {
              const totalAdded = Math.max(1, ctBoxes * ctUnitsPer);
              await updateAssetSupplyMeta(target.id, {unitsPerCarton: ctUnitsPer});
              await logAssetMovement(
                {
                  assetId: target.id,
                  assetTag: target.assetTag,
                  assetName: target.name,
                  serialNumber: target.serialNumber,
                  type: 'grn',
                  quantityDelta: totalAdded,
                  newStatus: 'available',
                  fromLocationId: target.locationId,
                  fromLocationName: 'Master Carton Unpack',
                  toLocationId: target.locationId,
                  toLocationName: target.locationName,
                  custodianName: actor.displayName,
                  notes: `Unpacked ${ctBoxes} master carton(s) × ${ctUnitsPer} units = +${totalAdded}`,
                  referenceNo: generateReferenceNo('grn'),
                },
                target,
                actor
              );
              onToast({tone: 'success', title: `Unpacked +${totalAdded} units into ${target.assetTag}`});
            } finally {
              setCtBusy(false);
            }
          }}
          className="bg-surface border border-line rounded-sm p-5 max-w-2xl space-y-3 text-xs"
        >
          <p className="font-semibold text-ink">Master Carton → Individual Issuable Units</p>
          <p className="text-ink-muted">Receive sealed boxes (e.g. 2 cartons × 40 ONTs) and auto-add individual units via an audited GRN movement.</p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <label>
              <span className="text-ink-subtle block mb-1">Bulk SKU *</span>
              <select required value={ctAssetId} onChange={(e) => setCtAssetId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="">Select non-serialized SKU…</option>
                {assets.filter((a) => !a.isSerialized).map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.name} ({a.quantity} now)</option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Cartons Received</span>
              <input type="number" min={1} value={ctBoxes} onChange={(e) => setCtBoxes(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Units / Carton</span>
              <input type="number" min={1} value={ctUnitsPer} onChange={(e) => setCtUnitsPer(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
          </div>
          <div className="flex items-center justify-between pt-2 border-t border-line">
            <span className="font-mono font-semibold text-ink tabular-nums">Will add: +{ctBoxes * ctUnitsPer} units</span>
            <button disabled={ctBusy} type="submit" className="min-h-[38px] px-4 bg-accent text-white font-semibold rounded-md disabled:opacity-50">
              {ctBusy ? 'Unpacking…' : 'Unpack Into Stock'}
            </button>
          </div>
        </form>
      )}

      {/* #19 Reorder Lead-Time & Safety-Stock Planner */}
      {subTab === 'leadtime' && (
        <div className="space-y-3">
          {actor.isAdmin && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!ltAssetId) return;
                await updateAssetSupplyMeta(ltAssetId, {leadTimeDays: ltDays});
                onToast({tone: 'success', title: 'Vendor lead time saved'});
              }}
              className="bg-surface border border-line rounded-sm p-4 flex flex-wrap items-end gap-2.5 text-xs"
            >
              <label className="flex-1 min-w-[200px]">
                <span className="text-ink-subtle block mb-1">SKU</span>
                <select required value={ltAssetId} onChange={(e) => setLtAssetId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                  <option value="">Select SKU…</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.assetTag} — {a.name}</option>
                  ))}
                </select>
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Lead Time (Days)</span>
                <input type="number" min={1} max={365} value={ltDays} onChange={(e) => setLtDays(Number(e.target.value) || 7)} className="w-28 min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <button type="submit" className="min-h-[38px] px-4 bg-accent text-white font-semibold rounded-md">Save Lead Time</button>
            </form>
          )}
          <div className="bg-surface border border-line rounded-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-line text-ink-subtle">
                <tr>
                  <th className="p-3">SKU</th>
                  <th className="p-3 text-right">Stock</th>
                  <th className="p-3 text-right">Min</th>
                  <th className="p-3 text-right">Lead Time</th>
                  <th className="p-3">Order By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {assets.filter((a) => !a.isSerialized || a.leadTimeDays).slice(0, 30).map((a) => {
                  const lt = a.leadTimeDays || 7;
                  const low = a.minStock !== undefined && a.quantity <= a.minStock;
                  return (
                    <tr key={a.id}>
                      <td className="p-3 font-medium text-ink"><span className="font-mono">{a.assetTag}</span> · {a.name}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{a.quantity}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{a.minStock ?? '—'}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{lt}d</td>
                      <td className={`p-3 font-mono ${low ? 'text-alert font-semibold' : 'text-ink-muted'}`}>
                        {low ? 'ORDER NOW' : `Plan ${addDaysIso(Math.max(1, 30 - lt))}`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* #20 Import HS-Code & Duty/VAT Landed Estimator */}
      {subTab === 'hscode' && (
        <div className="grid md:grid-cols-2 gap-4 text-xs">
          <div className="bg-surface border border-line rounded-sm p-4 space-y-2.5">
            <p className="font-semibold text-ink">Customs Duty &amp; VAT Landed Cost Calculator</p>
            <div className="grid grid-cols-2 gap-2">
              <label>
                <span className="text-ink-subtle block mb-1">HS Code</span>
                <input value={hsCode} onChange={(e) => setHsCode(e.target.value)} className="w-full min-h-[36px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Duty %</span>
                <input type="number" step="0.5" min={0} value={hsDutyPct} onChange={(e) => setHsDutyPct(Number(e.target.value) || 0)} className="w-full min-h-[36px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Unit FOB Price</span>
                <input type="number" min={0} value={estFob} onChange={(e) => setEstFob(Number(e.target.value) || 0)} className="w-full min-h-[36px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Freight %</span>
                <input type="number" step="0.5" min={0} value={estFreightPct} onChange={(e) => setEstFreightPct(Number(e.target.value) || 0)} className="w-full min-h-[36px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
            </div>
            {actor.isAdmin && (
              <div className="flex gap-2 pt-2 border-t border-line">
                <select value={hsAssetId} onChange={(e) => setHsAssetId(e.target.value)} className="flex-1 min-h-[36px] px-2 bg-surface-subtle border border-line rounded-md">
                  <option value="">Attach HS-code to SKU…</option>
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>{a.assetTag} — {a.name}</option>
                  ))}
                </select>
                <button
                  type="button"
                  disabled={!hsAssetId}
                  onClick={async () => {
                    await updateAssetSupplyMeta(hsAssetId, {hsCode, dutyPct: hsDutyPct});
                    onToast({tone: 'success', title: 'HS-code saved to SKU'});
                  }}
                  className="px-3 min-h-[36px] bg-ink text-white font-semibold rounded-md disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            )}
          </div>
          <div className="bg-surface border border-line rounded-sm p-4 font-mono space-y-2 tabular-nums">
            <p className="font-sans text-xs font-semibold text-ink mb-2">Estimated Landed Cost Breakdown</p>
            <div className="flex justify-between"><span>Freight ({estFreightPct}%)</span><span>{formatCurrency(landedEst.freight, 'NPR')}</span></div>
            <div className="flex justify-between"><span>CIF Subtotal</span><span>{formatCurrency(landedEst.cif, 'NPR')}</span></div>
            <div className="flex justify-between"><span>Customs Duty ({hsDutyPct}%)</span><span>{formatCurrency(landedEst.duty, 'NPR')}</span></div>
            <div className="flex justify-between"><span>VAT (13%)</span><span>{formatCurrency(landedEst.vat, 'NPR')}</span></div>
            <div className="flex justify-between pt-2 border-t border-line text-sm font-bold text-ink">
              <span>True Landed Unit Cost</span>
              <span>{formatCurrency(landedEst.total, 'NPR')}</span>
            </div>
          </div>
        </div>
      )}

      {/* #17 Distributor Credit-Note & DOA Return Tracker (Admin) */}
      {subTab === 'doa' && actor.isAdmin && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!dcVendor.trim()) return;
              await createDistributorCredit(
                {
                  creditNo: `CN-${Date.now().toString().slice(-5)}`,
                  vendorName: dcVendor,
                  claimType: dcType,
                  assetTag: dcTag,
                  amount: dcAmt,
                  currency: 'NPR',
                  filedDate: localDateIso(),
                  notes: '',
                },
                actor
              );
              setDcVendor('');
              setDcTag('');
              setDcAmt(0);
              onToast({tone: 'success', title: 'Distributor credit claim logged'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Distributor *</span>
              <input required value={dcVendor} onChange={(e) => setDcVendor(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Type</span>
              <select value={dcType} onChange={(e) => setDcType(e.target.value as DistributorClaimType)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="doa">DOA Return</option>
                <option value="rma_swap">RMA Swap Credit</option>
                <option value="price_drop">Price Drop</option>
                <option value="shortage">Shortage</option>
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Asset Tag</span>
              <input value={dcTag} onChange={(e) => setDcTag(e.target.value)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Amount (NPR)</span>
              <input type="number" min={0} value={dcAmt} onChange={(e) => setDcAmt(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">File Claim</button>
          </form>

          {distributorCredits.length === 0 ? (
            <EmptyState icon={<FileWarning className="w-5 h-5" />} title="No pending vendor credits" description="Track DOA returns, RMA swap credits, and pending distributor refunds here." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Ref #</th>
                    <th className="p-3">Distributor</th>
                    <th className="p-3">Type</th>
                    <th className="p-3 text-right">Amount</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {distributorCredits.map((c) => (
                    <tr key={c.id}>
                      <td className="p-3 font-mono font-semibold text-ink">{c.creditNo}</td>
                      <td className="p-3">{c.vendorName}{c.assetTag ? <span className="block font-mono text-[11px] text-ink-subtle">{c.assetTag}</span> : null}</td>
                      <td className="p-3 uppercase font-mono">{c.claimType}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(c.amount, c.currency)}</td>
                      <td className="p-3">
                        <select
                          value={c.status}
                          onChange={(e) => void updateDistributorCreditStatus(c.id, e.target.value as DistributorCreditStatus)}
                          className="px-2 py-1 text-[11px] bg-surface-subtle border border-line rounded"
                        >
                          <option value="pending">Pending</option>
                          <option value="approved">Approved</option>
                          <option value="credited">Credited</option>
                          <option value="rejected">Rejected</option>
                        </select>
                      </td>
                      <td className="p-3 text-right">
                        <button type="button" onClick={() => void deleteDistributorCredit(c.id)} className="text-ink-subtle hover:text-alert">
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
