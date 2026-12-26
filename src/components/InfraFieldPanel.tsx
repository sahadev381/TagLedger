import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  BatteryCharging,
  Cpu,
  Plus,
  RadioTower,
  Scissors,
  Trash2,
  UserMinus,
  UtilityPole,
  Wrench,
} from 'lucide-react';
import {
  createFiberRemnant,
  createPoleLease,
  createTowerInspection,
  createUpsRuntimeLog,
  deleteFiberRemnant,
  deletePoleLease,
  deleteTowerInspection,
  deleteUpsRuntimeLog,
  markFiberRemnantUsed,
  updateAssetChurnFlag,
  updateAssetFirmware,
  updateAssetToolCalibration,
  updatePoleLeaseStatus,
} from '../lib/batch4Service';
import {addDaysIso, formatCurrency} from '../lib/format';
import {
  ActorInfo,
  AssetRecord,
  FiberRemnantRecord,
  PoleLeaseRecord,
  PoleLeaseStatus,
  ToastMessage,
  TowerInspectionRecord,
  UpsRuntimeLogRecord,
} from '../types';
import {EmptyState} from './UI';

type InfraSubTab = 'poles' | 'towers' | 'ups' | 'remnants' | 'firmware' | 'tools' | 'churn';

interface InfraFieldPanelProps {
  assets: AssetRecord[];
  poleLeases: PoleLeaseRecord[];
  towerInspections: TowerInspectionRecord[];
  upsRuntimeLogs: UpsRuntimeLogRecord[];
  fiberRemnants: FiberRemnantRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

export function InfraFieldPanel({
  assets,
  poleLeases,
  towerInspections,
  upsRuntimeLogs,
  fiberRemnants,
  actor,
  onToast,
}: InfraFieldPanelProps) {
  const [subTab, setSubTab] = useState<InfraSubTab>('poles');

  // #1 Pole Lease form
  const [plZone, setPlZone] = useState('');
  const [plAuth, setPlAuth] = useState('NEA Distribution');
  const [plCount, setPlCount] = useState(25);
  const [plRent, setPlRent] = useState(12500);
  const [plDue, setPlDue] = useState(addDaysIso(90));
  const [plRoute, setPlRoute] = useState('');

  // #2 Tower Inspection form
  const [twName, setTwName] = useState('');
  const [twInspector, setTwInspector] = useState(actor.displayName);
  const [twTilt, setTwTilt] = useState(true);
  const [twGuy, setTwGuy] = useState(true);
  const [twEarth, setTwEarth] = useState(2.5);
  const [twLightning, setTwLightning] = useState(true);
  const [twNext, setTwNext] = useState(addDaysIso(180));
  const [twNotes, setTwNotes] = useState('');

  // #3 UPS Runtime Log form
  const [upsPop, setUpsPop] = useState('');
  const [upsBank, setUpsBank] = useState('Bank A (4×100Ah)');
  const [upsOutage, setUpsOutage] = useState(120);
  const [upsBackup, setUpsBackup] = useState(95);
  const [upsVolt, setUpsVolt] = useState(46.2);
  const [upsSwap, setUpsSwap] = useState(false);

  // #4 Fiber Remnant form
  const [remCode, setRemCode] = useState('');
  const [remDrum, setRemDrum] = useState('');
  const [remType, setRemType] = useState('2F Drop Cable');
  const [remMeters, setRemMeters] = useState(85);
  const [remLoc, setRemLoc] = useState('Main Warehouse');

  // #5 Firmware Matrix state
  const [fwAssetId, setFwAssetId] = useState('');
  const [fwVer, setFwVer] = useState('');
  const [hwRev, setHwRev] = useState('');

  const cpeAssets = useMemo(
    () => assets.filter((a) => a.category === 'cpe' || a.category === 'network'),
    [assets]
  );

  const firmwareGroups = useMemo(() => {
    const map = new Map<string, {model: string; hw: string; fw: string; count: number; tags: string[]}>();
    for (const a of cpeAssets) {
      const model = a.model || a.name;
      const hw = a.hwRevision || 'Unset';
      const fw = a.firmwareVersion || 'Unset';
      const key = `${model}|${hw}|${fw}`;
      const existing = map.get(key) || {model, hw, fw, count: 0, tags: []};
      existing.count += 1;
      if (existing.tags.length < 4) existing.tags.push(a.assetTag);
      map.set(key, existing);
    }
    return [...map.values()].sort((a, b) => b.count - a.count);
  }, [cpeAssets]);

  // #6 Field Tools Custody & Calibration
  const toolAssets = useMemo(
    () => assets.filter((a) => a.category === 'tool' || /splicer|otdr|meter|cleaver|ladder/i.test(a.name)),
    [assets]
  );
  const [toolPickId, setToolPickId] = useState('');
  const [toolArcs, setToolArcs] = useState(0);
  const [toolCalDue, setToolCalDue] = useState(addDaysIso(120));

  // #7 Subscriber Churn & CPE Recovery Queue
  const [churnPickId, setChurnPickId] = useState('');
  const churnQueue = useMemo(() => {
    return assets
      .filter((a) => a.disconnectedAtIso)
      .map((a) => {
        const days = Math.max(
          0,
          Math.floor((Date.now() - new Date(a.disconnectedAtIso!).getTime()) / 86400000)
        );
        return {asset: a, days};
      })
      .sort((a, b) => b.days - a.days);
  }, [assets]);

  const tabs: {id: InfraSubTab; label: string; icon: React.ComponentType<{className?: string}>}[] = [
    {id: 'poles', label: `Pole Leases (${poleLeases.length})`, icon: UtilityPole},
    {id: 'towers', label: `Towers (${towerInspections.length})`, icon: RadioTower},
    {id: 'ups', label: `UPS Runtime (${upsRuntimeLogs.length})`, icon: BatteryCharging},
    {id: 'remnants', label: `Fiber Offcuts (${fiberRemnants.filter((r) => r.status === 'available').length})`, icon: Scissors},
    {id: 'firmware', label: 'FW / HW Matrix', icon: Cpu},
    {id: 'tools', label: `Tool Cal (${toolAssets.length})`, icon: Wrench},
    {id: 'churn', label: `Churn Recovery (${churnQueue.length})`, icon: UserMinus},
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

      {/* #1 Pole-to-Pole Lease & Electricity Rent */}
      {subTab === 'poles' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!plZone.trim()) return;
              await createPoleLease(
                {
                  zoneName: plZone,
                  authority: plAuth,
                  poleCount: plCount,
                  annualRent: plRent,
                  currency: 'NPR',
                  dueDate: plDue,
                  status: 'active',
                  feederRoute: plRoute,
                  notes: '',
                },
                actor
              );
              setPlZone('');
              setPlRoute('');
              onToast({tone: 'success', title: 'Pole lease saved'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label className="col-span-2 sm:col-span-1">
              <span className="text-ink-subtle block mb-1">Zone *</span>
              <input required value={plZone} onChange={(e) => setPlZone(e.target.value)} placeholder="Ward 4 / Kalanki" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Authority</span>
              <input value={plAuth} onChange={(e) => setPlAuth(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Poles</span>
              <input type="number" min={0} value={plCount} onChange={(e) => setPlCount(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Annual Rent</span>
              <input type="number" min={0} value={plRent} onChange={(e) => setPlRent(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Due Date</span>
              <input type="date" value={plDue} onChange={(e) => setPlDue(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="inline-flex items-center justify-center gap-1 min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>

          {poleLeases.length === 0 ? (
            <EmptyState icon={<UtilityPole className="w-5 h-5" />} title="No pole leases logged" description="Track NEA and municipality pole counts, annual rent due dates, and feeder routes." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Zone / Feeder</th>
                    <th className="p-3">Authority</th>
                    <th className="p-3 text-right">Poles</th>
                    <th className="p-3 text-right">Annual Rent</th>
                    <th className="p-3">Due</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {poleLeases.map((pl) => (
                    <tr key={pl.id}>
                      <td className="p-3 font-medium text-ink">{pl.zoneName}{pl.feederRoute ? <span className="block font-mono text-[11px] text-ink-subtle">{pl.feederRoute}</span> : null}</td>
                      <td className="p-3 text-ink-muted">{pl.authority}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{pl.poleCount}</td>
                      <td className="p-3 text-right font-mono tabular-nums">{formatCurrency(pl.annualRent, pl.currency)}</td>
                      <td className="p-3 font-mono tabular-nums">{pl.dueDate}</td>
                      <td className="p-3">
                        <select
                          value={pl.status}
                          onChange={async (e) => {
                            await updatePoleLeaseStatus(pl.id, e.target.value as PoleLeaseStatus);
                            onToast({tone: 'success', title: 'Lease status updated'});
                          }}
                          className="px-2 py-1 text-[11px] bg-surface-subtle border border-line rounded"
                        >
                          <option value="active">Active</option>
                          <option value="due_soon">Due Soon</option>
                          <option value="overdue">Overdue</option>
                          <option value="paid">Paid</option>
                        </select>
                      </td>
                      <td className="p-3 text-right">
                        {actor.isAdmin && (
                          <button type="button" onClick={() => void deletePoleLease(pl.id)} className="p-1.5 text-ink-subtle hover:text-alert">
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* #2 Tower Structural & Guy-Wire Inspection Log */}
      {subTab === 'towers' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!twName.trim()) return;
              await createTowerInspection(
                {
                  towerName: twName,
                  inspectedDate: localDateIso(),
                  inspector: twInspector || actor.displayName,
                  mastTiltOk: twTilt,
                  guyWireOk: twGuy,
                  earthResistanceOhm: twEarth,
                  lightningArrestorOk: twLightning,
                  nextDueDate: twNext,
                  notes: twNotes,
                },
                actor
              );
              setTwName('');
              setTwNotes('');
              onToast({tone: 'success', title: 'Tower inspection logged'});
            }}
            className="bg-surface border border-line rounded-sm p-4 space-y-3 text-xs"
          >
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 items-end">
              <label>
                <span className="text-ink-subtle block mb-1">Tower / Mast *</span>
                <input required value={twName} onChange={(e) => setTwName(e.target.value)} placeholder="POP-North 24m" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Inspector</span>
                <input value={twInspector} onChange={(e) => setTwInspector(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Earthing (Ω)</span>
                <input type="number" step="0.1" min={0} value={twEarth} onChange={(e) => setTwEarth(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <label>
                <span className="text-ink-subtle block mb-1">Next Due</span>
                <input type="date" value={twNext} onChange={(e) => setTwNext(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
              </label>
              <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Log Check</button>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={twTilt} onChange={(e) => setTwTilt(e.target.checked)} className="accent-accent" /> Mast Tilt OK
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={twGuy} onChange={(e) => setTwGuy(e.target.checked)} className="accent-accent" /> Guy-Wire Tension OK
              </label>
              <label className="inline-flex items-center gap-1.5 cursor-pointer">
                <input type="checkbox" checked={twLightning} onChange={(e) => setTwLightning(e.target.checked)} className="accent-accent" /> Lightning Arrestor OK
              </label>
              <input value={twNotes} onChange={(e) => setTwNotes(e.target.value)} placeholder="Climbing/safety notes" className="flex-1 min-w-[160px] min-h-[34px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </div>
          </form>

          {towerInspections.length === 0 ? (
            <EmptyState icon={<RadioTower className="w-5 h-5" />} title="No tower inspections yet" description="Record mast tilt, guy-wire tension, earthing resistance (Ω), and lightning arrestors." />
          ) : (
            <div className="grid md:grid-cols-2 gap-3">
              {towerInspections.map((t) => {
                const earthHigh = t.earthResistanceOhm > 5;
                return (
                  <div key={t.id} className="bg-surface border border-line rounded-sm p-4 text-xs space-y-1.5">
                    <div className="flex items-start justify-between">
                      <div>
                        <p className="font-semibold text-ink">{t.towerName}</p>
                        <p className="font-mono text-[11px] text-ink-subtle">Checked {t.inspectedDate} · {t.inspector}</p>
                      </div>
                      {actor.isAdmin && (
                        <button type="button" onClick={() => void deleteTowerInspection(t.id)} className="text-ink-subtle hover:text-alert">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px]">
                      <span className={t.mastTiltOk ? 'text-nominal' : 'text-alert'}>Tilt: {t.mastTiltOk ? 'OK' : 'ISSUE'}</span>
                      <span className={t.guyWireOk ? 'text-nominal' : 'text-alert'}>Guy: {t.guyWireOk ? 'OK' : 'ISSUE'}</span>
                      <span className={t.lightningArrestorOk ? 'text-nominal' : 'text-alert'}>LA: {t.lightningArrestorOk ? 'OK' : 'ISSUE'}</span>
                      <span className={earthHigh ? 'text-alert font-semibold' : 'text-ink'}>Earth: {t.earthResistanceOhm} Ω</span>
                    </div>
                    <p className="text-ink-muted">Next due: <span className="font-mono">{t.nextDueDate}</span>{t.notes ? ` · ${t.notes}` : ''}</p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* #3 UPS & Battery Runtime / Swap Log */}
      {subTab === 'ups' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!upsPop.trim()) return;
              await createUpsRuntimeLog(
                {
                  popName: upsPop,
                  batteryBankLabel: upsBank,
                  logDate: localDateIso(),
                  outageMinutes: upsOutage,
                  actualBackupMinutes: upsBackup,
                  voltageEnd: upsVolt,
                  needsSwap: upsSwap,
                  notes: '',
                },
                actor
              );
              setUpsPop('');
              onToast({tone: 'success', title: 'UPS runtime log saved'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">POP Site *</span>
              <input required value={upsPop} onChange={(e) => setUpsPop(e.target.value)} placeholder="Main POP" className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Battery Bank</span>
              <input value={upsBank} onChange={(e) => setUpsBank(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Outage (min)</span>
              <input type="number" min={0} value={upsOutage} onChange={(e) => setUpsOutage(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Actual Backup (m)</span>
              <input type="number" min={0} value={upsBackup} onChange={(e) => setUpsBackup(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">End Voltage (V)</span>
              <input type="number" step="0.1" value={upsVolt} onChange={(e) => setUpsVolt(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <div className="flex items-center gap-2">
              <label className="inline-flex items-center gap-1 whitespace-nowrap">
                <input type="checkbox" checked={upsSwap} onChange={(e) => setUpsSwap(e.target.checked)} className="accent-alert" /> Swap?
              </label>
              <button type="submit" className="flex-1 min-h-[38px] px-2 bg-accent text-white font-semibold rounded-md">Log</button>
            </div>
          </form>

          {upsRuntimeLogs.length === 0 ? (
            <EmptyState icon={<BatteryCharging className="w-5 h-5" />} title="No battery runtime logs" description="Log actual POP backup minutes during outages to plan battery bank swaps early." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Date</th>
                    <th className="p-3">POP / Bank</th>
                    <th className="p-3 text-right">Outage</th>
                    <th className="p-3 text-right">Backup</th>
                    <th className="p-3 text-right">End V</th>
                    <th className="p-3">Health</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {upsRuntimeLogs.map((u) => {
                    const ratio = u.outageMinutes > 0 ? Math.round((u.actualBackupMinutes / u.outageMinutes) * 100) : 100;
                    return (
                      <tr key={u.id}>
                        <td className="p-3 font-mono tabular-nums">{u.logDate}</td>
                        <td className="p-3"><span className="font-semibold text-ink">{u.popName}</span><span className="block text-ink-subtle">{u.batteryBankLabel}</span></td>
                        <td className="p-3 text-right font-mono tabular-nums">{u.outageMinutes}m</td>
                        <td className="p-3 text-right font-mono tabular-nums">{u.actualBackupMinutes}m ({ratio}%)</td>
                        <td className="p-3 text-right font-mono tabular-nums">{u.voltageEnd}V</td>
                        <td className={`p-3 font-semibold ${u.needsSwap || ratio < 70 ? 'text-alert' : 'text-nominal'}`}>
                          {u.needsSwap ? 'Needs Swap' : ratio < 70 ? 'Degrading' : 'Healthy'}
                        </td>
                        <td className="p-3 text-right">
                          {actor.isAdmin && (
                            <button type="button" onClick={() => void deleteUpsRuntimeLog(u.id)} className="text-ink-subtle hover:text-alert">
                              <Trash2 className="w-3.5 h-3.5" />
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

      {/* #4 Fiber Drum Offcut & Remnant Pool */}
      {subTab === 'remnants' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!remCode.trim()) return;
              await createFiberRemnant(
                {
                  coilCode: remCode,
                  sourceDrumTag: remDrum,
                  cableType: remType,
                  metersLeft: remMeters,
                  locationName: remLoc,
                  notes: '',
                },
                actor
              );
              setRemCode('');
              setRemDrum('');
              onToast({tone: 'success', title: 'Fiber offcut coil saved'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Coil Code *</span>
              <input required value={remCode} onChange={(e) => setRemCode(e.target.value)} placeholder="REM-014" className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Source Drum</span>
              <input value={remDrum} onChange={(e) => setRemDrum(e.target.value)} placeholder="FBR-DRUM-01" className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Cable Type</span>
              <input value={remType} onChange={(e) => setRemType(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Meters Left</span>
              <input type="number" min={1} value={remMeters} onChange={(e) => setRemMeters(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Location</span>
              <input value={remLoc} onChange={(e) => setRemLoc(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Add Offcut</button>
          </form>

          {fiberRemnants.length === 0 ? (
            <EmptyState icon={<Scissors className="w-5 h-5" />} title="No fiber remnants tracked" description="Log short leftover coils (30m–120m) so crews reuse scraps before opening new reels." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Coil Code</th>
                    <th className="p-3">Type / Source</th>
                    <th className="p-3 text-right">Meters</th>
                    <th className="p-3">Location</th>
                    <th className="p-3">Status</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {fiberRemnants.map((r) => (
                    <tr key={r.id}>
                      <td className="p-3 font-mono font-semibold text-ink">{r.coilCode}</td>
                      <td className="p-3">{r.cableType}{r.sourceDrumTag ? ` · from ${r.sourceDrumTag}` : ''}</td>
                      <td className="p-3 text-right font-mono font-semibold tabular-nums">{r.metersLeft}m</td>
                      <td className="p-3 text-ink-muted">{r.locationName}</td>
                      <td className={`p-3 font-semibold ${r.status === 'available' ? 'text-nominal' : 'text-ink-subtle'}`}>{r.status === 'available' ? 'Reusable' : 'Used'}</td>
                      <td className="p-3 text-right space-x-2">
                        {r.status === 'available' && (
                          <button type="button" onClick={() => void markFiberRemnantUsed(r.id)} className="px-2 py-1 text-[11px] border border-line rounded hover:bg-surface-subtle">Mark Used</button>
                        )}
                        {actor.isAdmin && (
                          <button type="button" onClick={() => void deleteFiberRemnant(r.id)} className="text-ink-subtle hover:text-alert">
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

      {/* #5 CPE Firmware & Hardware-Revision Matrix */}
      {subTab === 'firmware' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!fwAssetId) return;
              await updateAssetFirmware(fwAssetId, fwVer, hwRev);
              setFwVer('');
              setHwRev('');
              onToast({tone: 'success', title: 'Firmware / HW revision updated'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">CPE / Network Asset</span>
              <select required value={fwAssetId} onChange={(e) => setFwAssetId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="">Select unit…</option>
                {cpeAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.model || a.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">HW Revision</span>
              <input value={hwRev} onChange={(e) => setHwRev(e.target.value)} placeholder="v2.1" className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Firmware Build</span>
              <input value={fwVer} onChange={(e) => setFwVer(e.target.value)} placeholder="V5.1.2-r4" className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Tag Version</button>
          </form>

          {firmwareGroups.length === 0 ? (
            <EmptyState icon={<Cpu className="w-5 h-5" />} title="No CPE/network assets yet" description="Register routers, ONTs, or switches to group them by hardware revision and firmware build." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Model</th>
                    <th className="p-3">HW Rev</th>
                    <th className="p-3">Firmware</th>
                    <th className="p-3 text-right">Units</th>
                    <th className="p-3">Sample Tags</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {firmwareGroups.map((g, i) => (
                    <tr key={`${g.model}-${g.hw}-${g.fw}-${i}`}>
                      <td className="p-3 font-medium text-ink">{g.model}</td>
                      <td className="p-3 font-mono">{g.hw}</td>
                      <td className="p-3 font-mono">{g.fw}</td>
                      <td className="p-3 text-right font-mono font-semibold tabular-nums">{g.count}</td>
                      <td className="p-3 font-mono text-ink-subtle">{g.tags.join(', ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* #6 Field Crew Tool Custody & Calibration Log */}
      {subTab === 'tools' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!toolPickId) return;
              await updateAssetToolCalibration(toolPickId, toolArcs, toolCalDue);
              onToast({tone: 'success', title: 'Tool calibration & arc count updated'});
            }}
            className="bg-surface border border-line rounded-sm p-4 grid grid-cols-1 sm:grid-cols-4 gap-2.5 text-xs items-end"
          >
            <label>
              <span className="text-ink-subtle block mb-1">Splicer / OTDR / Tool</span>
              <select required value={toolPickId} onChange={(e) => setToolPickId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="">Select tool…</option>
                {toolAssets.map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.name}</option>
                ))}
              </select>
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Splice Arc Count</span>
              <input type="number" min={0} value={toolArcs} onChange={(e) => setToolArcs(Number(e.target.value) || 0)} className="w-full min-h-[38px] px-2.5 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <label>
              <span className="text-ink-subtle block mb-1">Calibration Due</span>
              <input type="date" value={toolCalDue} onChange={(e) => setToolCalDue(e.target.value)} className="w-full min-h-[38px] px-2 font-mono bg-surface-subtle border border-line rounded-md" />
            </label>
            <button type="submit" className="min-h-[38px] px-3 bg-accent text-white font-semibold rounded-md">Save Log</button>
          </form>

          {toolAssets.length === 0 ? (
            <EmptyState icon={<Wrench className="w-5 h-5" />} title="No field tools catalogued" description="Add fusion splicers, OTDRs, power meters, or ladders under the Tool category." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">Asset Tag</th>
                    <th className="p-3">Tool</th>
                    <th className="p-3">Custodian / Site</th>
                    <th className="p-3 text-right">Arc Count</th>
                    <th className="p-3">Cal Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {toolAssets.map((a) => {
                    const overdue = a.calibrationDueDate && a.calibrationDueDate < localDateIso();
                    return (
                      <tr key={a.id}>
                        <td className="p-3 font-mono font-semibold text-ink">{a.assetTag}</td>
                        <td className="p-3">{a.name}</td>
                        <td className="p-3 text-ink-muted">{a.assignedTo || a.locationName}</td>
                        <td className="p-3 text-right font-mono tabular-nums">{a.arcCount ?? '—'}</td>
                        <td className={`p-3 font-mono ${overdue ? 'text-alert font-semibold' : 'text-ink-muted'}`}>
                          {a.calibrationDueDate || 'Not set'}{overdue ? ' (OVERDUE)' : ''}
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

      {/* #7 Subscriber Churn & CPE Recovery Queue */}
      {subTab === 'churn' && (
        <div className="space-y-3">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (!churnPickId) return;
              await updateAssetChurnFlag(churnPickId, new Date().toISOString());
              setChurnPickId('');
              onToast({tone: 'warning', title: 'Flagged disconnected CPE for recovery'});
            }}
            className="bg-surface border border-line rounded-sm p-4 flex flex-wrap items-end gap-2.5 text-xs"
          >
            <label className="flex-1 min-w-[220px]">
              <span className="text-ink-subtle block mb-1">Mark Subscriber CPE Disconnected</span>
              <select required value={churnPickId} onChange={(e) => setChurnPickId(e.target.value)} className="w-full min-h-[38px] px-2.5 bg-surface-subtle border border-line rounded-md">
                <option value="">Select deployed router / ONT…</option>
                {assets.filter((a) => !a.disconnectedAtIso && (a.subscriberId || a.category === 'cpe')).map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.subscriberId || a.name}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="min-h-[38px] px-4 bg-caution text-white font-semibold rounded-md">Add to Recovery Queue</button>
          </form>

          {churnQueue.length === 0 ? (
            <EmptyState icon={<UserMinus className="w-5 h-5" />} title="No pending CPE recoveries" description="Flag disconnected subscriber routers past 7/15/30 days to stop unreturned hardware losses." />
          ) : (
            <div className="bg-surface border border-line rounded-sm overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="border-b border-line text-ink-subtle">
                  <tr>
                    <th className="p-3">CPE Tag</th>
                    <th className="p-3">Subscriber</th>
                    <th className="p-3">Phone</th>
                    <th className="p-3 text-right">Days Pending</th>
                    <th className="p-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {churnQueue.map(({asset, days}) => (
                    <tr key={asset.id}>
                      <td className="p-3 font-mono font-semibold text-ink">{asset.assetTag}</td>
                      <td className="p-3">{asset.subscriberId || asset.assignedTo || '—'}</td>
                      <td className="p-3 font-mono text-ink-muted">{asset.subscriberPhone || '—'}</td>
                      <td className={`p-3 text-right font-mono font-semibold tabular-nums ${days >= 30 ? 'text-alert' : days >= 15 ? 'text-caution' : 'text-ink'}`}>
                        {days}d
                      </td>
                      <td className="p-3 text-right">
                        <button
                          type="button"
                          onClick={async () => {
                            await updateAssetChurnFlag(asset.id, '');
                            onToast({tone: 'success', title: `${asset.assetTag} cleared from recovery queue`});
                          }}
                          className="px-2.5 py-1 text-[11px] font-medium border border-nominal/40 text-nominal rounded hover:bg-nominal/10"
                        >
                          Mark Recovered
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
