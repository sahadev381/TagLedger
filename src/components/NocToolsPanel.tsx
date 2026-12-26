import {useEffect, useMemo, useState} from 'react';
import {
  Activity,
  AlertTriangle,
  Cable,
  CheckCircle2,
  ClipboardList,
  Clock,
  Globe,
  MessageCircle,
  Plus,
  Printer,
  Radio,
  Trash2,
  Users,
} from 'lucide-react';
import {
  ActorInfo,
  createFiberPatch,
  createOutageIncident,
  createRouteCutSheet,
  deleteFiberPatch,
  deleteOutageIncident,
  deleteRouteCutSheet,
  recordOntSignalReading,
  restoreOutageIncident,
  updateAssetNetworkFields,
  updateAssetSubContractor,
} from '../lib/inventoryService';
import {buildWhatsAppUrl} from '../lib/comms';
import {
  AssetRecord,
  FIBER_CORE_COLORS,
  FiberPatchRecord,
  OutageIncidentRecord,
  OutageSeverity,
  RouteCutSheetRecord,
  ToastMessage,
} from '../types';
import {EmptyState} from './UI';

type NocSubTab = 'budget' | 'patch' | 'signal' | 'cutsheet' | 'subcon' | 'sla' | 'ipam';

interface NocToolsPanelProps {
  assets: AssetRecord[];
  fiberPatches: FiberPatchRecord[];
  routeCutSheets: RouteCutSheetRecord[];
  outageIncidents: OutageIncidentRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

const SPLITTER_LOSS: Record<string, number> = {
  'none': 0,
  '1:2': 3.5,
  '1:4': 7.2,
  '1:8': 10.5,
  '1:16': 13.8,
  '1:32': 17.2,
  '1:64': 20.5,
};

export function NocToolsPanel({
  assets,
  fiberPatches,
  routeCutSheets,
  outageIncidents,
  actor,
  onToast,
}: NocToolsPanelProps) {
  const [subTab, setSubTab] = useState<NocSubTab>('budget');

  // #1 Optical Power Budget Calculator
  const [txPower, setTxPower] = useState(3);
  const [distanceKm, setDistanceKm] = useState(2.5);
  const [wavelength, setWavelength] = useState<'1490' | '1310'>('1490');
  const [splitter1, setSplitter1] = useState('1:8');
  const [splitter2, setSplitter2] = useState('1:8');
  const [spliceCount, setSpliceCount] = useState(4);
  const [connectorCount, setConnectorCount] = useState(4);
  const [marginDb, setMarginDb] = useState(2);

  const opticalBudget = useMemo(() => {
    const fiberLossPerKm = wavelength === '1490' ? 0.25 : 0.35;
    const fiberLoss = distanceKm * fiberLossPerKm;
    const sp1 = SPLITTER_LOSS[splitter1] ?? 0;
    const sp2 = SPLITTER_LOSS[splitter2] ?? 0;
    const spliceLoss = spliceCount * 0.1;
    const connLoss = connectorCount * 0.35;
    const totalLoss = fiberLoss + sp1 + sp2 + spliceLoss + connLoss + marginDb;
    const rxDbm = txPower - totalLoss;
    const tone: 'nominal' | 'caution' | 'alert' =
      rxDbm >= -24 ? 'nominal' : rxDbm >= -27 ? 'caution' : 'alert';
    const verdict =
      rxDbm >= -24
        ? 'Optimal GPON Link (-8 to -24 dBm)'
        : rxDbm >= -27
        ? 'Borderline — Monitor Signal'
        : 'Out of Budget — Risk of Packet Loss / LOS';
    return {fiberLoss, sp1, sp2, spliceLoss, connLoss, totalLoss, rxDbm, tone, verdict};
  }, [txPower, distanceKm, wavelength, splitter1, splitter2, spliceCount, connectorCount, marginDb]);

  // #2 Fiber Core Continuity / Patch-Panel Map
  const [odfRack, setOdfRack] = useState('ODF-A1');
  const [portLabel, setPortLabel] = useState('');
  const [feederCore, setFeederCore] = useState('Core 1');
  const [coreColor, setCoreColor] = useState<string>(FIBER_CORE_COLORS[0]);
  const [dbBox, setDbBox] = useState('');
  const [patchPon, setPatchPon] = useState('');
  const [patchNotes, setPatchNotes] = useState('');

  // #3 ONT Signal Health & Degradation Trend
  const cpeAssets = useMemo(
    () => assets.filter((a) => a.category === 'cpe' || a.category === 'network' || Boolean(a.subscriberId)),
    [assets]
  );
  const [sigAssetId, setSigAssetId] = useState('');
  const [rxInput, setRxInput] = useState('-19.5');
  const [txInput, setTxInput] = useState('2.1');
  const [sigNote, setSigNote] = useState('');

  // #4 Pole & Route Cut Sheets
  const [cutSubId, setCutSubId] = useState('');
  const [cutSubName, setCutSubName] = useState('');
  const [cutTech, setCutTech] = useState('');
  const [cutSplitter, setCutSplitter] = useState('');
  const [cutMeters, setCutMeters] = useState(120);
  const [cutPoles, setCutPoles] = useState('');
  const [cutNotes, setCutNotes] = useState('');

  // #5 Sub-Contractor / Franchise Consignment
  const [subConAssetId, setSubConAssetId] = useState('');
  const [subConName, setSubConName] = useState('');

  // #6 SLA Outage Timer
  const [outageTitle, setOutageTitle] = useState('');
  const [outageSite, setOutageSite] = useState('');
  const [outageSlaMin, setOutageSlaMin] = useState(60);
  const [outageSeverity, setOutageSeverity] = useState<OutageSeverity>('major');
  const [outageNotes, setOutageNotes] = useState('');

  // #7 IP / VLAN / PPPoE Cross-Check
  const [ipAssetId, setIpAssetId] = useState('');
  const [ipValue, setIpValue] = useState('');
  const [vlanValue, setVlanValue] = useState('');

  const duplicateIps = useMemo(() => {
    const map = new Map<string, AssetRecord[]>();
    for (const a of assets) {
      const ip = a.ipAddress?.trim();
      if (!ip) continue;
      const list = map.get(ip) || [];
      list.push(a);
      map.set(ip, list);
    }
    return Array.from(map.entries()).filter(([, list]) => list.length > 1);
  }, [assets]);

  const subContractorAssets = useMemo(
    () => assets.filter((a) => a.isSubContractor),
    [assets]
  );

  const subTabs: {id: NocSubTab; label: string; icon: typeof Radio}[] = [
    {id: 'budget', label: 'Power Budget', icon: Radio},
    {id: 'patch', label: 'ODF Patch Map', icon: Cable},
    {id: 'signal', label: 'ONT Signal', icon: Activity},
    {id: 'cutsheet', label: 'Cut Sheets', icon: ClipboardList},
    {id: 'subcon', label: 'Sub-Contractor', icon: Users},
    {id: 'sla', label: 'SLA Outages', icon: Clock},
    {id: 'ipam', label: 'IP / VLAN Map', icon: Globe},
  ];

  // Live SLA timer: re-render every 30s while any incident is still active.
  const [, setSlaTick] = useState(0);
  useEffect(() => {
    if (!outageIncidents.some((i) => !i.restoredAtIso)) return;
    const timer = setInterval(() => setSlaTick((n) => n + 1), 30000);
    return () => clearInterval(timer);
  }, [outageIncidents]);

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

      {/* #1 Optical Power Budget Calculator */}
      {subTab === 'budget' && (
        <div className="grid lg:grid-cols-12 gap-4">
          <div className="lg:col-span-7 bg-surface border border-line rounded-sm p-4 space-y-3">
            <h3 className="text-sm font-semibold">Optical Power Budget &amp; Attenuation Calculator</h3>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">OLT TX Power (dBm)</span>
                <input
                  type="number"
                  step="0.5"
                  value={txPower}
                  onChange={(e) => setTxPower(Number(e.target.value))}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">Fiber Distance (km)</span>
                <input
                  type="number"
                  step="0.1"
                  min="0"
                  value={distanceKm}
                  onChange={(e) => setDistanceKm(Math.max(0, Number(e.target.value)))}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">Wavelength</span>
                <select
                  value={wavelength}
                  onChange={(e) => setWavelength(e.target.value as '1490' | '1310')}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                >
                  <option value="1490">1490 nm Downstream (0.25 dB/km)</option>
                  <option value="1310">1310 nm Upstream (0.35 dB/km)</option>
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">Safety Margin (dB)</span>
                <input
                  type="number"
                  step="0.5"
                  min="0"
                  value={marginDb}
                  onChange={(e) => setMarginDb(Math.max(0, Number(e.target.value)))}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">1st Stage Splitter</span>
                <select
                  value={splitter1}
                  onChange={(e) => setSplitter1(e.target.value)}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                >
                  {Object.keys(SPLITTER_LOSS).map((k) => (
                    <option key={k} value={k}>
                      {k} ({SPLITTER_LOSS[k]} dB)
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">2nd Stage Splitter</span>
                <select
                  value={splitter2}
                  onChange={(e) => setSplitter2(e.target.value)}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                >
                  {Object.keys(SPLITTER_LOSS).map((k) => (
                    <option key={k} value={k}>
                      {k} ({SPLITTER_LOSS[k]} dB)
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">Fusion Splices (0.1 dB ea)</span>
                <input
                  type="number"
                  min="0"
                  value={spliceCount}
                  onChange={(e) => setSpliceCount(Math.max(0, Number(e.target.value)))}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                />
              </label>
              <label className="text-xs space-y-1">
                <span className="text-ink-subtle font-medium">Connectors (0.35 dB ea)</span>
                <input
                  type="number"
                  min="0"
                  value={connectorCount}
                  onChange={(e) => setConnectorCount(Math.max(0, Number(e.target.value)))}
                  className="w-full h-10 px-3 bg-canvas border border-line rounded-sm font-mono"
                />
              </label>
            </div>
          </div>

          <div className="lg:col-span-5 bg-surface border border-line rounded-sm p-4 flex flex-col justify-between gap-4">
            <div>
              <div className="text-[11px] uppercase tracking-wider text-ink-subtle font-medium">
                Expected Subscriber RX Power
              </div>
              <div
                className={`text-4xl font-mono font-bold tabular-nums mt-1 ${
                  opticalBudget.tone === 'nominal'
                    ? 'text-nominal'
                    : opticalBudget.tone === 'caution'
                    ? 'text-caution'
                    : 'text-alert'
                }`}
              >
                {opticalBudget.rxDbm.toFixed(2)} dBm
              </div>
              <div
                className={`mt-2 inline-flex items-center gap-1.5 text-xs font-medium ${
                  opticalBudget.tone === 'nominal'
                    ? 'text-nominal'
                    : opticalBudget.tone === 'caution'
                    ? 'text-caution'
                    : 'text-alert'
                }`}
              >
                {opticalBudget.tone === 'nominal' ? (
                  <CheckCircle2 className="w-4 h-4" />
                ) : (
                  <AlertTriangle className="w-4 h-4" />
                )}
                {opticalBudget.verdict}
              </div>
            </div>

            <dl className="divide-y divide-line border border-line rounded-sm text-xs font-mono">
              <div className="px-3 py-2 flex justify-between">
                <dt className="text-ink-subtle">Fiber Attenuation</dt>
                <dd>-{opticalBudget.fiberLoss.toFixed(2)} dB</dd>
              </div>
              <div className="px-3 py-2 flex justify-between">
                <dt className="text-ink-subtle">Splitters ({splitter1} + {splitter2})</dt>
                <dd>-{(opticalBudget.sp1 + opticalBudget.sp2).toFixed(2)} dB</dd>
              </div>
              <div className="px-3 py-2 flex justify-between">
                <dt className="text-ink-subtle">Splices &amp; Connectors</dt>
                <dd>-{(opticalBudget.spliceLoss + opticalBudget.connLoss).toFixed(2)} dB</dd>
              </div>
              <div className="px-3 py-2 flex justify-between">
                <dt className="text-ink-subtle">Safety Margin</dt>
                <dd>-{marginDb.toFixed(2)} dB</dd>
              </div>
              <div className="px-3 py-2 flex justify-between font-semibold bg-surface-subtle">
                <dt>Total Path Loss</dt>
                <dd>-{opticalBudget.totalLoss.toFixed(2)} dB</dd>
              </div>
            </dl>
          </div>
        </div>
      )}

      {/* #2 Fiber Core Continuity / Patch-Panel Map */}
      {subTab === 'patch' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!portLabel.trim() || !dbBox.trim()) return;
              await createFiberPatch(
                {odfRack, portLabel, feederCore, coreColor, dbBox, ponPort: patchPon, notes: patchNotes},
                actor
              );
              setPortLabel('');
              setDbBox('');
              setPatchNotes('');
              onToast({tone: 'success', title: 'ODF patch strand mapped'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-3 lg:grid-cols-6 gap-2.5 items-end"
          >
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">ODF Rack</span>
              <input value={odfRack} onChange={(e) => setOdfRack(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">Port *</span>
              <input value={portLabel} onChange={(e) => setPortLabel(e.target.value)} placeholder="P-01" required className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">Feeder Core</span>
              <input value={feederCore} onChange={(e) => setFeederCore(e.target.value)} placeholder="F1-C4" className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">Strand Color</span>
              <select value={coreColor} onChange={(e) => setCoreColor(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs">
                {FIBER_CORE_COLORS.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">Dest. DB Box *</span>
              <input value={dbBox} onChange={(e) => setDbBox(e.target.value)} placeholder="DB-07" required className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <button type="submit" className="h-10 px-3 bg-ink text-white text-xs font-medium rounded-sm inline-flex items-center justify-center gap-1.5">
              <Plus className="w-3.5 h-3.5" /> Add Patch
            </button>
          </form>

          {fiberPatches.length === 0 ? (
            <EmptyState icon={<Cable className="w-5 h-5" />} title="No ODF patches mapped" description="Map strand-to-strand feeder cores from ODF rack ports to street DB boxes." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">ODF Port</th>
                    <th className="px-3 py-2.5">Feeder Core</th>
                    <th className="px-3 py-2.5">Color</th>
                    <th className="px-3 py-2.5">Destination DB</th>
                    <th className="px-3 py-2.5">PON Port</th>
                    {actor.isAdmin && <th className="px-3 py-2.5 text-right">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-line font-mono">
                  {fiberPatches.map((p) => (
                    <tr key={p.id}>
                      <td className="px-3 py-2.5 font-semibold">{p.odfRack} · {p.portLabel}</td>
                      <td className="px-3 py-2.5">{p.feederCore}</td>
                      <td className="px-3 py-2.5 font-sans">{p.coreColor}</td>
                      <td className="px-3 py-2.5 text-accent font-semibold">{p.dbBox}</td>
                      <td className="px-3 py-2.5">{p.ponPort || '—'}</td>
                      {actor.isAdmin && (
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => deleteFiberPatch(p.id)}
                            className="p-1.5 text-alert hover:bg-alert/10 rounded-sm"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* #3 ONT Signal Health & Degradation Trend */}
      {subTab === 'signal' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = cpeAssets.find((a) => a.id === sigAssetId) || cpeAssets[0];
              if (!target) return;
              await recordOntSignalReading(target, Number(rxInput), Number(txInput), sigNote, actor);
              setSigNote('');
              onToast({tone: 'success', title: `Logged RX ${rxInput} dBm`, detail: target.assetTag});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5 items-end"
          >
            <label className="text-xs space-y-1 lg:col-span-2">
              <span className="text-ink-subtle">ONT / Router</span>
              <select value={sigAssetId || cpeAssets[0]?.id || ''} onChange={(e) => setSigAssetId(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs">
                {cpeAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} · {a.subscriberId || a.name}</option>
                ))}
              </select>
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">RX dBm</span>
              <input type="number" step="0.1" value={rxInput} onChange={(e) => setRxInput(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <label className="text-xs space-y-1">
              <span className="text-ink-subtle">TX dBm</span>
              <input type="number" step="0.1" value={txInput} onChange={(e) => setTxInput(e.target.value)} className="w-full h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            </label>
            <button type="submit" disabled={cpeAssets.length === 0} className="h-10 px-3 bg-ink text-white text-xs font-medium rounded-sm disabled:opacity-50">
              Log Reading
            </button>
          </form>

          <div className="bg-surface border border-line rounded-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">Asset / Subscriber</th>
                  <th className="px-3 py-2.5">Latest RX / TX</th>
                  <th className="px-3 py-2.5">Trend (Readings)</th>
                  <th className="px-3 py-2.5">Health</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {cpeAssets.map((a) => {
                  const hist = a.signalHistory || [];
                  const firstRx = hist[0]?.rxDbm;
                  const lastRx = a.signalRxDbm ?? hist[hist.length - 1]?.rxDbm;
                  const degraded =
                    (typeof lastRx === 'number' && lastRx < -26) ||
                    (typeof firstRx === 'number' && typeof lastRx === 'number' && firstRx - lastRx >= 3);
                  return (
                    <tr key={a.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold">{a.assetTag}</div>
                        <div className="text-ink-subtle">{a.subscriberId || a.name}</div>
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        {typeof lastRx === 'number' ? `${lastRx} dBm` : '—'}
                        {typeof a.signalTxDbm === 'number' ? ` / ${a.signalTxDbm} dBm` : ''}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[11px] text-ink-subtle">
                        {hist.length === 0
                          ? 'No readings yet'
                          : hist.slice(-5).map((r) => `${r.rxDbm}`).join(' → ')}
                      </td>
                      <td className="px-3 py-2.5">
                        {typeof lastRx !== 'number' ? (
                          <span className="text-ink-subtle">Unmeasured</span>
                        ) : degraded ? (
                          <span className="text-alert font-medium inline-flex items-center gap-1">
                            <AlertTriangle className="w-3.5 h-3.5" /> Degrading / Weak
                          </span>
                        ) : (
                          <span className="text-nominal font-medium">Healthy</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* #4 Auto-Generated Pole & Route Cut Sheets */}
      {subTab === 'cutsheet' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!cutSubId.trim() && !cutSubName.trim()) return;
              const sheetNo = await createRouteCutSheet(
                {
                  subscriberId: cutSubId,
                  subscriberName: cutSubName,
                  techName: cutTech,
                  splitterBox: cutSplitter,
                  estMeters: cutMeters,
                  poleIds: cutPoles,
                  notes: cutNotes,
                },
                actor
              );
              setCutSubId('');
              setCutSubName('');
              setCutPoles('');
              setCutNotes('');
              onToast({tone: 'success', title: `Cut sheet ${sheetNo} created`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
          >
            <input value={cutSubId} onChange={(e) => setCutSubId(e.target.value)} placeholder="PPPoE ID" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs font-mono" />
            <input value={cutSubName} onChange={(e) => setCutSubName(e.target.value)} placeholder="Subscriber Name" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs" />
            <input value={cutTech} onChange={(e) => setCutTech(e.target.value)} placeholder="Assigned Technician" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs" />
            <input value={cutSplitter} onChange={(e) => setCutSplitter(e.target.value)} placeholder="DB / Splitter (e.g. DB-04)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs font-mono" />
            <input type="number" min="0" value={cutMeters} onChange={(e) => setCutMeters(Number(e.target.value))} placeholder="Est. drop meters" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs font-mono" />
            <input value={cutPoles} onChange={(e) => setCutPoles(e.target.value)} placeholder="Pole IDs (e.g. P-12 → P-13 → P-14)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs sm:col-span-2" />
            <button type="submit" className="h-10 px-3 bg-ink text-white text-xs font-medium rounded-sm">
              Generate Cut Sheet
            </button>
          </form>

          {routeCutSheets.length === 0 ? (
            <EmptyState icon={<ClipboardList className="w-5 h-5" />} title="No route cut sheets" description="Build printable field sheets with pole sequence, splitter box, and drop cable estimate." />
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {routeCutSheets.map((s) => {
                const msg = `CUT SHEET ${s.sheetNo}\nSub: ${s.subscriberName} (${s.subscriberId})\nTech: ${s.techName}\nDB: ${s.splitterBox}\nEst Drop: ${s.estMeters}m\nPoles: ${s.poleIds}`;
                return (
                  <div key={s.id} className="bg-surface border border-line rounded-sm p-4 space-y-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-semibold text-sm">{s.sheetNo}</span>
                      <div className="flex items-center gap-1.5 print:hidden">
                        <a
                          href={buildWhatsAppUrl('', msg)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="h-8 px-2.5 border border-line rounded-sm inline-flex items-center gap-1 hover:bg-surface-subtle"
                        >
                          <MessageCircle className="w-3.5 h-3.5 text-nominal" /> Share
                        </a>
                        <button
                          type="button"
                          onClick={() => window.print()}
                          className="h-8 px-2.5 border border-line rounded-sm inline-flex items-center gap-1 hover:bg-surface-subtle"
                        >
                          <Printer className="w-3.5 h-3.5" /> Print
                        </button>
                        {actor.isAdmin && (
                          <button type="button" onClick={() => deleteRouteCutSheet(s.id)} className="p-1.5 text-alert hover:bg-alert/10 rounded-sm">
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="text-ink-subtle">Subscriber: <span className="text-ink font-medium">{s.subscriberName || '—'} ({s.subscriberId || '—'})</span></div>
                    <div className="flex flex-wrap gap-4 font-mono">
                      <span>Tech: {s.techName || '—'}</span>
                      <span>DB: {s.splitterBox || '—'}</span>
                      <span>Drop: {s.estMeters}m</span>
                    </div>
                    <div className="pt-1 border-t border-line font-mono text-[11px]">Poles: {s.poleIds || '—'}</div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* #5 Sub-Contractor / Franchise Consignment */}
      {subTab === 'subcon' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = assets.find((a) => a.id === subConAssetId) || assets[0];
              if (!target || !subConName.trim()) return;
              await updateAssetSubContractor(target, true, subConName);
              setSubConName('');
              onToast({tone: 'success', title: `Consigned ${target.assetTag} to ${subConName}`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-3 gap-2.5"
          >
            <select value={subConAssetId || assets[0]?.id || ''} onChange={(e) => setSubConAssetId(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs">
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>
              ))}
            </select>
            <input value={subConName} onChange={(e) => setSubConName(e.target.value)} placeholder="Sub-Contractor / Franchise Team Name" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs" />
            <button type="submit" className="h-10 px-3 bg-ink text-white text-xs font-medium rounded-sm">
              Assign Consignment
            </button>
          </form>

          {subContractorAssets.length === 0 ? (
            <EmptyState icon={<Users className="w-5 h-5" />} title="No sub-contractor stock" description="Track routers, drums, and drop wire issued to third-party installation teams separately from staff vans." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                  <tr>
                    <th className="px-3 py-2.5">Asset</th>
                    <th className="px-3 py-2.5">Team / Franchise</th>
                    <th className="px-3 py-2.5">Qty</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {subContractorAssets.map((a) => (
                    <tr key={a.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-mono font-semibold">{a.assetTag}</div>
                        <div className="text-ink-subtle">{a.name}</div>
                      </td>
                      <td className="px-3 py-2.5 font-medium">{a.subContractorName}</td>
                      <td className="px-3 py-2.5 font-mono">{a.quantity}</td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAssetSubContractor(a, false, '');
                            onToast({tone: 'info', title: `${a.assetTag} returned from consignment`});
                          }}
                          className="text-xs font-medium text-accent hover:underline"
                        >
                          Clear Consignment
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

      {/* #6 SLA Outage Timer & Downtime Log */}
      {subTab === 'sla' && (
        <div className="space-y-4">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!outageTitle.trim() || !outageSite.trim()) return;
              await createOutageIncident(
                {title: outageTitle, siteName: outageSite, slaTargetMinutes: Math.max(1, outageSlaMin || 60), severity: outageSeverity, notes: outageNotes},
                actor
              );
              setOutageTitle('');
              setOutageSite('');
              setOutageNotes('');
              onToast({tone: 'warning', title: 'SLA outage timer started'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-5 gap-2.5"
          >
            <input value={outageTitle} onChange={(e) => setOutageTitle(e.target.value)} placeholder="Incident (e.g. Feeder cut)" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs lg:col-span-2" />
            <input value={outageSite} onChange={(e) => setOutageSite(e.target.value)} placeholder="POP / Link" required className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs" />
            <select value={outageSeverity} onChange={(e) => setOutageSeverity(e.target.value as OutageSeverity)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs">
              <option value="minor">Minor</option>
              <option value="major">Major</option>
              <option value="critical">Critical</option>
            </select>
            <div className="flex gap-2">
              <input type="number" min="1" value={outageSlaMin} onChange={(e) => setOutageSlaMin(Number(e.target.value))} title="SLA Target Minutes" className="w-20 h-10 px-2 bg-canvas border border-line rounded-sm font-mono text-xs" />
              <button type="submit" className="flex-1 h-10 px-3 bg-alert text-white text-xs font-medium rounded-sm">Start</button>
            </div>
          </form>

          {outageIncidents.length === 0 ? (
            <EmptyState icon={<Clock className="w-5 h-5" />} title="No SLA incidents logged" description="Start a countdown timer when a POP or corporate link goes down to track restoration and SLA breaches." />
          ) : (
            <div className="space-y-2">
              {outageIncidents.map((inc) => {
                const elapsedMin = inc.restoredAtIso
                  ? inc.downtimeMinutes
                  : Math.max(0, Math.round((Date.now() - new Date(inc.startedAtIso).getTime()) / 60000));
                const isBreached = inc.breached || elapsedMin > inc.slaTargetMinutes;
                return (
                  <div key={inc.id} className="bg-surface border border-line rounded-sm p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <div className="font-semibold text-sm flex items-center gap-2">
                        <span>{inc.title}</span>
                        <span className={`font-mono text-[11px] uppercase ${isBreached ? 'text-alert' : inc.restoredAtIso ? 'text-nominal' : 'text-caution'}`}>
                          {inc.restoredAtIso ? (isBreached ? 'SLA Breached' : 'Restored OK') : isBreached ? 'BREACHED (Active)' : 'Active'}
                        </span>
                      </div>
                      <div className="text-ink-subtle font-mono mt-0.5">
                        {inc.siteName} · {elapsedMin}m / {inc.slaTargetMinutes}m SLA · {inc.severity}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {!inc.restoredAtIso && (
                        <button
                          type="button"
                          onClick={async () => {
                            const mins = await restoreOutageIncident(inc.id, inc.startedAtIso, inc.slaTargetMinutes);
                            onToast({tone: 'success', title: `Restored in ${mins} min`});
                          }}
                          className="h-9 px-3 bg-nominal text-white rounded-sm font-medium"
                        >
                          Mark Restored
                        </button>
                      )}
                      {actor.isAdmin && (
                        <button type="button" onClick={() => deleteOutageIncident(inc.id)} className="p-2 text-alert hover:bg-alert/10 rounded-sm">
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

      {/* #7 IP Address, VLAN & PPPoE Cross-Check */}
      {subTab === 'ipam' && (
        <div className="space-y-4">
          {duplicateIps.length > 0 && (
            <div className="p-3.5 border border-alert/40 bg-alert/5 rounded-sm text-xs text-alert flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">Duplicate Static IP Conflict Detected</div>
                {duplicateIps.map(([ip, list]) => (
                  <div key={ip} className="font-mono mt-0.5">
                    {ip}: {list.map((a) => a.assetTag).join(', ')}
                  </div>
                ))}
              </div>
            </div>
          )}

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const target = assets.find((a) => a.id === ipAssetId) || assets[0];
              if (!target) return;
              await updateAssetNetworkFields(target, ipValue.trim(), vlanValue.trim(), actor);
              setIpValue('');
              setVlanValue('');
              onToast({tone: 'success', title: `Saved IP/VLAN for ${target.assetTag}`});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5"
          >
            <select value={ipAssetId || assets[0]?.id || ''} onChange={(e) => setIpAssetId(e.target.value)} className="h-10 px-2.5 bg-canvas border border-line rounded-sm text-xs">
              {assets.map((a) => (
                <option key={a.id} value={a.id}>{a.assetTag} · {a.name}</option>
              ))}
            </select>
            <input value={ipValue} onChange={(e) => setIpValue(e.target.value)} placeholder="Static IP (e.g. 10.10.2.15)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            <input value={vlanValue} onChange={(e) => setVlanValue(e.target.value)} placeholder="VLAN ID (e.g. 120)" className="h-10 px-2.5 bg-canvas border border-line rounded-sm font-mono text-xs" />
            <button type="submit" className="h-10 px-3 bg-ink text-white text-xs font-medium rounded-sm">
              Assign IP / VLAN
            </button>
          </form>

          <div className="bg-surface border border-line rounded-sm overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-surface-subtle text-ink-subtle uppercase tracking-wider text-[11px] border-b border-line">
                <tr>
                  <th className="px-3 py-2.5">Asset</th>
                  <th className="px-3 py-2.5">Static IP</th>
                  <th className="px-3 py-2.5">VLAN</th>
                  <th className="px-3 py-2.5">PPPoE / Subscriber</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line font-mono">
                {assets
                  .filter((a) => a.ipAddress || a.vlanId || a.subscriberId)
                  .map((a) => {
                    const isDup = duplicateIps.some(([ip]) => ip === a.ipAddress?.trim());
                    return (
                      <tr key={a.id} className={isDup ? 'bg-alert/5' : ''}>
                        <td className="px-3 py-2.5 font-sans">
                          <div className="font-mono font-semibold">{a.assetTag}</div>
                          <div className="text-ink-subtle">{a.name}</div>
                        </td>
                        <td className={`px-3 py-2.5 ${isDup ? 'text-alert font-semibold' : ''}`}>
                          {a.ipAddress || '—'}
                        </td>
                        <td className="px-3 py-2.5">{a.vlanId || '—'}</td>
                        <td className="px-3 py-2.5">{a.subscriberId || '—'}</td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
