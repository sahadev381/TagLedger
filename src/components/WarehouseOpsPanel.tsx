import {useMemo, useState} from 'react';
import {localDateIso} from '../lib/format';
import {
  AlertTriangle,
  ArrowLeftRight,
  Clock,
  FileSpreadsheet,
  MapPin,
  Plus,
  Printer,
  Trash2,
  Truck,
} from 'lucide-react';
import {
  ActorInfo,
  convertRfqToPo,
  createCourierClaim,
  createVendorRfq,
  deleteCourierClaim,
  deleteVendorRfq,
  logAssetMovement,
  updateAssetBinAddress,
  updateCourierClaimStatus,
} from '../lib/inventoryService';
import {compressPhotoEvidence} from '../lib/comms';
import {formatCurrency, generateReferenceNo} from '../lib/format';
import {
  AssetRecord,
  CourierClaimRecord,
  CourierClaimStatus,
  LocationRecord,
  LocationThresholdRecord,
  RfqVendorQuote,
  ToastMessage,
  VendorRfqRecord,
} from '../types';
import {EmptyState, QRCodeCanvas} from './UI';

type WhSubTab = 'bins' | 'fifo' | 'claims' | 'rfq' | 'rebalance';

interface WarehouseOpsPanelProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  thresholds: LocationThresholdRecord[];
  courierClaims: CourierClaimRecord[];
  vendorRfqs: VendorRfqRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function WarehouseOpsPanel({
  assets,
  locations,
  thresholds,
  courierClaims,
  vendorRfqs,
  actor,
  onToast,
}: WarehouseOpsPanelProps) {
  const [subTab, setSubTab] = useState<WhSubTab>('bins');

  // #15 Shelf / Rack / Bin QR Addresses
  const [binAssetId, setBinAssetId] = useState('');
  const [binCode, setBinCode] = useState('WH-A · RACK-01 · BIN-A');
  const binAssets = useMemo(() => assets.filter((a) => a.binAddress), [assets]);

  // #16 FIFO / Serial-Age Dispatch Alerts
  const fifoQueue = useMemo(() => {
    return [...assets]
      .filter((a) => a.status === 'available' && a.quantity > 0)
      .map((a) => {
        const refDate = a.manufactureDate || (a.createdAt && typeof a.createdAt.toDate === 'function' ? localDateIso(a.createdAt.toDate()) : '');
        const ageDays = refDate ? Math.max(0, Math.floor((Date.now() - new Date(`${refDate}T00:00:00`).getTime()) / 86400000)) : 0;
        return {asset: a, refDate, ageDays};
      })
      .sort((a, b) => b.ageDays - a.ageDays);
  }, [assets]);

  // #17 Damaged-in-Transit Courier Claims
  const [courierName, setCourierName] = useState('');
  const [lrAwb, setLrAwb] = useState('');
  const [clmTag, setClmTag] = useState('');
  const [clmDesc, setClmDesc] = useState('');
  const [clmAmt, setClmAmt] = useState(0);
  const [clmPhoto, setClmPhoto] = useState<string | undefined>(undefined);

  // #18 Vendor RFQ Comparison (Admin)
  const [rfqItem, setRfqItem] = useState('');
  const [rfqQty, setRfqQty] = useState(20);
  const [qVendor, setQVendor] = useState('');
  const [qRate, setQRate] = useState(0);
  const [qLead, setQLead] = useState(3);
  const [draftQuotes, setDraftQuotes] = useState<RfqVendorQuote[]>([]);

  // #19 Inter-Branch Auto-Rebalance Suggestions
  const rebalanceSuggestions = useMemo(() => {
    const out: {
      asset: AssetRecord;
      fromLoc: LocationRecord;
      toLoc: LocationRecord;
      moveQty: number;
      reason: string;
    }[] = [];
    for (const th of thresholds) {
      const targetLoc = locations.find((l) => l.id === th.locationId);
      const localStock = assets.filter((a) => a.assetTag === th.assetTag && a.locationId === th.locationId);
      const localQty = localStock.reduce((s, a) => s + a.quantity, 0);
      if (!targetLoc || localQty >= th.minQty) continue;
      const donor = assets.find(
        (a) => a.assetTag === th.assetTag && a.locationId !== th.locationId && a.status === 'available' && a.quantity >= Math.max(2, (th.minQty - localQty) * 2)
      );
      if (donor) {
        const fromLoc = locations.find((l) => l.id === donor.locationId);
        if (fromLoc) {
          out.push({
            asset: donor,
            fromLoc,
            toLoc: targetLoc,
            moveQty: Math.max(1, Math.min(donor.quantity - 1, th.minQty - localQty)),
            reason: `${targetLoc.code} at ${localQty}/${th.minQty} min`,
          });
        }
      }
    }
    return out;
  }, [assets, locations, thresholds]);

  const subTabs: {id: WhSubTab; label: string; icon: typeof MapPin}[] = [
    {id: 'bins', label: 'Bin QR Map', icon: MapPin},
    {id: 'fifo', label: 'FIFO Aging', icon: Clock},
    {id: 'claims', label: 'Courier Claims', icon: Truck},
    ...(actor.isAdmin ? [{id: 'rfq' as WhSubTab, label: 'Vendor RFQs', icon: FileSpreadsheet}] : []),
    {id: 'rebalance', label: 'Rebalance', icon: ArrowLeftRight},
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

      {/* #15 Shelf / Rack / Bin QR Addresses */}
      {subTab === 'bins' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = assets.find((a) => a.id === binAssetId) || assets[0];
              if (!target) return;
              await updateAssetBinAddress(target, binCode, actor);
              onToast({tone: 'success', title: `Assigned ${target.assetTag} to ${binCode.toUpperCase()}`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-3 gap-2.5 text-xs"
          >
            <select value={binAssetId || assets[0]?.id || ''} onChange={(e) => setBinAssetId(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm">
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>
              ))}
            </select>
            <input value={binCode} onChange={(e) => setBinCode(e.target.value.toUpperCase())} placeholder="WH-A · RACK-02 · BIN-C" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
            <button type="submit" className="h-10 px-3 bg-ink text-white font-medium rounded-sm">Assign Bin Address</button>
          </form>

          {binAssets.length === 0 ? (
            <EmptyState icon={<MapPin className="w-5 h-5" />} title="No bin addresses assigned" description="Tag storage shelves, racks, and bins to print QR signs and speed up cycle counts." />
          ) : (
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {binAssets.map((a) => (
                <div key={a.id} className="bg-surface border border-line rounded-sm p-3.5 flex items-center gap-3">
                  <QRCodeCanvas value={`BIN:${a.binAddress}`} size={72} />
                  <div className="min-w-0 flex-1 text-xs space-y-0.5">
                    <div className="font-mono font-bold text-ink truncate">{a.binAddress}</div>
                    <div className="font-mono text-accent">{a.assetTag}</div>
                    <div className="text-ink-subtle truncate">{a.name}</div>
                    <button type="button" onClick={() => window.print()} className="text-[11px] font-medium text-ink hover:underline inline-flex items-center gap-1 pt-1 print:hidden">
                      <Printer className="w-3 h-3" /> Print Label
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* #16 FIFO / Serial-Age Dispatch Alerts */}
      {subTab === 'fifo' && (
        <div className="bg-surface border border-line rounded-sm overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
              <tr>
                <th className="px-3 py-2.5">Pick Priority</th>
                <th className="px-3 py-2.5">Asset</th>
                <th className="px-3 py-2.5">Mfg / Intake Date</th>
                <th className="px-3 py-2.5">Age</th>
                <th className="px-3 py-2.5">Location / Bin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {fifoQueue.slice(0, 40).map((row, idx) => (
                <tr key={row.asset.id} className={row.ageDays >= 180 ? 'bg-caution/5' : ''}>
                  <td className="px-3 py-2.5 font-mono font-semibold">
                    #{idx + 1} {row.ageDays >= 180 ? <AlertTriangle className="w-3.5 h-3.5 inline text-caution ml-1" /> : null}
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-mono font-semibold">{row.asset.assetTag}</div>
                    <div className="text-ink-subtle">{row.asset.name}</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">{row.refDate || '—'}</td>
                  <td className={`px-3 py-2.5 font-mono font-medium ${row.ageDays >= 365 ? 'text-alert' : row.ageDays >= 180 ? 'text-caution' : 'text-nominal'}`}>
                    {row.ageDays}d
                  </td>
                  <td className="px-3 py-2.5 font-mono">{row.asset.binAddress || row.asset.locationName}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* #17 Damaged-in-Transit Courier Claims */}
      {subTab === 'claims' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!courierName.trim() || !lrAwb.trim() || !clmDesc.trim()) return;
              const no = await createCourierClaim(
                {
                  courierName,
                  lrAwbNumber: lrAwb,
                  assetTag: clmTag,
                  description: clmDesc,
                  claimAmount: clmAmt,
                  currency: 'NPR',
                  photoEvidenceUrl: clmPhoto,
                  notes: '',
                },
                actor
              );
              setCourierName('');
              setLrAwb('');
              setClmTag('');
              setClmDesc('');
              setClmAmt(0);
              setClmPhoto(undefined);
              onToast({tone: 'success', title: `Courier claim ${no} filed`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs"
          >
            <input value={courierName} onChange={(e) => setCourierName(e.target.value)} placeholder="Transport / Courier Agency *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input value={lrAwb} onChange={(e) => setLrAwb(e.target.value.toUpperCase())} placeholder="LR / AWB Number *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
            <input value={clmTag} onChange={(e) => setClmTag(e.target.value.toUpperCase())} placeholder="Damaged Asset Tag" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono uppercase" />
            <input value={clmDesc} onChange={(e) => setClmDesc(e.target.value)} placeholder="Damage description *" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
            <input type="number" min="0" value={clmAmt} onChange={(e) => setClmAmt(Number(e.target.value))} placeholder="Claim Amount (NPR)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            <div className="flex gap-2">
              <label className="h-10 px-3 border border-line bg-canvas rounded-sm inline-flex items-center justify-center cursor-pointer text-[11px] font-medium hover:bg-surface-subtle">
                {clmPhoto ? 'Photo Ready' : 'Add Photo'}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      const compressed = await compressPhotoEvidence(f);
                      setClmPhoto(compressed);
                    }
                  }}
                />
              </label>
              <button type="submit" className="flex-1 h-10 bg-ink text-white font-medium rounded-sm">File Claim</button>
            </div>
          </form>

          {courierClaims.length === 0 ? (
            <EmptyState icon={<Truck className="w-5 h-5" />} title="No courier claims" description="Track damaged shipments against transport agencies with LR/AWB numbers and photo evidence." />
          ) : (
            <div className="space-y-2">
              {courierClaims.map((c) => (
                <div key={c.id} className="bg-surface border border-line rounded-sm p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="flex items-start gap-3">
                    {c.photoEvidenceUrl && <img src={c.photoEvidenceUrl} alt="Damage evidence" className="w-12 h-12 object-cover border border-line rounded-sm" />}
                    <div>
                      <div className="font-mono font-semibold">{c.claimNo} · {c.courierName} (LR {c.lrAwbNumber})</div>
                      <div className="text-ink-subtle">{c.description}</div>
                      <div className="font-mono mt-0.5">{formatCurrency(c.claimAmount, c.currency)}</div>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <select
                      value={c.status}
                      onChange={(e) => updateCourierClaimStatus(c.id, e.target.value as CourierClaimStatus)}
                      className="h-9 px-2 bg-canvas border border-line rounded-sm text-xs"
                    >
                      <option value="filed">Filed</option>
                      <option value="under_review">Under Review</option>
                      <option value="approved">Approved</option>
                      <option value="recovered">Recovered</option>
                      <option value="rejected">Rejected</option>
                    </select>
                    {actor.isAdmin && (
                      <button type="button" onClick={() => deleteCourierClaim(c.id)} className="p-2 text-alert hover:bg-alert/10 rounded-sm">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* #18 Vendor RFQ Comparison (Admin-only) */}
      {subTab === 'rfq' && actor.isAdmin && (
        <div className="space-y-4">
          <div className="bg-surface border border-line rounded-sm p-4 space-y-3 text-xs">
            <div className="grid sm:grid-cols-2 gap-2.5">
              <input value={rfqItem} onChange={(e) => setRfqItem(e.target.value)} placeholder="Restock Item Name (e.g. Dual-Band ONT)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
              <input type="number" min="1" value={rfqQty} onChange={(e) => setRfqQty(Number(e.target.value))} placeholder="Order Qty" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
            </div>
            <div className="grid sm:grid-cols-4 gap-2.5">
              <input value={qVendor} onChange={(e) => setQVendor(e.target.value)} placeholder="Distributor Name" className="h-10 px-2.5 bg-canvas border border-line rounded-sm" />
              <input type="number" min="0" value={qRate} onChange={(e) => setQRate(Number(e.target.value))} placeholder="Unit Rate" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <input type="number" min="0" value={qLead} onChange={(e) => setQLead(Number(e.target.value))} placeholder="Lead Days" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono" />
              <button
                type="button"
                onClick={() => {
                  if (!qVendor.trim() || qRate <= 0) return;
                  setDraftQuotes((prev) => [...prev, {vendorName: qVendor, unitRate: qRate, leadDays: qLead}]);
                  setQVendor('');
                  setQRate(0);
                }}
                className="h-10 px-3 border border-line rounded-sm font-medium inline-flex items-center justify-center gap-1 hover:bg-surface-subtle"
              >
                <Plus className="w-3.5 h-3.5" /> Add Quote
              </button>
            </div>
            {draftQuotes.length > 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line">
                <div className="font-mono text-[11px]">
                  {draftQuotes.map((q) => `${q.vendorName}: ${q.unitRate} (${q.leadDays}d)`).join(' · ')}
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    if (!rfqItem.trim()) return;
                    const no = await createVendorRfq(
                      {itemName: rfqItem, assetId: '', assetTag: '', qty: rfqQty, currency: 'NPR', quotes: draftQuotes, notes: ''},
                      actor
                    );
                    setRfqItem('');
                    setDraftQuotes([]);
                    onToast({tone: 'success', title: `RFQ ${no} saved`});
                  }}
                  className="h-9 px-3 bg-ink text-white rounded-sm font-medium"
                >
                  Save RFQ Comparison
                </button>
              </div>
            )}
          </div>

          {vendorRfqs.length === 0 ? (
            <EmptyState icon={<FileSpreadsheet className="w-5 h-5" />} title="No RFQs yet" description="Compare quoted rates from multiple distributors side-by-side and convert the winner to a PO." />
          ) : (
            <div className="space-y-3">
              {vendorRfqs.map((rfq) => {
                const sorted = [...rfq.quotes].sort((a, b) => a.unitRate - b.unitRate);
                const lowest = sorted[0]?.unitRate;
                return (
                  <div key={rfq.id} className="bg-surface border border-line rounded-sm p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-mono font-semibold">{rfq.rfqNo}</span> · {rfq.itemName} (×{rfq.qty})
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono uppercase text-[11px] text-accent">{rfq.status}</span>
                        <button type="button" onClick={() => deleteVendorRfq(rfq.id)} className="text-alert"><Trash2 className="w-3.5 h-3.5" /></button>
                      </div>
                    </div>
                    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      {sorted.map((q) => (
                        <div key={`${q.vendorName}-${q.unitRate}`} className={`p-2.5 border rounded-sm flex items-center justify-between gap-2 ${q.unitRate === lowest ? 'border-nominal bg-nominal/5' : 'border-line'}`}>
                          <div>
                            <div className="font-semibold">{q.vendorName}</div>
                            <div className="font-mono">{formatCurrency(q.unitRate, rfq.currency)} · {q.leadDays}d</div>
                          </div>
                          {rfq.status !== 'converted_po' && (
                            <button
                              type="button"
                              onClick={async () => {
                                const poNo = await convertRfqToPo(rfq, q, actor);
                                onToast({tone: 'success', title: `Converted to PO ${poNo}`});
                              }}
                              className="h-8 px-2.5 bg-ink text-white rounded-sm text-[11px]"
                            >
                              Award PO
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* #19 Inter-Branch Auto-Rebalance Suggestions */}
      {subTab === 'rebalance' && (
        <div className="space-y-3">
          {rebalanceSuggestions.length === 0 ? (
            <EmptyState
              icon={<ArrowLeftRight className="w-5 h-5" />}
              title="All branches balanced"
              description="Configure per-location min/max thresholds in Assets to auto-detect stockouts and draft transfer slips."
            />
          ) : (
            rebalanceSuggestions.map((s) => (
              <div key={`${s.asset.id}-${s.toLoc.id}`} className="bg-surface border border-line rounded-sm p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <div className="font-semibold">
                    Move <span className="font-mono text-accent">{s.moveQty}× {s.asset.assetTag}</span> ({s.asset.name})
                  </div>
                  <div className="text-ink-subtle font-mono mt-0.5">
                    {s.fromLoc.code} → {s.toLoc.code} · {s.reason}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await logAssetMovement(
                      {
                        assetId: s.asset.id,
                        assetTag: s.asset.assetTag,
                        assetName: s.asset.name,
                        serialNumber: s.asset.serialNumber,
                        type: 'transfer',
                        quantityDelta: 0,
                        newStatus: s.asset.status,
                        fromLocationId: s.fromLoc.id,
                        fromLocationName: s.fromLoc.name,
                        toLocationId: s.toLoc.id,
                        toLocationName: s.toLoc.name,
                        custodianName: '',
                        notes: `Auto-rebalance suggestion (${s.reason})`,
                        referenceNo: generateReferenceNo('transfer'),
                      },
                      s.asset,
                      actor
                    );
                    onToast({tone: 'success', title: `Rebalanced ${s.asset.assetTag} to ${s.toLoc.code}`});
                  }}
                  className="h-9 px-3 bg-ink text-white rounded-sm font-medium"
                >
                  Execute Transfer
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
