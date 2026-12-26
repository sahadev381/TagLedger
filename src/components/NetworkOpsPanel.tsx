import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  AdvancedMarker,
  APIProvider,
  InfoWindow,
  Map as GoogleMap,
  Pin,
} from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  ExternalLink,
  GitBranch,
  LocateFixed,
  MapPin,
  MessageCircle,
  Plus,
  Search,
  Send,
  Trash2,
  WifiOff,
} from 'lucide-react';
import {formatDualDate} from '../lib/bsDate';
import {buildMapsExternalUrl, buildSmsUrl, buildWhatsAppUrl} from '../lib/comms';
import {formatCurrency, getDueState} from '../lib/format';
import {
  AssetRecord,
  CurrencyCode,
  LocationRecord,
  MAINTENANCE_TASK_LABELS,
  MaintenanceTaskRecord,
  MaintenanceTaskType,
  SpliceLogRecord,
  SplitterRatio,
  TechSettlementRecord,
} from '../types';
import {EmptyState, ModalShell} from './UI';

export type NetworkSubTab = 'pon' | 'map' | 'splice' | 'outage' | 'maint' | 'settle' | 'loaners';

interface NetworkOpsPanelProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  spliceLogs: SpliceLogRecord[];
  maintenanceTasks: MaintenanceTaskRecord[];
  techSettlements: TechSettlementRecord[];
  isAdmin: boolean;
  actorName: string;
  onCreateSplice: (input: {
    closureCode: string;
    locationName: string;
    splitterRatio: SplitterRatio;
    coreColors: string;
    ponPort: string;
    lossDbm: number;
    lat?: number;
    lng?: number;
    notes: string;
  }) => Promise<void>;
  onDeleteSplice: (id: string) => Promise<void>;
  onCreateMaintenance: (input: {
    title: string;
    siteName: string;
    taskType: MaintenanceTaskType;
    intervalDays: number;
    nextDueDate: string;
    assignee: string;
    notes: string;
  }) => Promise<void>;
  onCompleteMaintenance: (id: string, intervalDays: number) => Promise<void>;
  onDeleteMaintenance: (id: string) => Promise<void>;
  onCreateSettlement: (input: {
    techName: string;
    shiftDate: string;
    ontsIssued: number;
    ontsReturned: number;
    fiberMetersUsed: number;
    cashCollected: number;
    currency: CurrencyCode;
    notes: string;
  }) => Promise<void>;
  onSettleShift: (id: string) => Promise<void>;
  onDeleteSettlement: (id: string) => Promise<void>;
  onUpdateLocationCoords?: (loc: LocationRecord, lat: number, lng: number) => Promise<void>;
}

interface PinTarget {
  id: string;
  kind: 'location' | 'splice';
  title: string;
  subtitle: string;
  lat: number;
  lng: number;
  meta: string;
}

const DEFAULT_CENTER = {lat: 27.7172, lng: 85.324};
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

export const NetworkOpsPanel: React.FC<NetworkOpsPanelProps> = ({
  assets,
  locations,
  spliceLogs,
  maintenanceTasks,
  techSettlements,
  isAdmin,
  actorName,
  onCreateSplice,
  onDeleteSplice,
  onCreateMaintenance,
  onCompleteMaintenance,
  onDeleteMaintenance,
  onCreateSettlement,
  onSettleShift,
  onDeleteSettlement,
  onUpdateLocationCoords,
}) => {
  const [subTab, setSubTab] = useState<NetworkSubTab>('pon');
  const [ponCapacityMax, setPonCapacityMax] = useState<number>(64);
  const [selectedPin, setSelectedPin] = useState<PinTarget | null>(null);
  const [mapAssignLocId, setMapAssignLocId] = useState<string>('');
  const [mapMsg, setMapMsg] = useState<string>('');

  // Outage Impact Lookup
  const [outageMode, setOutageMode] = useState<'location' | 'pon' | 'query'>('pon');
  const [outageTarget, setOutageTarget] = useState('');

  // Modals
  const [spliceModal, setSpliceModal] = useState(false);
  const [closureCode, setClosureCode] = useState('');
  const [spLocation, setSpLocation] = useState('');
  const [spRatio, setSpRatio] = useState<SplitterRatio>('1:8');
  const [spColors, setSpColors] = useState('Blue / Orange / Green');
  const [spPon, setSpPon] = useState('');
  const [spLoss, setSpLoss] = useState('-18.5');
  const [spLat, setSpLat] = useState('');
  const [spLng, setSpLng] = useState('');
  const [spNotes, setSpNotes] = useState('');

  const [maintModal, setMaintModal] = useState(false);
  const [mtTitle, setMtTitle] = useState('');
  const [mtSite, setMtSite] = useState('');
  const [mtType, setMtType] = useState<MaintenanceTaskType>('battery_load');
  const [mtInterval, setMtInterval] = useState('30');
  const [mtDue, setMtDue] = useState(() => localDateIso());
  const [mtAssignee, setMtAssignee] = useState(actorName);
  const [mtNotes, setMtNotes] = useState('');

  const [settleModal, setSettleModal] = useState(false);
  const [stTech, setStTech] = useState(actorName);
  const [stDate, setStDate] = useState(() => localDateIso());
  const [stIssued, setStIssued] = useState('0');
  const [stReturned, setStReturned] = useState('0');
  const [stMeters, setStMeters] = useState('0');
  const [stCash, setStCash] = useState('0');
  const [stCurrency, setStCurrency] = useState<CurrencyCode>('NPR');
  const [stNotes, setStNotes] = useState('');

  const [saving, setSaving] = useState(false);

  // 1. OLT / PON Port Capacity Map
  const ponGroups = useMemo(() => {
    const groups: Record<string, AssetRecord[]> = {};
    for (const a of assets) {
      if (a.status === 'retired') continue;
      const port = (a.ponPort || '').trim();
      if (!port) continue;
      if (!groups[port]) groups[port] = [];
      groups[port].push(a);
    }
    return Object.entries(groups)
      .map(([port, list]) => ({
        port,
        count: list.length,
        items: list,
        pct: Math.round((list.length / Math.max(1, ponCapacityMax)) * 100),
      }))
      .sort((a, b) => b.count - a.count || a.port.localeCompare(b.port));
  }, [assets, ponCapacityMax]);

  // 2. Map Pins (only real user-entered coordinates)
  const pins = useMemo<PinTarget[]>(() => {
    const list: PinTarget[] = [];
    for (const loc of locations) {
      if (typeof loc.lat === 'number' && typeof loc.lng === 'number') {
        const cpeCount = assets.filter((a) => a.locationId === loc.id && a.status !== 'retired').length;
        list.push({
          id: `loc-${loc.id}`,
          kind: 'location',
          title: `${loc.name} (${loc.code})`,
          subtitle: loc.type.toUpperCase(),
          lat: loc.lat,
          lng: loc.lng,
          meta: `${cpeCount} asset(s) · ${loc.address || 'No street note'}`,
        });
      }
    }
    for (const sp of spliceLogs) {
      if (typeof sp.lat === 'number' && typeof sp.lng === 'number') {
        list.push({
          id: `sp-${sp.id}`,
          kind: 'splice',
          title: sp.closureCode,
          subtitle: `Splitter ${sp.splitterRatio} · ${sp.lossDbm} dBm`,
          lat: sp.lat,
          lng: sp.lng,
          meta: `${sp.locationName}${sp.ponPort ? ` · PON ${sp.ponPort}` : ''}`,
        });
      }
    }
    return list;
  }, [locations, spliceLogs, assets]);

  const mapCenter = useMemo(() => {
    if (pins.length === 0) return DEFAULT_CENTER;
    const avgLat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
    const avgLng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;
    return {lat: avgLat, lng: avgLng};
  }, [pins]);

  // 3. Outage Impact Lookup
  const impactedAssets = useMemo(() => {
    const q = outageTarget.trim().toLowerCase();
    if (!q) return [];
    return assets.filter((a) => {
      if (a.status === 'retired') return false;
      if (outageMode === 'location') return a.locationId === outageTarget;
      if (outageMode === 'pon') return (a.ponPort || '').toLowerCase() === q;
      return (
        (a.ponPort || '').toLowerCase().includes(q) ||
        (a.locationName || '').toLowerCase().includes(q) ||
        (a.notes || '').toLowerCase().includes(q) ||
        (a.subscriberId || '').toLowerCase().includes(q)
      );
    });
  }, [assets, outageMode, outageTarget]);

  // 4. Loaner & Demo Gear Reminders
  const loaners = useMemo(() => {
    return assets
      .filter((a) => a.status === 'assigned' && a.expectedReturnDate)
      .map((a) => ({asset: a, due: getDueState(a.expectedReturnDate, a.status)}))
      .sort((a, b) => (a.asset.expectedReturnDate || '').localeCompare(b.asset.expectedReturnDate || ''));
  }, [assets]);

  const captureGps = (onResult: (lat: string, lng: string) => void) => {
    if (!navigator.geolocation) {
      setMapMsg('GPS not available on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        onResult(pos.coords.latitude.toFixed(6), pos.coords.longitude.toFixed(6));
        setMapMsg(`Captured GPS ${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
      },
      () => setMapMsg('Could not read GPS permission.'),
      {enableHighAccuracy: true, timeout: 8000}
    );
  };

  const todayIso = localDateIso();

  return (
    <div className="space-y-5">
      {/* Compact Sub-navigation */}
      <div className="flex flex-wrap gap-1.5 border-b border-line pb-3">
        {(
          [
            {id: 'pon', label: `OLT / PON (${ponGroups.length})`},
            {id: 'map', label: `GPS Map (${pins.length})`},
            {id: 'splice', label: `Splice Logs (${spliceLogs.length})`},
            {id: 'outage', label: 'Outage Impact'},
            {id: 'maint', label: `Maintenance (${maintenanceTasks.length})`},
            {id: 'settle', label: `Tech Settlements (${techSettlements.length})`},
            {id: 'loaners', label: `Loaners (${loaners.length})`},
          ] as {id: NetworkSubTab; label: string}[]
        ).map((t) => (
          <button
            key={t.id}
            onClick={() => setSubTab(t.id)}
            className={`px-3 py-1.5 min-h-[38px] text-xs font-medium rounded-lg border transition-colors ${
              subTab === t.id
                ? 'bg-ink text-white border-ink'
                : 'bg-surface border-line text-ink-muted hover:text-ink'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* 1. OLT / PON Port Capacity Map */}
      {subTab === 'pon' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">OLT / PON Port Capacity Map</h3>
              <p className="text-xs text-ink-muted">Live ONT count per slot/PON port to spot free or overloaded splits.</p>
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              Max ONTs / port
              <select
                value={ponCapacityMax}
                onChange={(e) => setPonCapacityMax(Number(e.target.value))}
                className="px-2 py-1.5 rounded-lg border border-line bg-surface text-ink font-mono text-xs"
              >
                <option value={32}>32</option>
                <option value={64}>64</option>
                <option value={128}>128</option>
              </select>
            </label>
          </div>
          {ponGroups.length === 0 ? (
            <EmptyState
              icon={<GitBranch className="w-5 h-5" />}
              title="No PON ports assigned yet"
              description="Assign a PON Port (e.g. OLT-1/0/1/4) when issuing an ONT or editing an asset."
            />
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {ponGroups.map((g) => {
                const overloaded = g.pct >= 85;
                const warm = g.pct >= 65 && !overloaded;
                return (
                  <div key={g.port} className="bg-surface border border-line rounded-lg p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-semibold text-ink">{g.port}</span>
                      <span
                        className={`font-mono text-xs font-semibold tabular-nums ${
                          overloaded ? 'text-alert' : warm ? 'text-caution' : 'text-nominal'
                        }`}
                      >
                        {g.count}/{ponCapacityMax} ({g.pct}%)
                      </span>
                    </div>
                    <div className="mt-2 h-2 bg-surface-subtle rounded-full overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          overloaded ? 'bg-alert' : warm ? 'bg-caution' : 'bg-nominal'
                        }`}
                        style={{width: `${Math.max(4, Math.min(100, g.pct))}%`}}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {g.items.slice(0, 6).map((item) => (
                        <span
                          key={item.id}
                          className="font-mono text-[10px] text-ink-muted bg-surface-subtle border border-line px-1.5 py-0.5 rounded"
                        >
                          {item.subscriberId || item.assetTag}
                        </span>
                      ))}
                      {g.items.length > 6 && (
                        <span className="text-[10px] text-ink-subtle">+{g.items.length - 6} more</span>
                      )}
                    </div>
                    <button
                      onClick={() => {
                        setOutageMode('pon');
                        setOutageTarget(g.port);
                        setSubTab('outage');
                      }}
                      className="mt-3 text-[11px] font-medium text-accent hover:underline"
                    >
                      Inspect outage impact →
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 2. Interactive GPS Map of POPs, Towers & Splices */}
      {subTab === 'map' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">POPs, Towers &amp; Splice GPS Map</h3>
              <p className="text-xs text-ink-muted">
                Real saved coordinates from your depots, POP towers, and fiber joint closures.
              </p>
            </div>
            {isAdmin && locations.length > 0 && onUpdateLocationCoords && (
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <select
                  value={mapAssignLocId}
                  onChange={(e) => setMapAssignLocId(e.target.value)}
                  className="px-2.5 py-1.5 min-h-[38px] border border-line rounded-lg bg-surface text-ink"
                >
                  <option value="">Pin a location by click/GPS…</option>
                  {locations.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.name} ({l.code})
                    </option>
                  ))}
                </select>
                {mapAssignLocId && (
                  <button
                    onClick={() =>
                      captureGps((lat, lng) => {
                        const target = locations.find((l) => l.id === mapAssignLocId);
                        if (target) {
                          void onUpdateLocationCoords(target, Number(lat), Number(lng));
                          setMapAssignLocId('');
                        }
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[38px] rounded-lg border border-line bg-surface hover:bg-surface-subtle text-ink font-medium"
                  >
                    <LocateFixed className="w-3.5 h-3.5 text-accent" />
                    Pin My GPS
                  </button>
                )}
              </div>
            )}
          </div>

          {mapMsg && (
            <p className="text-xs text-accent font-medium">{mapMsg}</p>
          )}

          {MAPS_API_KEY ? (
            <div className="h-[420px] w-full rounded-lg overflow-hidden border border-line bg-surface-subtle">
              <APIProvider apiKey={MAPS_API_KEY}>
                <GoogleMap
                  defaultCenter={mapCenter}
                  defaultZoom={pins.length > 0 ? 13 : 11}
                  mapId="DEMO_MAP_ID"
                  internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
                  gestureHandling="greedy"
                  onClick={(ev) => {
                    if (!mapAssignLocId || !onUpdateLocationCoords || !ev.detail.latLng) return;
                    const target = locations.find((l) => l.id === mapAssignLocId);
                    if (!target) return;
                    const {lat, lng} = ev.detail.latLng;
                    void onUpdateLocationCoords(target, Number(lat.toFixed(6)), Number(lng.toFixed(6)));
                    setMapMsg(`Pinned ${target.name} to ${lat.toFixed(5)}, ${lng.toFixed(5)}`);
                    setMapAssignLocId('');
                  }}
                >
                  {pins.map((pin) => (
                    <AdvancedMarker
                      key={pin.id}
                      position={{lat: pin.lat, lng: pin.lng}}
                      title={pin.title}
                      onClick={() => setSelectedPin(pin)}
                    >
                      <Pin
                        background={pin.kind === 'location' ? '#0B5FFF' : '#15803D'}
                        borderColor="#ffffff"
                        glyphColor="#ffffff"
                      />
                    </AdvancedMarker>
                  ))}
                  {selectedPin && (
                    <InfoWindow
                      position={{lat: selectedPin.lat, lng: selectedPin.lng}}
                      onCloseClick={() => setSelectedPin(null)}
                    >
                      <div className="text-xs text-ink p-1 max-w-[220px]">
                        <p className="font-bold text-sm">{selectedPin.title}</p>
                        <p className="font-mono text-[11px] text-ink-muted mt-0.5">{selectedPin.subtitle}</p>
                        <p className="text-ink-muted mt-1">{selectedPin.meta}</p>
                        <a
                          href={buildMapsExternalUrl(selectedPin.lat, selectedPin.lng, selectedPin.title)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 mt-2 text-accent font-medium hover:underline"
                        >
                          Open directions <ExternalLink className="w-3 h-3" />
                        </a>
                      </div>
                    </InfoWindow>
                  )}
                </GoogleMap>
              </APIProvider>
            </div>
          ) : (
            <div className="border border-line rounded-lg bg-surface p-6 text-xs text-ink-muted">
              Map key is loading or not configured. Your saved coordinates remain listed below.
            </div>
          )}

          {pins.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
              {pins.map((p) => (
                <div key={p.id} className="bg-surface border border-line rounded-lg p-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink truncate flex items-center gap-1.5">
                      <MapPin className={`w-3.5 h-3.5 shrink-0 ${p.kind === 'location' ? 'text-accent' : 'text-nominal'}`} />
                      {p.title}
                    </p>
                    <p className="font-mono text-[11px] text-ink-muted mt-0.5 tabular-nums">
                      {p.lat.toFixed(5)}, {p.lng.toFixed(5)}
                    </p>
                    <p className="text-[11px] text-ink-subtle mt-0.5 truncate">{p.meta}</p>
                  </div>
                  <a
                    href={buildMapsExternalUrl(p.lat, p.lng, p.title)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="p-2 text-accent hover:bg-surface-subtle rounded-lg shrink-0"
                    title="Open in Google Maps"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Fiber Splice & Joint Closure Log */}
      {subTab === 'splice' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">Fiber Splice &amp; Joint Closure Log</h3>
              <p className="text-xs text-ink-muted">Core colors, splitter ratios, GPS pins, and optical power loss (dBm).</p>
            </div>
            <button
              onClick={() => setSpliceModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Log Splice / DB Box
            </button>
          </div>
          {spliceLogs.length === 0 ? (
            <EmptyState
              icon={<GitBranch className="w-5 h-5" />}
              title="No splice logs recorded"
              description="Track pole closures, DB splitter boxes, core colors, and optical loss readings here."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {spliceLogs.map((sp) => {
                const badLoss = sp.lossDbm <= -25;
                const warnLoss = sp.lossDbm <= -22 && !badLoss;
                return (
                  <div key={sp.id} className="bg-surface border border-line rounded-lg p-4 flex flex-col gap-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-mono text-sm font-semibold text-ink flex items-center gap-1.5">
                          <GitBranch className="w-3.5 h-3.5 text-accent" />
                          {sp.closureCode}
                        </p>
                        <p className="text-xs text-ink-muted">{sp.locationName}</p>
                      </div>
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          badLoss ? 'text-alert' : warnLoss ? 'text-caution' : 'text-nominal'
                        }`}
                      >
                        {sp.lossDbm} dBm
                      </span>
                    </div>
                    <div className="text-xs text-ink-muted flex flex-wrap gap-x-4 gap-y-1">
                      <span>Splitter: <strong className="font-mono text-ink">{sp.splitterRatio}</strong></span>
                      {sp.ponPort && <span>PON: <strong className="font-mono text-ink">{sp.ponPort}</strong></span>}
                      <span>Cores: <strong className="text-ink">{sp.coreColors || '—'}</strong></span>
                    </div>
                    {sp.notes && <p className="text-xs text-ink-subtle">{sp.notes}</p>}
                    <div className="flex items-center justify-between pt-2 border-t border-line text-[11px] text-ink-subtle">
                      <span className="font-mono tabular-nums">
                        {typeof sp.lat === 'number' && typeof sp.lng === 'number'
                          ? `${sp.lat.toFixed(5)}, ${sp.lng.toFixed(5)}`
                          : 'No GPS pin'}
                      </span>
                      <div className="flex items-center gap-2">
                        {typeof sp.lat === 'number' && typeof sp.lng === 'number' && (
                          <a
                            href={buildMapsExternalUrl(sp.lat, sp.lng, sp.closureCode)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-accent hover:underline"
                          >
                            Map
                          </a>
                        )}
                        {isAdmin && (
                          <button
                            onClick={() => void onDeleteSplice(sp.id)}
                            className="text-alert hover:opacity-80"
                            title="Delete splice log"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 4. Outage Impact Lookup */}
      {subTab === 'outage' && (
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <WifiOff className="w-4 h-4 text-alert" />
              Outage Impact Lookup
            </h3>
            <p className="text-xs text-ink-muted">
              Pick a down POP, OLT/PON port, or feeder keyword to list every impacted subscriber PPPoE ID and phone.
            </p>
          </div>
          <div className="bg-surface border border-line rounded-lg p-4 grid grid-cols-1 md:grid-cols-3 gap-3">
            <select
              value={outageMode}
              onChange={(e) => {
                setOutageMode(e.target.value as 'location' | 'pon' | 'query');
                setOutageTarget('');
              }}
              className="px-3 py-2 min-h-[42px] border border-line rounded-lg text-xs bg-surface text-ink"
            >
              <option value="pon">Filter by OLT / PON Port</option>
              <option value="location">Filter by POP / Location</option>
              <option value="query">Search Feeder / Drum / Notes</option>
            </select>
            {outageMode === 'pon' ? (
              <select
                value={outageTarget}
                onChange={(e) => setOutageTarget(e.target.value)}
                className="md:col-span-2 px-3 py-2 min-h-[42px] border border-line rounded-lg text-xs bg-surface text-ink font-mono"
              >
                <option value="">Choose a PON port…</option>
                {ponGroups.map((g) => (
                  <option key={g.port} value={g.port}>
                    {g.port} ({g.count} devices)
                  </option>
                ))}
              </select>
            ) : outageMode === 'location' ? (
              <select
                value={outageTarget}
                onChange={(e) => setOutageTarget(e.target.value)}
                className="md:col-span-2 px-3 py-2 min-h-[42px] border border-line rounded-lg text-xs bg-surface text-ink"
              >
                <option value="">Choose a POP / location…</option>
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            ) : (
              <div className="md:col-span-2 relative">
                <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={outageTarget}
                  onChange={(e) => setOutageTarget(e.target.value)}
                  placeholder="Type feeder drum tag, street, or PPPoE prefix…"
                  className="w-full pl-9 pr-3 py-2 min-h-[42px] border border-line rounded-lg text-xs bg-surface text-ink"
                />
              </div>
            )}
          </div>

          {outageTarget && (
            <div className="bg-surface border border-line rounded-lg overflow-hidden">
              <div className="px-4 py-3 border-b border-line flex items-center justify-between bg-surface-subtle">
                <span className="text-xs font-semibold text-ink">
                  Impacted Assets / Subscribers: <span className="font-mono text-alert">{impactedAssets.length}</span>
                </span>
              </div>
              {impactedAssets.length === 0 ? (
                <p className="p-4 text-xs text-ink-muted">No active subscribers or devices match this selection.</p>
              ) : (
                <div className="divide-y divide-line">
                  {impactedAssets.map((a) => {
                    const msg = `Service Notice: Our fiber team detected maintenance/outage affecting link ${a.ponPort || a.locationName}${a.subscriberId ? ` (PPPoE: ${a.subscriberId})` : ''}. We are restoring service shortly.`;
                    return (
                      <div key={a.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-semibold text-ink">
                            {a.subscriberName || a.assignedTo || a.name}{' '}
                            {a.subscriberId && <span className="font-mono text-accent">({a.subscriberId})</span>}
                          </p>
                          <p className="font-mono text-[11px] text-ink-muted">
                            {a.assetTag} · {a.locationName}{a.ponPort ? ` · ${a.ponPort}` : ''}
                            {a.subscriberPhone ? ` · ${a.subscriberPhone}` : ''}
                          </p>
                        </div>
                        {a.subscriberPhone && (
                          <div className="flex items-center gap-2">
                            <a
                              href={buildWhatsAppUrl(a.subscriberPhone, msg)}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-nominal/40 bg-nominal/10 text-nominal font-medium hover:opacity-90"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              WhatsApp
                            </a>
                            <a
                              href={buildSmsUrl(a.subscriberPhone, msg)}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-surface-subtle text-ink hover:bg-canvas font-medium"
                            >
                              <Send className="w-3.5 h-3.5" />
                              SMS
                            </a>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* 5. Preventive Maintenance Scheduler */}
      {subTab === 'maint' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">Preventive Maintenance Scheduler</h3>
              <p className="text-xs text-ink-muted">Recurring POP, UPS, generator fuel, tower tightening, and AC filter checks.</p>
            </div>
            <button
              onClick={() => setMaintModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Reminder
            </button>
          </div>
          {maintenanceTasks.length === 0 ? (
            <EmptyState
              icon={<CalendarClock className="w-5 h-5" />}
              title="No maintenance tasks scheduled"
              description="Create recurring reminders for POP generators, battery banks, towers, and cooling units."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {maintenanceTasks.map((mt) => {
                const overdue = mt.nextDueDate && mt.nextDueDate < todayIso;
                return (
                  <div key={mt.id} className="bg-surface border border-line rounded-lg p-4 space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-ink">{mt.title}</p>
                        <p className="text-xs text-ink-muted">
                          {mt.siteName} · {MAINTENANCE_TASK_LABELS[mt.taskType]}
                        </p>
                      </div>
                      <span
                        className={`font-mono text-[11px] font-semibold whitespace-nowrap ${
                          overdue ? 'text-alert' : 'text-nominal'
                        }`}
                      >
                        {overdue ? 'OVERDUE' : 'ON TRACK'}
                      </span>
                    </div>
                    <p className="font-mono text-xs text-ink-muted tabular-nums flex items-center gap-1.5">
                      <CalendarClock className="w-3.5 h-3.5 text-ink-subtle" />
                      Due: {formatDualDate(mt.nextDueDate)}
                    </p>
                    <p className="text-[11px] text-ink-subtle">
                      Every {mt.intervalDays}d · Assignee: {mt.assignee || 'Unassigned'}
                      {mt.lastDoneDate ? ` · Last done: ${mt.lastDoneDate}` : ''}
                    </p>
                    <div className="flex items-center justify-end gap-2 pt-2 border-t border-line">
                      {isAdmin && (
                        <button
                          onClick={() => void onDeleteMaintenance(mt.id)}
                          className="p-1.5 text-alert hover:bg-surface-subtle rounded"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        onClick={() => void onCompleteMaintenance(mt.id, mt.intervalDays)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-nominal/10 text-nominal border border-nominal/30 text-xs font-semibold hover:opacity-90"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Mark Done (+{mt.intervalDays}d)
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* 6. Technician Daily Cash & Material Settlement */}
      {subTab === 'settle' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-base font-bold text-ink">Technician Daily Settlements</h3>
              <p className="text-xs text-ink-muted">Reconcile ONTs issued, returned leftovers, drop-wire meters used, and cash collected.</p>
            </div>
            <button
              onClick={() => setSettleModal(true)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg"
            >
              <Plus className="w-3.5 h-3.5" />
              Close Tech Shift
            </button>
          </div>
          {techSettlements.length === 0 ? (
            <EmptyState
              icon={<ClipboardCheck className="w-5 h-5" />}
              title="No shift settlements logged"
              description="Log end-of-day field technician material usage and collected cash here."
            />
          ) : (
            <div className="bg-surface border border-line rounded-lg overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line text-ink-subtle bg-surface-subtle">
                    <th className="py-2.5 px-3 font-medium">Technician</th>
                    <th className="py-2.5 px-3 font-medium">Shift Date (AD/BS)</th>
                    <th className="py-2.5 px-3 font-medium text-right">ONT Out / Ret</th>
                    <th className="py-2.5 px-3 font-medium text-right">Drop Wire</th>
                    <th className="py-2.5 px-3 font-medium text-right">Cash</th>
                    <th className="py-2.5 px-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {techSettlements.map((s) => (
                    <tr key={s.id}>
                      <td className="py-2.5 px-3 font-medium text-ink">{s.techName}</td>
                      <td className="py-2.5 px-3 font-mono text-[11px] text-ink-muted whitespace-nowrap">
                        {formatDualDate(s.shiftDate)}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums text-ink">
                        {s.ontsIssued} / {s.ontsReturned}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums text-ink">
                        {s.fiberMetersUsed} m
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right tabular-nums font-semibold text-ink">
                        {formatCurrency(s.cashCollected, s.currency)}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className={`font-semibold text-[11px] ${s.status === 'settled' ? 'text-nominal' : 'text-caution'}`}>
                          {s.status === 'settled' ? 'Settled' : 'Open'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right whitespace-nowrap">
                        {s.status === 'open' && isAdmin && (
                          <button
                            onClick={() => void onSettleShift(s.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-nominal border border-nominal/30 bg-nominal/10 rounded mr-2"
                          >
                            <ClipboardCheck className="w-3 h-3" />
                            Approve
                          </button>
                        )}
                        {isAdmin && (
                          <button onClick={() => void onDeleteSettlement(s.id)} className="text-alert">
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

      {/* 7. Loaner & Demo Gear Reminders */}
      {subTab === 'loaners' && (
        <div className="space-y-4">
          <div>
            <h3 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <Clock className="w-4 h-4 text-caution" />
              Loaner &amp; Demo Gear Reminders
            </h3>
            <p className="text-xs text-ink-muted">Track temporary test routers, OTDRs, and splicing machines due back.</p>
          </div>
          {loaners.length === 0 ? (
            <EmptyState
              icon={<Clock className="w-5 h-5" />}
              title="No active loaner gear"
              description="Set an Expected Return Date when issuing demo routers or field tools to track reminders here."
            />
          ) : (
            <div className="divide-y divide-line bg-surface border border-line rounded-lg">
              {loaners.map(({asset, due}) => {
                const msg = `Reminder from TagLedger: Loaner unit ${asset.name} (${asset.assetTag}) issued to ${asset.assignedTo || 'your team'} is ${due.isOverdue ? 'OVERDUE' : 'due back'} on ${asset.expectedReturnDate}. Please coordinate return.`;
                return (
                  <div key={asset.id} className="p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <p className="font-semibold text-ink">
                        {asset.name} <span className="font-mono text-ink-muted">({asset.assetTag})</span>
                      </p>
                      <p className="text-ink-muted mt-0.5">
                        Custodian: <strong className="text-ink">{asset.assignedTo || '—'}</strong> · Due:{' '}
                        <span className="font-mono">{formatDualDate(asset.expectedReturnDate)}</span>
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`font-mono font-semibold text-[11px] flex items-center gap-1 ${
                          due.isOverdue ? 'text-alert' : 'text-caution'
                        }`}
                      >
                        {due.isOverdue && <AlertTriangle className="w-3.5 h-3.5" />}
                        {due.label}
                      </span>
                      <a
                        href={buildWhatsAppUrl(asset.subscriberPhone, msg)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-nominal/40 bg-nominal/10 text-nominal font-medium"
                      >
                        <MessageCircle className="w-3.5 h-3.5" />
                        Remind
                      </a>
                      <a
                        href={buildSmsUrl(asset.subscriberPhone, msg)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-line bg-surface-subtle text-ink font-medium"
                      >
                        <Send className="w-3.5 h-3.5" />
                        SMS
                      </a>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Modal: Log Fiber Splice */}
      {spliceModal && (
        <ModalShell title="Log Fiber Splice / DB Box" onClose={() => setSpliceModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!closureCode.trim() || !spLocation.trim()) return;
              setSaving(true);
              try {
                await onCreateSplice({
                  closureCode,
                  locationName: spLocation,
                  splitterRatio: spRatio,
                  coreColors: spColors,
                  ponPort: spPon,
                  lossDbm: Number(spLoss) || 0,
                  lat: spLat ? Number(spLat) : undefined,
                  lng: spLng ? Number(spLng) : undefined,
                  notes: spNotes,
                });
                setSpliceModal(false);
                setClosureCode('');
                setSpLocation('');
                setSpNotes('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Closure / DB Code *</span>
                <input
                  required
                  value={closureCode}
                  onChange={(e) => setClosureCode(e.target.value)}
                  placeholder="DB-KTM-04"
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Splitter Ratio</span>
                <select
                  value={spRatio}
                  onChange={(e) => setSpRatio(e.target.value as SplitterRatio)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="none">Direct Splice (None)</option>
                  <option value="1:4">1:4</option>
                  <option value="1:8">1:8</option>
                  <option value="1:16">1:16</option>
                  <option value="1:32">1:32</option>
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Pole / Street / Box Location *</span>
              <input
                required
                value={spLocation}
                onChange={(e) => setSpLocation(e.target.value)}
                placeholder="Ward 5 Junction Pole #18"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Optical Power Loss (dBm)</span>
                <input
                  type="number"
                  step="0.1"
                  value={spLoss}
                  onChange={(e) => setSpLoss(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">PON Port</span>
                <input
                  value={spPon}
                  onChange={(e) => setSpPon(e.target.value)}
                  placeholder="OLT-1/0/1/4"
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Core Colors Used</span>
              <input
                value={spColors}
                onChange={(e) => setSpColors(e.target.value)}
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="grid grid-cols-3 gap-2 items-end">
              <label className="block">
                <span className="text-ink-muted block mb-1">Lat</span>
                <input
                  value={spLat}
                  onChange={(e) => setSpLat(e.target.value)}
                  placeholder="27.7172"
                  className="w-full px-2.5 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Lng</span>
                <input
                  value={spLng}
                  onChange={(e) => setSpLng(e.target.value)}
                  placeholder="85.3240"
                  className="w-full px-2.5 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <button
                type="button"
                onClick={() =>
                  captureGps((lat, lng) => {
                    setSpLat(lat);
                    setSpLng(lng);
                  })
                }
                className="px-2.5 py-2 border border-line rounded-lg bg-surface-subtle hover:bg-canvas text-ink font-medium inline-flex items-center justify-center gap-1"
              >
                <LocateFixed className="w-3.5 h-3.5 text-accent" />
                GPS
              </button>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <textarea
                rows={2}
                value={spNotes}
                onChange={(e) => setSpNotes(e.target.value)}
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <button
              disabled={saving}
              type="submit"
              className="w-full py-2.5 min-h-[42px] bg-accent hover:bg-accent-hover text-white font-semibold rounded-lg"
            >
              {saving ? 'Saving…' : 'Save Splice Log'}
            </button>
          </form>
        </ModalShell>
      )}

      {/* Modal: Preventive Maintenance */}
      {maintModal && (
        <ModalShell title="New Maintenance Task" onClose={() => setMaintModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onCreateMaintenance({
                  title: mtTitle,
                  siteName: mtSite,
                  taskType: mtType,
                  intervalDays: Number(mtInterval) || 30,
                  nextDueDate: mtDue,
                  assignee: mtAssignee,
                  notes: mtNotes,
                });
                setMaintModal(false);
                setMtTitle('');
                setMtSite('');
                setMtNotes('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <label className="block">
              <span className="text-ink-muted block mb-1">Task Title *</span>
              <input
                required
                value={mtTitle}
                onChange={(e) => setMtTitle(e.target.value)}
                placeholder="POP-A Battery Bank Load Test"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">POP / Site *</span>
                <input
                  required
                  value={mtSite}
                  onChange={(e) => setMtSite(e.target.value)}
                  placeholder="North Tower POP"
                  className="w-full px-3 py-2 border border-line rounded-lg"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Type</span>
                <select
                  value={mtType}
                  onChange={(e) => setMtType(e.target.value as MaintenanceTaskType)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  {Object.entries(MAINTENANCE_TASK_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Repeat Every (Days)</span>
                <input
                  type="number"
                  min={1}
                  value={mtInterval}
                  onChange={(e) => setMtInterval(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Next Due Date</span>
                <input
                  type="date"
                  value={mtDue}
                  onChange={(e) => setMtDue(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Assignee</span>
              <input
                value={mtAssignee}
                onChange={(e) => setMtAssignee(e.target.value)}
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <button
              disabled={saving}
              type="submit"
              className="w-full py-2.5 min-h-[42px] bg-accent hover:bg-accent-hover text-white font-semibold rounded-lg"
            >
              {saving ? 'Saving…' : 'Schedule Task'}
            </button>
          </form>
        </ModalShell>
      )}

      {/* Modal: Tech Shift Settlement */}
      {settleModal && (
        <ModalShell title="Close Technician Daily Shift" onClose={() => setSettleModal(false)}>
          <form
            className="space-y-3 text-xs"
            onSubmit={async (e) => {
              e.preventDefault();
              setSaving(true);
              try {
                await onCreateSettlement({
                  techName: stTech,
                  shiftDate: stDate,
                  ontsIssued: Number(stIssued) || 0,
                  ontsReturned: Number(stReturned) || 0,
                  fiberMetersUsed: Number(stMeters) || 0,
                  cashCollected: Number(stCash) || 0,
                  currency: stCurrency,
                  notes: stNotes,
                });
                setSettleModal(false);
                setStNotes('');
              } finally {
                setSaving(false);
              }
            }}
          >
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Technician *</span>
                <input
                  required
                  value={stTech}
                  onChange={(e) => setStTech(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Shift Date</span>
                <input
                  type="date"
                  value={stDate}
                  onChange={(e) => setStDate(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-ink-muted block mb-1">ONTs Issued</span>
                <input
                  type="number"
                  min={0}
                  value={stIssued}
                  onChange={(e) => setStIssued(e.target.value)}
                  className="w-full px-2.5 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">ONTs Returned</span>
                <input
                  type="number"
                  min={0}
                  value={stReturned}
                  onChange={(e) => setStReturned(e.target.value)}
                  className="w-full px-2.5 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Fiber Used (m)</span>
                <input
                  type="number"
                  min={0}
                  value={stMeters}
                  onChange={(e) => setStMeters(e.target.value)}
                  className="w-full px-2.5 py-2 border border-line rounded-lg font-mono"
                />
              </label>
            </div>
            <div className="grid grid-cols-3 gap-2">
              <label className="col-span-2 block">
                <span className="text-ink-muted block mb-1">Cash Collected</span>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={stCash}
                  onChange={(e) => setStCash(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Currency</span>
                <select
                  value={stCurrency}
                  onChange={(e) => setStCurrency(e.target.value as CurrencyCode)}
                  className="w-full px-2.5 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="NPR">NPR</option>
                  <option value="INR">INR</option>
                  <option value="USD">USD</option>
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <textarea
                rows={2}
                value={stNotes}
                onChange={(e) => setStNotes(e.target.value)}
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <button
              disabled={saving}
              type="submit"
              className="w-full py-2.5 min-h-[42px] bg-accent hover:bg-accent-hover text-white font-semibold rounded-lg"
            >
              {saving ? 'Saving…' : 'Submit Settlement'}
            </button>
          </form>
        </ModalShell>
      )}
    </div>
  );
};
