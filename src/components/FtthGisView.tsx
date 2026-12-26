import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AdvancedMarker,
  APIProvider,
  Circle,
  InfoWindow,
  Map as GoogleMap,
  Polyline,
  useMap,
} from '@vis.gl/react-google-maps';
import {
  Activity,
  AlertTriangle,
  Cable,
  Check,
  Crosshair,
  Download,
  ExternalLink,
  GitBranch,
  Layers,
  Link2,
  LocateFixed,
  Maximize2,
  MessageCircle,
  Minimize2,
  MousePointer2,
  Network,
  Plus,
  RadioTower,
  Router,
  Search,
  Send,
  Trash2,
  Undo2,
  Upload,
  WifiOff,
  X,
} from 'lucide-react';
import {buildMapsExternalUrl, buildSmsUrl, buildWhatsAppUrl} from '../lib/comms';
import {
  createGisCable,
  createGisNode,
  deleteGisCable,
  deleteGisNode,
  updateGisCable,
  updateGisNode,
} from '../lib/gisService';
import {
  buildGeoJson,
  buildKml,
  formatDistance,
  getAncestorIds,
  getDescendantNodes,
  parseCoreAssignments,
  pointAtDistanceAlongPath,
  polylineLengthMeters,
  serializeCoreAssignments,
  TIA_598_COLORS,
  triggerFileDownload,
} from '../lib/gisUtils';
import {
  ActorInfo,
  AssetRecord,
  GIS_CABLE_META,
  GIS_NODE_META,
  GIS_NODE_STATUS_META,
  GisCableInstallType,
  GisCableRecord,
  GisCableStatus,
  GisCableTier,
  GisLatLng,
  GisNodeRecord,
  GisNodeStatus,
  GisNodeType,
  GisSpliceRecord,
  GisSplitterRatio,
  LocationRecord,
  SpliceLogRecord,
  ToastMessage,
} from '../types';
import {JcSpliceModal, SpliceStudioTab} from './JcSpliceModal';
import {GisLeafletMap} from './GisLeafletMap';
import {ModalShell} from './UI';

interface FtthGisViewProps {
  nodes: GisNodeRecord[];
  cables: GisCableRecord[];
  splices?: GisSpliceRecord[];
  locations: LocationRecord[];
  spliceLogs: SpliceLogRecord[];
  assets: AssetRecord[];
  actor: ActorInfo;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

type DrawMode = 'select' | 'add_node' | 'draw_cable';
type MapTypeOption = 'roadmap' | 'satellite' | 'hybrid';

const DEFAULT_CENTER: GisLatLng = {lat: 27.7172, lng: 85.324};
const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) || '';

// Helper inside <GoogleMap> to expose imperative pan/fitBounds commands via ref
const MapBridge: React.FC<{
  fitSignal: number;
  fitPoints: GisLatLng[];
  panTarget: GisLatLng | null;
  onPanDone: () => void;
}> = ({fitSignal, fitPoints, panTarget, onPanDone}) => {
  const map = useMap();
  const lastFitRef = useRef(0);

  useEffect(() => {
    if (!map || fitSignal === 0 || fitSignal === lastFitRef.current || fitPoints.length === 0) return;
    lastFitRef.current = fitSignal;
    if (fitPoints.length === 1) {
      map.panTo(fitPoints[0]);
      map.setZoom(16);
      return;
    }
    let north = -90;
    let south = 90;
    let east = -180;
    let west = 180;
    for (const p of fitPoints) {
      if (p.lat > north) north = p.lat;
      if (p.lat < south) south = p.lat;
      if (p.lng > east) east = p.lng;
      if (p.lng < west) west = p.lng;
    }
    map.fitBounds({north, south, east, west}, 56);
  }, [map, fitSignal, fitPoints]);

  useEffect(() => {
    if (!map || !panTarget) return;
    map.panTo(panTarget);
    if ((map.getZoom() || 12) < 16) map.setZoom(17);
    onPanDone();
  }, [map, panTarget, onPanDone]);

  return null;
};

const NODE_TYPE_ORDER: GisNodeType[] = ['pop', 'olt', 'fdc', 'fat', 'joint', 'pole', 'onu', 'switch'];

// Structured per-type GIS node fields are stored as JSON strings.
function parseJsonArray<T>(raw?: string): T[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

interface RackItemRow {
  name: string;
  qty: string;
}

interface SwitchPortRow {
  port: string;
  vlan: string;
  mode: string;
  connectedTo: string;
}

interface PortAssignRow {
  port: string;
  onuCode: string;
}
const CABLE_TIER_ORDER: GisCableTier[] = ['backbone', 'feeder', 'distribution', 'drop'];

export const FtthGisView: React.FC<FtthGisViewProps> = ({
  nodes,
  cables,
  splices = [],
  locations,
  spliceLogs,
  assets,
  actor,
  onToast,
}) => {
  const [drawMode, setDrawMode] = useState<DrawMode>('select');
  const [addNodeType, setAddNodeType] = useState<GisNodeType>('fat');
  const [mapType, setMapType] = useState<MapTypeOption>('hybrid');
  const [fullscreen, setFullscreen] = useState(false);
  const [showLayers, setShowLayers] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'faults' | 'weak'>('all');

  // Layer visibility toggles
  const [visibleNodeTypes, setVisibleNodeTypes] = useState<Record<GisNodeType, boolean>>({
    pop: true,
    olt: true,
    fdc: true,
    fat: true,
    joint: true,
    pole: true,
    onu: true,
    switch: true,
  });
  const [visibleCableTiers, setVisibleCableTiers] = useState<Record<GisCableTier, boolean>>({
    backbone: true,
    feeder: true,
    distribution: true,
    drop: true,
  });
  const [showCoverageCircles, setShowCoverageCircles] = useState(true);
  const [showSyncedPins, setShowSyncedPins] = useState(true);

  // Camera controls
  const [fitSignal, setFitSignal] = useState(0);
  const [panTarget, setPanTarget] = useState<GisLatLng | null>(null);

  // Selection & tracing
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedCableId, setSelectedCableId] = useState<string | null>(null);
  const [traceActive, setTraceActive] = useState(true);
  const [syncedInfoPin, setSyncedInfoPin] = useState<{title: string; subtitle: string; lat: number; lng: number} | null>(null);

  // Drawing cable state
  const [draftPath, setDraftPath] = useState<GisLatLng[]>([]);
  const [draftFromNodeId, setDraftFromNodeId] = useState<string>('');
  const [draftToNodeId, setDraftToNodeId] = useState<string>('');

  // Node creation modal
  const [nodeModalCoords, setNodeModalCoords] = useState<GisLatLng | null>(null);
  const [nCode, setNCode] = useState('');
  const [nLabel, setNLabel] = useState('');
  const [nType, setNType] = useState<GisNodeType>('fat');
  const [nStatus, setNStatus] = useState<GisNodeStatus>('active');
  const [nParent, setNParent] = useState('');
  const [nPonPort, setNPonPort] = useState('');
  const [nSplitter, setNSplitter] = useState<GisSplitterRatio>('1:8');
  const [nPortsTotal, setNPortsTotal] = useState('8');
  const [nPortsUsed, setNPortsUsed] = useState('0');
  const [nDbm, setNDbm] = useState('');
  const [nSubId, setNSubId] = useState('');
  const [nSubPhone, setNSubPhone] = useState('');
  const [nAssetTag, setNAssetTag] = useState('');
  const [nRadius, setNRadius] = useState('150');
  const [nNotes, setNNotes] = useState('');

  // Cable creation modal
  const [cableModalOpen, setCableModalOpen] = useState(false);
  const [cCode, setCCode] = useState('');
  const [cLabel, setCLabel] = useState('');
  const [cTier, setCTier] = useState<GisCableTier>('feeder');
  const [cInstall, setCInstall] = useState<GisCableInstallType>('aerial');
  const [cCores, setCCores] = useState('12');
  const [cStatus, setCStatus] = useState<GisCableStatus>('active');
  const [cDrumTag, setCDrumTag] = useState('');
  const [cNotes, setCNotes] = useState('');

  // Inspector inline edit state
  const [editStatus, setEditStatus] = useState<GisNodeStatus>('active');
  const [editDbm, setEditDbm] = useState('');
  const [editPortsUsed, setEditPortsUsed] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [editSerial, setEditSerial] = useState('');
  const [editMac, setEditMac] = useState('');
  const [rackNameEdit, setRackNameEdit] = useState('');
  const [rackItemsEdit, setRackItemsEdit] = useState<RackItemRow[]>([]);
  const [switchRows, setSwitchRows] = useState<SwitchPortRow[]>([]);
  const [portMapEdit, setPortMapEdit] = useState<PortAssignRow[]>([]);
  const [otdrInput, setOtdrInput] = useState('');
  const [coreEditNum, setCoreEditNum] = useState('1');
  const [coreEditLabel, setCoreEditLabel] = useState('');

  const [busy, setBusy] = useState(false);
  const [spliceStudio, setSpliceStudio] = useState<{
    tab: SpliceStudioTab;
    joint?: GisNodeRecord | null;
    cable?: GisCableRecord | null;
  } | null>(null);

  const spliceCountByNode = useMemo(() => {
    const rec: Record<string, number> = {};
    for (const sp of splices) {
      rec[sp.jointNodeId] = (rec[sp.jointNodeId] || 0) + 1;
    }
    return rec;
  }, [splices]);

  const nodesById = useMemo(() => {
    const rec: Record<string, GisNodeRecord> = {};
    for (const n of nodes) rec[n.id] = n;
    return rec;
  }, [nodes]);

  const selectedNode = selectedNodeId ? nodesById[selectedNodeId] || null : null;
  const selectedCable = useMemo(
    () => (selectedCableId ? cables.find((c) => c.id === selectedCableId) || null : null),
    [selectedCableId, cables]
  );

  // Per-type inspector data
  const jointSplices = useMemo(
    () => (selectedNode ? splices.filter((s) => s.jointNodeId === selectedNode.id) : []),
    [splices, selectedNode]
  );
  const poleCables = useMemo(
    () =>
      selectedNode
        ? cables.filter((c) => c.fromNodeId === selectedNode.id || c.toNodeId === selectedNode.id)
        : [],
    [cables, selectedNode]
  );
  const connectedOnus = useMemo(
    () =>
      selectedNode
        ? nodes.filter((n) => n.parentNodeId === selectedNode.id && n.nodeType === 'onu')
        : [],
    [nodes, selectedNode]
  );
  const linkedAsset = useMemo(() => {
    if (!selectedNode) return undefined;
    return assets.find(
      (a) =>
        (selectedNode.assetTag && a.assetTag === selectedNode.assetTag) ||
        (selectedNode.serialNo && a.serialNumber === selectedNode.serialNo)
    );
  }, [assets, selectedNode]);

  // Sync inspector fields when selection changes
  useEffect(() => {
    if (!selectedNode) return;
    setEditStatus(selectedNode.status);
    setEditDbm(typeof selectedNode.opticalDbm === 'number' ? String(selectedNode.opticalDbm) : '');
    setEditPortsUsed(typeof selectedNode.portsUsed === 'number' ? String(selectedNode.portsUsed) : '0');
    setEditNotes(selectedNode.notes || '');
    setEditSerial(selectedNode.serialNo || '');
    setEditMac(selectedNode.macAddress || '');
    setRackNameEdit(selectedNode.rackName || '');
    setRackItemsEdit(parseJsonArray<RackItemRow>(selectedNode.rackItems));
    setSwitchRows(parseJsonArray<SwitchPortRow>(selectedNode.switchPorts));
    setPortMapEdit(parseJsonArray<PortAssignRow>(selectedNode.portAssignments));
  }, [selectedNode]);

  useEffect(() => {
    if (!selectedCable) return;
    setOtdrInput(typeof selectedCable.faultDistanceM === 'number' ? String(selectedCable.faultDistanceM) : '');
  }, [selectedCable]);

  // Existing synced locations & splices that are NOT yet imported
  const syncedExtras = useMemo(() => {
    const existingKeys = new Set(nodes.map((n) => `${n.lat.toFixed(4)},${n.lng.toFixed(4)}`));
    const items: {id: string; title: string; subtitle: string; lat: number; lng: number; kind: 'loc' | 'splice'}[] = [];
    for (const l of locations) {
      if (typeof l.lat === 'number' && typeof l.lng === 'number') {
        if (!existingKeys.has(`${l.lat.toFixed(4)},${l.lng.toFixed(4)}`)) {
          items.push({
            id: `loc-${l.id}`,
            title: l.name,
            subtitle: `${l.code} · ${l.type.toUpperCase()}`,
            lat: l.lat,
            lng: l.lng,
            kind: 'loc',
          });
        }
      }
    }
    for (const s of spliceLogs) {
      if (typeof s.lat === 'number' && typeof s.lng === 'number') {
        if (!existingKeys.has(`${s.lat.toFixed(4)},${s.lng.toFixed(4)}`)) {
          items.push({
            id: `sp-${s.id}`,
            title: s.closureCode,
            subtitle: `Splice ${s.splitterRatio} · ${s.lossDbm} dBm`,
            lat: s.lat,
            lng: s.lng,
            kind: 'splice',
          });
        }
      }
    }
    return items;
  }, [locations, spliceLogs, nodes]);

  // Filtered nodes & cables
  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return nodes.filter((n) => {
      if (!visibleNodeTypes[n.nodeType]) return false;
      if (statusFilter === 'faults' && n.status !== 'los' && n.status !== 'degraded') return false;
      if (statusFilter === 'weak' && (typeof n.opticalDbm !== 'number' || n.opticalDbm > -25)) return false;
      if (!q) return true;
      return (
        n.code.toLowerCase().includes(q) ||
        n.label.toLowerCase().includes(q) ||
        (n.subscriberId || '').toLowerCase().includes(q) ||
        (n.ponPort || '').toLowerCase().includes(q) ||
        (n.assetTag || '').toLowerCase().includes(q)
      );
    });
  }, [nodes, visibleNodeTypes, statusFilter, searchQuery]);

  const filteredCables = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return cables.filter((c) => {
      if (!visibleCableTiers[c.tier]) return false;
      if (statusFilter === 'faults' && c.status !== 'cut' && c.status !== 'degraded') return false;
      if (!q) return true;
      return (
        c.code.toLowerCase().includes(q) ||
        c.label.toLowerCase().includes(q) ||
        (c.drumTag || '').toLowerCase().includes(q)
      );
    });
  }, [cables, visibleCableTiers, statusFilter, searchQuery]);

  // Upstream & downstream topology trace highlight set
  const tracedIds = useMemo(() => {
    const set = new Set<string>();
    if (!traceActive) return set;
    if (selectedNode) {
      set.add(selectedNode.id);
      for (const a of getAncestorIds(selectedNode.id, nodesById)) set.add(a);
      for (const d of getDescendantNodes(selectedNode.id, nodes)) set.add(d.id);
    } else if (selectedCable) {
      if (selectedCable.fromNodeId) set.add(selectedCable.fromNodeId);
      if (selectedCable.toNodeId) {
        set.add(selectedCable.toNodeId);
        for (const d of getDescendantNodes(selectedCable.toNodeId, nodes)) set.add(d.id);
      }
    }
    return set;
  }, [traceActive, selectedNode, selectedCable, nodesById, nodes]);

  const downstreamSubscribers = useMemo(() => {
    if (!selectedNode) return [];
    return getDescendantNodes(selectedNode.id, nodes).filter(
      (n) => n.nodeType === 'onu' || Boolean(n.subscriberId)
    );
  }, [selectedNode, nodes]);

  // Summary KPIs
  const kpis = useMemo(() => {
    const totalLengthM = cables.reduce((s, c) => s + (c.lengthMeters || 0), 0);
    const faultsCount =
      nodes.filter((n) => n.status === 'los').length + cables.filter((c) => c.status === 'cut').length;
    const weakOnus = nodes.filter((n) => n.nodeType === 'onu' && typeof n.opticalDbm === 'number' && n.opticalDbm <= -25).length;
    let totalFatPorts = 0;
    let usedFatPorts = 0;
    for (const n of nodes) {
      if (n.nodeType === 'fat' || n.nodeType === 'fdc') {
        totalFatPorts += n.portsTotal || 0;
        usedFatPorts += n.portsUsed || 0;
      }
    }
    const freePorts = Math.max(0, totalFatPorts - usedFatPorts);
    return {totalLengthM, faultsCount, weakOnus, freePorts, totalFatPorts};
  }, [nodes, cables]);

  const allPoints = useMemo<GisLatLng[]>(() => {
    const pts: GisLatLng[] = nodes.map((n) => ({lat: n.lat, lng: n.lng}));
    for (const c of cables) {
      for (const p of c.path) pts.push(p);
    }
    for (const e of syncedExtras) pts.push({lat: e.lat, lng: e.lng});
    return pts;
  }, [nodes, cables, syncedExtras]);

  const mapCenter = useMemo<GisLatLng>(() => {
    if (allPoints.length === 0) return DEFAULT_CENTER;
    const lat = allPoints.reduce((s, p) => s + p.lat, 0) / allPoints.length;
    const lng = allPoints.reduce((s, p) => s + p.lng, 0) / allPoints.length;
    return {lat, lng};
  }, [allPoints]);

  const fiberDrums = useMemo(
    () => assets.filter((a) => a.category === 'fiber' && a.status !== 'retired'),
    [assets]
  );

  const openCreateNodeModal = (coords: GisLatLng, presetType: GisNodeType = addNodeType) => {
    const prefix = GIS_NODE_META[presetType].short;
    const seq = nodes.filter((n) => n.nodeType === presetType).length + 1;
    setNCode(`${prefix}-${String(seq).padStart(2, '0')}`);
    setNLabel('');
    setNType(presetType);
    setNStatus('active');
    setNParent(selectedNode ? selectedNode.id : '');
    setNPonPort('');
    setNSplitter(presetType === 'fat' ? '1:8' : presetType === 'fdc' ? '1:16' : 'none');
    setNPortsTotal(presetType === 'fat' ? '8' : presetType === 'fdc' ? '16' : presetType === 'olt' ? '8' : '0');
    setNPortsUsed('0');
    setNDbm('');
    setNSubId('');
    setNSubPhone('');
    setNAssetTag('');
    setNRadius(presetType === 'fat' ? '150' : presetType === 'fdc' ? '350' : '0');
    setNNotes('');
    setNodeModalCoords(coords);
  };

  const handleMapClick = (latLng: GisLatLng) => {
    setSyncedInfoPin(null);
    if (drawMode === 'add_node') {
      openCreateNodeModal(latLng, addNodeType);
    } else if (drawMode === 'draw_cable') {
      setDraftPath((prev) => [...prev, latLng]);
    } else {
      setSelectedNodeId(null);
      setSelectedCableId(null);
    }
  };

  const handleNodeClick = (node: GisNodeRecord) => {
    if (drawMode === 'draw_cable') {
      // Snap cable vertex right onto the clicked node!
      setDraftPath((prev) => {
        if (prev.length === 0) setDraftFromNodeId(node.id);
        else setDraftToNodeId(node.id);
        return [...prev, {lat: node.lat, lng: node.lng}];
      });
      onToast({tone: 'info', title: `Snapped to ${node.code}`});
      return;
    }
    setSelectedCableId(null);
    setSyncedInfoPin(null);
    setSelectedNodeId(node.id);
  };

  const handleSaveNewNode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!nodeModalCoords || !nCode.trim()) return;
    setBusy(true);
    try {
      const id = await createGisNode(
        {
          code: nCode.trim().toUpperCase(),
          label: nLabel.trim() || nCode.trim().toUpperCase(),
          nodeType: nType,
          lat: nodeModalCoords.lat,
          lng: nodeModalCoords.lng,
          status: nStatus,
          parentNodeId: nParent || undefined,
          ponPort: nPonPort.trim() || undefined,
          splitterRatio: nType === 'fat' || nType === 'fdc' || nType === 'joint' ? nSplitter : undefined,
          portsTotal: nPortsTotal ? Number(nPortsTotal) : undefined,
          portsUsed: nPortsUsed ? Number(nPortsUsed) : undefined,
          opticalDbm: nDbm.trim() ? Number(nDbm) : undefined,
          subscriberId: nSubId.trim() || undefined,
          subscriberPhone: nSubPhone.trim() || undefined,
          assetTag: nAssetTag.trim() || undefined,
          coverageRadiusM: nRadius ? Number(nRadius) : undefined,
          notes: nNotes.trim(),
        },
        actor
      );
      setNodeModalCoords(null);
      setSelectedNodeId(id);
      setDrawMode('select');
      onToast({tone: 'success', title: `Placed ${nCode.trim().toUpperCase()} on GIS map`});
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Failed to save GIS node',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const openSaveCableModal = () => {
    if (draftPath.length < 2) {
      onToast({tone: 'warning', title: 'Add at least 2 points along the route'});
      return;
    }
    const seq = cables.length + 1;
    setCCode(`FBR-${String(seq).padStart(2, '0')}`);
    setCLabel('');
    setCTier('feeder');
    setCInstall('aerial');
    setCCores(String(GIS_CABLE_META.feeder.defaultCores));
    setCStatus('active');
    setCDrumTag('');
    setCNotes('');
    setCableModalOpen(true);
  };

  const handleSaveNewCable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cCode.trim() || draftPath.length < 2) return;
    setBusy(true);
    try {
      const lengthMeters = polylineLengthMeters(draftPath);
      const id = await createGisCable(
        {
          code: cCode.trim().toUpperCase(),
          label: cLabel.trim() || `${GIS_CABLE_META[cTier].label} ${cCores}F`,
          tier: cTier,
          installType: cInstall,
          coreCount: Number(cCores) || GIS_CABLE_META[cTier].defaultCores,
          lengthMeters,
          status: cStatus,
          path: draftPath,
          fromNodeId: draftFromNodeId || undefined,
          toNodeId: draftToNodeId || undefined,
          drumTag: cDrumTag.trim() || undefined,
          notes: cNotes.trim(),
        },
        actor
      );
      setCableModalOpen(false);
      setDraftPath([]);
      setDraftFromNodeId('');
      setDraftToNodeId('');
      setDrawMode('select');
      setSelectedCableId(id);
      onToast({tone: 'success', title: `Saved ${cCode.trim().toUpperCase()} (${formatDistance(lengthMeters)})`});
    } catch {
      onToast({tone: 'error', title: 'Failed to save fiber cable'});
    } finally {
      setBusy(false);
    }
  };

  const handleImportExistingSites = async () => {
    if (syncedExtras.length === 0) {
      onToast({tone: 'info', title: 'All pinned POPs & splices are already on the GIS map'});
      return;
    }
    setBusy(true);
    try {
      let imported = 0;
      for (const item of syncedExtras.slice(0, 15)) {
        const isLoc = item.kind === 'loc';
        await createGisNode(
          {
            code: isLoc ? `POP-${imported + nodes.length + 1}` : `JC-${imported + nodes.length + 1}`,
            label: item.title,
            nodeType: isLoc ? 'pop' : 'joint',
            lat: item.lat,
            lng: item.lng,
            status: 'active',
            notes: `Imported from ${item.subtitle}`,
          },
          actor
        );
        imported++;
      }
      onToast({tone: 'success', title: `Imported ${imported} node(s) to FTTH GIS`});
    } catch {
      onToast({tone: 'error', title: 'Could not import all sites'});
    } finally {
      setBusy(false);
    }
  };

  const handleUpdateSelectedNode = async () => {
    if (!selectedNode) return;
    setBusy(true);
    try {
      const typeFields: Record<string, unknown> = {};
      if (selectedNode.nodeType === 'onu') {
        typeFields.serialNo = editSerial.trim();
        typeFields.macAddress = editMac.trim();
      } else if (selectedNode.nodeType === 'pop') {
        typeFields.rackName = rackNameEdit.trim();
        typeFields.rackItems = JSON.stringify(
          rackItemsEdit
            .filter((r) => r.name.trim())
            .map((r) => ({name: r.name.trim(), qty: Math.max(0, Number(r.qty) || 0)}))
        );
      } else if (selectedNode.nodeType === 'switch') {
        typeFields.switchPorts = JSON.stringify(
          switchRows
            .filter((r) => r.port.trim())
            .map((r) => ({
              port: Math.max(1, Number(r.port) || 1),
              vlan: Math.max(0, Number(r.vlan) || 0),
              mode: r.mode.trim() || 'access',
              connectedTo: r.connectedTo.trim(),
            }))
        );
      } else if (selectedNode.nodeType === 'fat' || selectedNode.nodeType === 'fdc') {
        typeFields.portAssignments = JSON.stringify(
          portMapEdit
            .filter((r) => Number(r.port) > 0 && r.onuCode.trim())
            .map((r) => ({port: Math.max(1, Number(r.port) || 1), onuCode: r.onuCode.trim().toUpperCase()}))
        );
      }

      await updateGisNode(selectedNode.id, {
        status: editStatus,
        opticalDbm: editDbm.trim() ? Number(editDbm) : undefined,
        portsUsed: editPortsUsed.trim() ? Number(editPortsUsed) : 0,
        notes: editNotes.trim(),
        ...typeFields,
      });
      onToast({tone: 'success', title: `Updated ${selectedNode.code}`});
    } catch (err) {
      onToast({
        tone: 'error',
        title: 'Failed to update node',
        detail: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveOtdrFault = async () => {
    if (!selectedCable) return;
    const dist = otdrInput.trim() ? Math.max(0, Number(otdrInput)) : undefined;
    setBusy(true);
    try {
      await updateGisCable(selectedCable.id, {
        faultDistanceM: typeof dist === 'number' && !Number.isNaN(dist) ? dist : 0,
        status: typeof dist === 'number' && dist > 0 ? 'cut' : 'active',
      });
      onToast({
        tone: dist && dist > 0 ? 'warning' : 'success',
        title: dist && dist > 0 ? `OTDR fault pinned at ${formatDistance(dist)}` : 'Fault marker cleared',
      });
    } catch {
      onToast({tone: 'error', title: 'Failed to update fault distance'});
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCoreAssignment = async () => {
    if (!selectedCable) return;
    const parsed = parseCoreAssignments(selectedCable.coreAssignments);
    const num = Math.max(1, Math.min(selectedCable.coreCount, Number(coreEditNum) || 1));
    if (coreEditLabel.trim()) parsed[num] = coreEditLabel.trim();
    else delete parsed[num];
    setBusy(true);
    try {
      await updateGisCable(selectedCable.id, {coreAssignments: serializeCoreAssignments(parsed)});
      setCoreEditLabel('');
      onToast({tone: 'success', title: `Saved core #${num} mapping`});
    } catch {
      onToast({tone: 'error', title: 'Failed to save core assignment'});
    } finally {
      setBusy(false);
    }
  };

  const locateMe = () => {
    if (!navigator.geolocation) {
      onToast({tone: 'warning', title: 'GPS not available on this device'});
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setPanTarget({lat: pos.coords.latitude, lng: pos.coords.longitude});
        onToast({tone: 'info', title: 'Centered on your GPS location'});
      },
      () => onToast({tone: 'warning', title: 'GPS permission denied'}),
      {enableHighAccuracy: true, timeout: 8000}
    );
  };

  const draftLengthM = useMemo(() => polylineLengthMeters(draftPath), [draftPath]);

  const containerClass = fullscreen
    ? 'fixed inset-0 z-40 bg-canvas p-3 sm:p-4 flex flex-col gap-3 overflow-hidden'
    : 'space-y-3';

  return (
    <div className={containerClass}>
      {/* Compact KPI Header Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <div className="px-3 py-1.5 rounded-lg bg-surface border border-line font-mono tabular-nums">
            <span className="text-ink-subtle">Nodes</span>{' '}
            <strong className="text-ink">{nodes.length}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-surface border border-line font-mono tabular-nums">
            <span className="text-ink-subtle">Fiber</span>{' '}
            <strong className="text-accent">{formatDistance(kpis.totalLengthM)}</strong>
          </div>
          <div className="px-3 py-1.5 rounded-lg bg-surface border border-line font-mono tabular-nums">
            <span className="text-ink-subtle">Free Ports</span>{' '}
            <strong className="text-nominal">{kpis.freePorts}</strong>
            <span className="text-ink-subtle">/{kpis.totalFatPorts}</span>
          </div>
          <div
            className={`px-3 py-1.5 rounded-lg border font-mono tabular-nums ${
              kpis.faultsCount > 0 ? 'bg-alert/10 border-alert/30 text-alert' : 'bg-surface border-line text-ink-muted'
            }`}
          >
            LOS/Cuts: <strong>{kpis.faultsCount}</strong>
          </div>
          {kpis.weakOnus > 0 && (
            <div className="px-3 py-1.5 rounded-lg bg-caution/10 border border-caution/30 text-caution font-mono tabular-nums">
              Weak RX: <strong>{kpis.weakOnus}</strong>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {syncedExtras.length > 0 && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleImportExistingSites()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-accent/30 bg-accent/10 text-accent hover:bg-accent/15"
            >
              <Upload className="w-3.5 h-3.5" />
              Import {syncedExtras.length} Sites
            </button>
          )}
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                buildGeoJson(nodes, cables),
                `ftth-gis-${new Date().toISOString().slice(0, 10)}.geojson`,
                'application/geo+json'
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-line bg-surface text-ink hover:bg-surface-subtle"
          >
            <Download className="w-3.5 h-3.5" />
            GeoJSON
          </button>
          <button
            type="button"
            onClick={() =>
              triggerFileDownload(
                buildKml(nodes, cables),
                `ftth-gis-${new Date().toISOString().slice(0, 10)}.kml`,
                'application/vnd.google-earth.kml+xml'
              )
            }
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-line bg-surface text-ink hover:bg-surface-subtle"
          >
            <Download className="w-3.5 h-3.5" />
            KML
          </button>
          <button
            type="button"
            onClick={() => setFullscreen((v) => !v)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border border-line bg-surface text-ink hover:bg-surface-subtle"
            title={fullscreen ? 'Exit Fullscreen' : 'Fullscreen GIS Studio'}
          >
            {fullscreen ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Mode Toolbar + Search */}
      <div className="bg-surface border border-line rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              setDrawMode('select');
              setDraftPath([]);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border transition-colors ${
              drawMode === 'select'
                ? 'bg-ink text-white border-ink'
                : 'bg-surface-subtle border-line text-ink hover:bg-canvas'
            }`}
          >
            <MousePointer2 className="w-3.5 h-3.5" />
            Select / Inspect
          </button>
          <button
            type="button"
            onClick={() => {
              setDrawMode('add_node');
              setDraftPath([]);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border transition-colors ${
              drawMode === 'add_node'
                ? 'bg-accent text-white border-accent'
                : 'bg-surface-subtle border-line text-ink hover:bg-canvas'
            }`}
          >
            <Plus className="w-3.5 h-3.5" />
            Place Node
          </button>
          {drawMode === 'add_node' && (
            <select
              value={addNodeType}
              onChange={(e) => setAddNodeType(e.target.value as GisNodeType)}
              className="px-2.5 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border border-accent/40 bg-accent/5 text-ink"
            >
              {NODE_TYPE_ORDER.map((t) => (
                <option key={t} value={t}>
                  {GIS_NODE_META[t].label}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => {
              setDrawMode('draw_cable');
              setDraftPath([]);
              setDraftFromNodeId('');
              setDraftToNodeId('');
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border transition-colors ${
              drawMode === 'draw_cable'
                ? 'bg-nominal text-white border-nominal'
                : 'bg-surface-subtle border-line text-ink hover:bg-canvas'
            }`}
          >
            <Cable className="w-3.5 h-3.5" />
            Draw Fiber
          </button>
          <button
            type="button"
            onClick={() =>
              setSpliceStudio({
                tab: 'connect',
                joint: selectedNode,
                cable: selectedCable,
              })
            }
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border border-line bg-surface-subtle text-ink hover:bg-canvas transition-colors"
            title="Connect equipment ports with a fiber cable"
          >
            <Link2 className="w-3.5 h-3.5 text-accent" />
            Connect Ports
          </button>
          <button
            type="button"
            onClick={() => {
              const fallbackJoint =
                selectedNode ||
                nodes.find((n) => n.nodeType === 'joint' || n.nodeType === 'fat' || n.nodeType === 'fdc') ||
                nodes[0] ||
                null;
              setSpliceStudio({
                tab: 'jc',
                joint: fallbackJoint,
                cable: selectedCable,
              });
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-semibold rounded-lg border border-accent/35 bg-accent/10 text-accent hover:bg-accent/15 transition-colors"
            title="Open visual JC Box core splicing studio"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Splice Studio
          </button>

          {drawMode === 'draw_cable' && (
            <div className="flex items-center gap-1.5 pl-1 border-l border-line">
              <span className="font-mono text-xs font-semibold text-nominal tabular-nums">
                {draftPath.length} pts · {formatDistance(draftLengthM)}
              </span>
              <button
                type="button"
                disabled={draftPath.length === 0}
                onClick={() => setDraftPath((p) => p.slice(0, -1))}
                className="p-1.5 rounded-lg border border-line bg-surface text-ink disabled:opacity-40"
                title="Undo last point"
              >
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={draftPath.length < 2}
                onClick={openSaveCableModal}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-lg bg-nominal text-white disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Finish
              </button>
              <button
                type="button"
                onClick={() => {
                  setDraftPath([]);
                  setDrawMode('select');
                }}
                className="p-1.5 rounded-lg border border-line bg-surface text-ink-muted hover:text-ink"
                title="Cancel drawing"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Find code, PPPoE, PON…"
              className="pl-8 pr-2.5 py-1.5 min-h-[34px] w-44 text-xs bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | 'faults' | 'weak')}
            className="px-2 py-1.5 min-h-[34px] text-xs bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Status</option>
            <option value="faults">LOS / Fiber Cuts</option>
            <option value="weak">Weak RX ≤ -25dBm</option>
          </select>
          <div className="inline-flex rounded-lg border border-line overflow-hidden">
            {(['roadmap', 'satellite', 'hybrid'] as MapTypeOption[]).map((mt) => (
              <button
                key={mt}
                type="button"
                onClick={() => setMapType(mt)}
                className={`px-2 py-1.5 min-h-[34px] text-[11px] font-medium capitalize ${
                  mapType === mt ? 'bg-ink text-white' : 'bg-surface text-ink-muted hover:text-ink'
                }`}
              >
                {mt}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => setFitSignal((s) => s + 1)}
            className="p-2 min-h-[34px] rounded-lg border border-line bg-surface text-ink hover:bg-surface-subtle"
            title="Fit all nodes"
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={locateMe}
            className="p-2 min-h-[34px] rounded-lg border border-line bg-surface text-ink hover:bg-surface-subtle"
            title="Center on my GPS"
          >
            <LocateFixed className="w-3.5 h-3.5 text-accent" />
          </button>
          <button
            type="button"
            onClick={() => setShowLayers((v) => !v)}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border ${
              showLayers ? 'bg-accent/10 border-accent/40 text-accent' : 'bg-surface border-line text-ink'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Layers
          </button>
        </div>
      </div>

      {/* Main GIS Map + Floating Side Panels */}
      <div
        className={`relative rounded-xl overflow-hidden border border-line bg-surface-subtle ${
          fullscreen ? 'flex-1 min-h-0' : 'h-[580px]'
        }`}
      >
        {drawMode !== 'select' && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-lg bg-ink/90 text-white text-xs font-medium shadow-md pointer-events-none">
            {drawMode === 'add_node'
              ? `Click on the map to place a new ${GIS_NODE_META[addNodeType].label}`
              : 'Click along roads/poles (or tap existing nodes to snap) to trace your fiber route'}
          </div>
        )}

        {/* Left Layer Control Drawer */}
        {showLayers && (
          <div className="absolute top-3 left-3 z-20 w-52 max-h-[calc(100%-24px)] overflow-y-auto bg-surface/95 backdrop-blur border border-line rounded-xl p-3 shadow-sm space-y-3 text-[11px]">
            <div>
              <p className="font-semibold text-ink uppercase tracking-wider text-[10px] mb-1.5">
                Network Nodes
              </p>
              <div className="space-y-1">
                {NODE_TYPE_ORDER.map((t) => {
                  const meta = GIS_NODE_META[t];
                  const count = nodes.filter((n) => n.nodeType === t).length;
                  return (
                    <label key={t} className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-1.5 text-ink">
                        <input
                          type="checkbox"
                          checked={visibleNodeTypes[t]}
                          onChange={(e) =>
                            setVisibleNodeTypes((prev) => ({...prev, [t]: e.target.checked}))
                          }
                          className="accent-[#0B5FFF]"
                        />
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{backgroundColor: meta.color}}
                        />
                        <span className="truncate">{meta.short} · {meta.label.split(' ')[0]}</span>
                      </span>
                      <span className="font-mono text-ink-subtle tabular-nums">{count}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-line">
              <p className="font-semibold text-ink uppercase tracking-wider text-[10px] mb-1.5">
                Fiber Cables
              </p>
              <div className="space-y-1">
                {CABLE_TIER_ORDER.map((t) => {
                  const meta = GIS_CABLE_META[t];
                  const count = cables.filter((c) => c.tier === t).length;
                  return (
                    <label key={t} className="flex items-center justify-between gap-2 cursor-pointer">
                      <span className="flex items-center gap-1.5 text-ink">
                        <input
                          type="checkbox"
                          checked={visibleCableTiers[t]}
                          onChange={(e) =>
                            setVisibleCableTiers((prev) => ({...prev, [t]: e.target.checked}))
                          }
                          className="accent-[#0B5FFF]"
                        />
                        <span
                          className="w-4 h-1 rounded-full shrink-0"
                          style={{backgroundColor: meta.color}}
                        />
                        <span className="capitalize">{t}</span>
                      </span>
                      <span className="font-mono text-ink-subtle tabular-nums">{count}</span>
                    </label>
                  );
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-line space-y-1">
              <label className="flex items-center gap-1.5 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={showCoverageCircles}
                  onChange={(e) => setShowCoverageCircles(e.target.checked)}
                  className="accent-[#0B5FFF]"
                />
                FAT / FDC Drop Radius
              </label>
              <label className="flex items-center gap-1.5 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={showSyncedPins}
                  onChange={(e) => setShowSyncedPins(e.target.checked)}
                  className="accent-[#0B5FFF]"
                />
                Synced POPs / Splices
              </label>
              <label className="flex items-center gap-1.5 text-ink cursor-pointer">
                <input
                  type="checkbox"
                  checked={traceActive}
                  onChange={(e) => setTraceActive(e.target.checked)}
                  className="accent-[#0B5FFF]"
                />
                Trace Upstream / Downstream
              </label>
            </div>
          </div>
        )}

        {/* Right Node / Cable Inspector Drawer */}
        {(selectedNode || selectedCable) && (
          <div className="absolute top-3 right-3 z-20 w-72 sm:w-80 max-h-[calc(100%-24px)] overflow-y-auto bg-surface/98 backdrop-blur border border-line rounded-xl p-3.5 shadow-md space-y-3 text-xs">
            {selectedNode && (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-white"
                      style={{backgroundColor: GIS_NODE_META[selectedNode.nodeType].color}}
                    >
                      {GIS_NODE_META[selectedNode.nodeType].short}
                    </span>
                    <h4 className="font-display text-sm font-bold text-ink mt-1">{selectedNode.code}</h4>
                    <p className="text-[11px] text-ink-muted">{selectedNode.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedNodeId(null)}
                    className="p-1 text-ink-subtle hover:text-ink"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] bg-surface-subtle rounded-lg p-2 border border-line">
                  <div>
                    <span className="text-ink-subtle block">GPS</span>
                    {selectedNode.lat.toFixed(5)}, {selectedNode.lng.toFixed(5)}
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Status</span>
                    <span className={`font-bold ${GIS_NODE_STATUS_META[selectedNode.status].textClass}`}>
                      {GIS_NODE_STATUS_META[selectedNode.status].label}
                    </span>
                  </div>
                  {selectedNode.ponPort && (
                    <div>
                      <span className="text-ink-subtle block">PON Port</span>
                      {selectedNode.ponPort}
                    </div>
                  )}
                  {selectedNode.splitterRatio && selectedNode.splitterRatio !== 'none' && (
                    <div>
                      <span className="text-ink-subtle block">Splitter</span>
                      {selectedNode.splitterRatio}
                    </div>
                  )}
                  {selectedNode.subscriberId && (
                    <div className="col-span-2">
                      <span className="text-ink-subtle block">Subscriber PPPoE</span>
                      {selectedNode.subscriberId}
                      {selectedNode.subscriberPhone ? ` · ${selectedNode.subscriberPhone}` : ''}
                    </div>
                  )}
                </div>

                {/* Visual Fiber Studio Launchers */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSpliceStudio({
                        tab: 'jc',
                        joint: selectedNode,
                        cable: null,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover text-[11px] font-semibold transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    Core Splicing
                    {(spliceCountByNode[selectedNode.id] || 0) > 0 && (
                      <span className="font-mono text-[10px] opacity-90">
                        ({spliceCountByNode[selectedNode.id]})
                      </span>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSpliceStudio({
                        tab: 'tree',
                        joint: selectedNode,
                        cable: null,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg border border-line bg-surface-subtle hover:bg-canvas text-ink text-[11px] font-semibold transition-colors"
                  >
                    <Network className="w-3.5 h-3.5 text-nominal" />
                    Topology Tree
                  </button>
                </div>

                {/* Splitter Port Matrix for FAT / FDC */}
                {(selectedNode.nodeType === 'fat' || selectedNode.nodeType === 'fdc') &&
                  (selectedNode.portsTotal || 0) > 0 && (
                    <div>
                      <div className="flex items-center justify-between text-[11px] mb-1.5">
                        <span className="font-semibold text-ink">Splitter Port Matrix</span>
                        <span className="font-mono tabular-nums text-ink-muted">
                          {Number(editPortsUsed) || 0}/{selectedNode.portsTotal} used
                        </span>
                      </div>
                      <div className="grid grid-cols-8 gap-1">
                        {Array.from({length: Math.min(32, selectedNode.portsTotal || 0)}).map((_, idx) => {
                          const currentUsed = Number(editPortsUsed) || 0;
                          const used = idx < currentUsed;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                const next = used ? idx : idx + 1;
                                setEditPortsUsed(String(next));
                              }}
                              className={`h-6 rounded text-[9px] font-mono font-bold border transition-colors ${
                                used
                                  ? 'bg-accent text-white border-accent'
                                  : 'bg-surface-subtle text-ink-subtle border-line hover:border-nominal'
                              }`}
                              title={`Port ${idx + 1} (${used ? 'Used' : 'Free'})`}
                            >
                              {idx + 1}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                {/* ONU / ONT-specific details */}
                {selectedNode.nodeType === 'onu' && (
                  <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-2">
                    <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                      <Router className="w-3.5 h-3.5" /> ONU / ONT Details
                    </p>
                    <div className="grid grid-cols-2 gap-2">
                      <label className="block">
                        <span className="text-[10px] text-ink-subtle block mb-0.5">Serial No</span>
                        <input
                          value={editSerial}
                          onChange={(e) => setEditSerial(e.target.value)}
                          placeholder="GPON SN"
                          className="w-full px-2 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                        />
                      </label>
                      <label className="block">
                        <span className="text-[10px] text-ink-subtle block mb-0.5">MAC</span>
                        <input
                          value={editMac}
                          onChange={(e) => setEditMac(e.target.value)}
                          placeholder="AA:BB:CC:DD:EE:FF"
                          className="w-full px-2 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                        />
                      </label>
                    </div>
                    <div className="flex items-center justify-between font-mono text-[10px]">
                      <span className="text-ink-subtle">Optical Power (RX)</span>
                      <span
                        className={`font-bold ${
                          typeof selectedNode.opticalDbm !== 'number'
                            ? 'text-ink-subtle'
                            : selectedNode.opticalDbm >= -8
                              ? 'text-caution'
                              : selectedNode.opticalDbm >= -24
                                ? 'text-nominal'
                                : 'text-alert'
                        }`}
                      >
                        {typeof selectedNode.opticalDbm === 'number' ? `${selectedNode.opticalDbm} dBm` : '—'}
                      </span>
                    </div>
                    {linkedAsset && (
                      <p className="text-[10px] text-ink-muted leading-relaxed">
                        Linked asset <strong className="text-ink">{linkedAsset.assetTag}</strong> · SN{' '}
                        {linkedAsset.serialNumber || '—'} · MAC {linkedAsset.macAddress || '—'}
                      </p>
                    )}
                    <p className="text-[10px] text-ink-subtle">RX power माथिको Optical RX field बाट edit हुन्छ।</p>
                  </div>
                )}

                {/* Joint closure fiber splicing */}
                {selectedNode.nodeType === 'joint' && (
                  <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-1.5">
                    <p className="text-[11px] font-semibold text-ink">
                      Fiber Splicing ({jointSplices.length})
                    </p>
                    {jointSplices.length === 0 ? (
                      <p className="text-[10px] text-ink-subtle">
                        No core splices recorded yet. Use “Core Splicing” above to add them.
                      </p>
                    ) : (
                      <div className="max-h-32 overflow-y-auto space-y-1">
                        {jointSplices.map((sp) => (
                          <div key={sp.id} className="flex items-center justify-between gap-2 font-mono text-[10px]">
                            <span className="text-ink truncate">
                              {sp.fromKind}:{sp.fromId.slice(-6)} #{sp.fromPort} → {sp.toKind}:{sp.toId.slice(-6)} #{sp.toPort}
                            </span>
                            <span className="shrink-0 text-ink-subtle">
                              {sp.status}
                              {typeof sp.lossDb === 'number' ? ` · ${sp.lossDb}dB` : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Switch port / VLAN table */}
                {selectedNode.nodeType === 'switch' && (
                  <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-1.5">
                    <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                      <Network className="w-3.5 h-3.5" /> Ports / VLAN
                    </p>
                    <div className="grid grid-cols-[38px_44px_50px_1fr_18px] gap-1 text-[9px] text-ink-subtle font-mono">
                      <span>Port</span>
                      <span>VLAN</span>
                      <span>Mode</span>
                      <span>Connected</span>
                      <span />
                    </div>
                    {switchRows.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-[38px_44px_50px_1fr_18px] gap-1 items-center">
                        <input
                          value={row.port}
                          onChange={(e) =>
                            setSwitchRows((prev) => prev.map((r, i) => (i === idx ? {...r, port: e.target.value} : r)))
                          }
                          placeholder="1"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <input
                          value={row.vlan}
                          onChange={(e) =>
                            setSwitchRows((prev) => prev.map((r, i) => (i === idx ? {...r, vlan: e.target.value} : r)))
                          }
                          placeholder="10"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <input
                          value={row.mode}
                          onChange={(e) =>
                            setSwitchRows((prev) => prev.map((r, i) => (i === idx ? {...r, mode: e.target.value} : r)))
                          }
                          placeholder="access"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <input
                          value={row.connectedTo}
                          onChange={(e) =>
                            setSwitchRows((prev) =>
                              prev.map((r, i) => (i === idx ? {...r, connectedTo: e.target.value} : r))
                            )
                          }
                          placeholder="OLT / ONU / Uplink"
                          className="px-1.5 py-1 rounded border border-line bg-surface text-[10px]"
                        />
                        <button
                          type="button"
                          onClick={() => setSwitchRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-alert hover:text-alert/80"
                          title="Remove port"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() =>
                        setSwitchRows((prev) => [
                          ...prev,
                          {port: String(prev.length + 1), vlan: '', mode: 'access', connectedTo: ''},
                        ])
                      }
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent hover:underline"
                    >
                      <Plus className="w-3 h-3" /> Port
                    </button>
                  </div>
                )}

                {/* POP rack contents */}
                {selectedNode.nodeType === 'pop' && (
                  <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-1.5">
                    <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                      <RadioTower className="w-3.5 h-3.5" /> Rack
                    </p>
                    <input
                      value={rackNameEdit}
                      onChange={(e) => setRackNameEdit(e.target.value)}
                      placeholder="Rack name (e.g. R1 / ODF-1)"
                      className="w-full px-2 py-1.5 rounded border border-line bg-surface text-xs"
                    />
                    {rackItemsEdit.map((item, idx) => (
                      <div key={idx} className="grid grid-cols-[1fr_54px_18px] gap-1 items-center">
                        <input
                          value={item.name}
                          onChange={(e) =>
                            setRackItemsEdit((prev) => prev.map((r, i) => (i === idx ? {...r, name: e.target.value} : r)))
                          }
                          placeholder="OLT / Switch / Router / Patch panel"
                          className="px-1.5 py-1 rounded border border-line bg-surface text-[10px]"
                        />
                        <input
                          value={item.qty}
                          onChange={(e) =>
                            setRackItemsEdit((prev) => prev.map((r, i) => (i === idx ? {...r, qty: e.target.value} : r)))
                          }
                          placeholder="Qty"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <button
                          type="button"
                          onClick={() => setRackItemsEdit((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-alert hover:text-alert/80"
                          title="Remove equipment"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <button
                      type="button"
                      onClick={() => setRackItemsEdit((prev) => [...prev, {name: '', qty: '1'}])}
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent hover:underline"
                    >
                      <Plus className="w-3 h-3" /> Equipment
                    </button>
                  </div>
                )}

                {/* DB / FAT port-to-ONU map */}
                {(selectedNode.nodeType === 'fat' || selectedNode.nodeType === 'fdc') && (
                  <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-1.5">
                    <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                      <Cable className="w-3.5 h-3.5" /> Port → ONU Map
                    </p>
                    {connectedOnus.length > 0 && (
                      <p className="text-[10px] text-ink-muted">
                        Child ONUs: {connectedOnus.map((n) => n.code).join(', ')}
                      </p>
                    )}
                    {portMapEdit.map((row, idx) => (
                      <div key={idx} className="grid grid-cols-[44px_1fr_18px] gap-1 items-center">
                        <input
                          value={row.port}
                          onChange={(e) =>
                            setPortMapEdit((prev) => prev.map((r, i) => (i === idx ? {...r, port: e.target.value} : r)))
                          }
                          placeholder="Port"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <input
                          value={row.onuCode}
                          onChange={(e) =>
                            setPortMapEdit((prev) =>
                              prev.map((r, i) => (i === idx ? {...r, onuCode: e.target.value} : r))
                            )
                          }
                          placeholder="ONU code / serial"
                          list="gis-onu-options"
                          className="px-1.5 py-1 rounded border border-line bg-surface font-mono text-[10px]"
                        />
                        <button
                          type="button"
                          onClick={() => setPortMapEdit((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-alert hover:text-alert/80"
                          title="Remove port"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ))}
                    <datalist id="gis-onu-options">
                      {nodes
                        .filter((n) => n.nodeType === 'onu')
                        .map((n) => (
                          <option key={n.id} value={n.code} />
                        ))}
                    </datalist>
                    <button
                      type="button"
                      onClick={() =>
                        setPortMapEdit((prev) => [...prev, {port: String(prev.length + 1), onuCode: ''}])
                      }
                      className="inline-flex items-center gap-1 text-[10px] font-semibold text-accent hover:underline"
                    >
                      <Plus className="w-3 h-3" /> Port assignment
                    </button>
                  </div>
                )}

                {/* Downstream Outage Blast Radius */}
                {downstreamSubscribers.length > 0 && (
                  <div className="p-2.5 rounded-lg bg-alert/5 border border-alert/25 space-y-1.5">
                    <p className="text-[11px] font-semibold text-alert flex items-center gap-1">
                      <WifiOff className="w-3.5 h-3.5" />
                      {downstreamSubscribers.length} Downstream Subscriber(s)
                    </p>
                    <div className="max-h-24 overflow-y-auto space-y-1">
                      {downstreamSubscribers.slice(0, 8).map((sub) => (
                        <div key={sub.id} className="flex items-center justify-between text-[10px]">
                          <span className="font-mono text-ink truncate">
                            {sub.subscriberId || sub.code}
                          </span>
                          {sub.subscriberPhone && (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <a
                                href={buildWhatsAppUrl(
                                  sub.subscriberPhone,
                                  `Fiber alert affecting ${selectedNode.code} (${sub.subscriberId || sub.code}). Team dispatched.`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-nominal hover:underline inline-flex items-center gap-0.5"
                              >
                                <MessageCircle className="w-3 h-3" /> WA
                              </a>
                              <a
                                href={buildSmsUrl(
                                  sub.subscriberPhone,
                                  `Fiber alert affecting ${selectedNode.code}. Team dispatched.`
                                )}
                                className="text-accent hover:underline inline-flex items-center gap-0.5"
                              >
                                <Send className="w-3 h-3" /> SMS
                              </a>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Inline Edit Form (poles are information only) */}
                {selectedNode.nodeType === 'pole' ? (
                  <div className="space-y-1.5 pt-2 border-t border-line text-[11px] text-ink-muted">
                    <p className="font-semibold text-ink">Pole Information</p>
                    <p>
                      GPS:{' '}
                      <span className="font-mono">
                        {selectedNode.lat.toFixed(5)}, {selectedNode.lng.toFixed(5)}
                      </span>
                    </p>
                    <p>
                      Parent node:{' '}
                      {selectedNode.parentNodeId
                        ? nodesById[selectedNode.parentNodeId]?.code || selectedNode.parentNodeId
                        : '—'}
                    </p>
                    <p>Cables attached: {poleCables.length === 0 ? 'none' : poleCables.map((c) => c.code).join(', ')}</p>
                    <p>Notes: {selectedNode.notes || '—'}</p>
                    {actor.isAdmin && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await deleteGisNode(selectedNode.id);
                          setSelectedNodeId(null);
                          onToast({tone: 'info', title: `Deleted ${selectedNode.code}`});
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-alert/30 text-alert hover:bg-alert/10 text-[10px] font-semibold"
                      >
                        <Trash2 className="w-3 h-3" /> Delete pole
                      </button>
                    )}
                  </div>
                ) : (
                <div className="space-y-2 pt-2 border-t border-line">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="block">
                      <span className="text-[10px] text-ink-subtle block mb-0.5">Status</span>
                      <select
                        value={editStatus}
                        onChange={(e) => setEditStatus(e.target.value as GisNodeStatus)}
                        className="w-full px-2 py-1.5 rounded border border-line bg-surface text-ink text-xs"
                      >
                        <option value="active">Online</option>
                        <option value="degraded">Weak Signal</option>
                        <option value="los">LOS / Down</option>
                        <option value="maintenance">Maintenance</option>
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[10px] text-ink-subtle block mb-0.5">Optical RX (dBm)</span>
                      <input
                        type="number"
                        step="0.1"
                        value={editDbm}
                        onChange={(e) => setEditDbm(e.target.value)}
                        placeholder="-19.5"
                        className="w-full px-2 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                      />
                    </label>
                  </div>
                  <label className="block">
                    <span className="text-[10px] text-ink-subtle block mb-0.5">Notes</span>
                    <input
                      value={editNotes}
                      onChange={(e) => setEditNotes(e.target.value)}
                      className="w-full px-2 py-1.5 rounded border border-line bg-surface text-xs"
                    />
                  </label>
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleUpdateSelectedNode()}
                      className="flex-1 px-3 py-1.5 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold"
                    >
                      Save Changes
                    </button>
                    <a
                      href={buildMapsExternalUrl(selectedNode.lat, selectedNode.lng, selectedNode.code)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 rounded-lg border border-line bg-surface hover:bg-surface-subtle text-accent"
                      title="Open Directions"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    {actor.isAdmin && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={async () => {
                          await deleteGisNode(selectedNode.id);
                          setSelectedNodeId(null);
                          onToast({tone: 'info', title: `Deleted ${selectedNode.code}`});
                        }}
                        className="p-1.5 rounded-lg border border-alert/30 text-alert hover:bg-alert/10"
                        title="Delete node"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>
                )}
              </>
            )}

            {selectedCable && (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span
                      className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-mono font-bold text-white uppercase"
                      style={{backgroundColor: GIS_CABLE_META[selectedCable.tier].color}}
                    >
                      {selectedCable.tier} · {selectedCable.coreCount}F
                    </span>
                    <h4 className="font-display text-sm font-bold text-ink mt-1">{selectedCable.code}</h4>
                    <p className="text-[11px] text-ink-muted">{selectedCable.label}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedCableId(null)}
                    className="p-1 text-ink-subtle hover:text-ink"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px] bg-surface-subtle rounded-lg p-2 border border-line">
                  <div>
                    <span className="text-ink-subtle block">Length</span>
                    {formatDistance(selectedCable.lengthMeters)}
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Install</span>
                    <span className="capitalize">{selectedCable.installType}</span>
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Status</span>
                    <span
                      className={`font-bold uppercase ${
                        selectedCable.status === 'cut'
                          ? 'text-alert'
                          : selectedCable.status === 'degraded'
                            ? 'text-caution'
                            : 'text-nominal'
                      }`}
                    >
                      {selectedCable.status}
                    </span>
                  </div>
                  <div>
                    <span className="text-ink-subtle block">Drum</span>
                    {selectedCable.drumTag || '—'}
                  </div>
                </div>

                {/* Visual Cable Core & Port Mapping Launchers */}
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setSpliceStudio({
                        tab: 'cable',
                        joint: selectedCable.fromNodeId ? nodesById[selectedCable.fromNodeId] || null : null,
                        cable: selectedCable,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg bg-accent text-white hover:bg-accent-hover text-[11px] font-semibold transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    Visual Core Map
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setSpliceStudio({
                        tab: 'connect',
                        joint: null,
                        cable: selectedCable,
                      })
                    }
                    className="inline-flex items-center justify-center gap-1 px-2 py-2 rounded-lg border border-line bg-surface-subtle hover:bg-canvas text-ink text-[11px] font-semibold transition-colors"
                  >
                    <Link2 className="w-3.5 h-3.5 text-accent" />
                    Port Mapping
                  </button>
                </div>

                {/* Quick Status Switch */}
                <div className="grid grid-cols-3 gap-1">
                  {(['active', 'degraded', 'cut'] as GisCableStatus[]).map((st) => (
                    <button
                      key={st}
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await updateGisCable(selectedCable.id, {status: st});
                        onToast({
                          tone: st === 'cut' ? 'warning' : 'success',
                          title: `${selectedCable.code} marked ${st.toUpperCase()}`,
                        });
                      }}
                      className={`py-1.5 rounded text-[10px] font-semibold uppercase border ${
                        selectedCable.status === st
                          ? st === 'cut'
                            ? 'bg-alert text-white border-alert'
                            : st === 'degraded'
                              ? 'bg-caution text-white border-caution'
                              : 'bg-nominal text-white border-nominal'
                          : 'bg-surface border-line text-ink-muted hover:text-ink'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>

                {/* OTDR Fault Distance Pin */}
                <div className="p-2.5 rounded-lg bg-surface-subtle border border-line space-y-1.5">
                  <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5 text-alert" />
                    OTDR Fault Pin (meters from start)
                  </p>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0"
                      max={selectedCable.lengthMeters}
                      value={otdrInput}
                      onChange={(e) => setOtdrInput(e.target.value)}
                      placeholder="e.g. 420"
                      className="flex-1 px-2 py-1.5 rounded border border-line bg-surface font-mono text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveOtdrFault()}
                      className="px-2.5 py-1.5 rounded-lg bg-alert text-white font-semibold text-[11px]"
                    >
                      Pin Cut
                    </button>
                  </div>
                </div>

                {/* TIA-598 12-Color Core Assignment Matrix */}
                <div className="space-y-1.5 pt-2 border-t border-line">
                  <p className="text-[11px] font-semibold text-ink flex items-center gap-1">
                    <GitBranch className="w-3.5 h-3.5 text-accent" />
                    TIA-598 Core Color Matrix
                  </p>
                  {(() => {
                    const assigned = parseCoreAssignments(selectedCable.coreAssignments);
                    const count = Math.min(12, selectedCable.coreCount);
                    return (
                      <div className="grid grid-cols-2 gap-1 max-h-36 overflow-y-auto">
                        {Array.from({length: count}).map((_, idx) => {
                          const c = TIA_598_COLORS[idx % 12];
                          const num = idx + 1;
                          return (
                            <div
                              key={num}
                              className="flex items-center gap-1.5 px-1.5 py-1 rounded border border-line bg-surface text-[10px]"
                            >
                              <span
                                className="w-3 h-3 rounded-full shrink-0 border border-black/15"
                                style={{backgroundColor: c.hex}}
                                title={c.name}
                              />
                              <span className="font-mono font-bold text-ink">{num}</span>
                              <span className="truncate text-ink-muted">{assigned[num] || c.name}</span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                  <div className="flex items-center gap-1.5 pt-1">
                    <input
                      type="number"
                      min="1"
                      max={selectedCable.coreCount}
                      value={coreEditNum}
                      onChange={(e) => setCoreEditNum(e.target.value)}
                      className="w-12 px-1.5 py-1 rounded border border-line bg-surface font-mono text-[11px]"
                    />
                    <input
                      value={coreEditLabel}
                      onChange={(e) => setCoreEditLabel(e.target.value)}
                      placeholder="Link / DB assignment"
                      className="flex-1 px-2 py-1 rounded border border-line bg-surface text-[11px]"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleSaveCoreAssignment()}
                      className="px-2 py-1 rounded bg-ink text-white text-[10px] font-semibold"
                    >
                      Set
                    </button>
                  </div>
                </div>

                {actor.isAdmin && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={async () => {
                      await deleteGisCable(selectedCable.id);
                      setSelectedCableId(null);
                      onToast({tone: 'info', title: `Deleted ${selectedCable.code}`});
                    }}
                    className="w-full py-1.5 rounded-lg border border-alert/30 text-alert hover:bg-alert/10 text-xs font-semibold flex items-center justify-center gap-1"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete Cable Route
                  </button>
                )}
              </>
            )}
          </div>
        )}

        {/* Google Maps Canvas */}
        {MAPS_API_KEY ? (
          <APIProvider apiKey={MAPS_API_KEY} language="en" region="NP">
            <GoogleMap
              defaultCenter={mapCenter}
              defaultZoom={allPoints.length > 0 ? 14 : 12}
              mapId="DEMO_MAP_ID"
              mapTypeId={mapType}
              internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
              gestureHandling="greedy"
              disableDefaultUI={false}
              streetViewControl={false}
              mapTypeControl={false}
              onClick={(ev) => {
                if (!ev.detail.latLng) return;
                handleMapClick({lat: ev.detail.latLng.lat, lng: ev.detail.latLng.lng});
              }}
              style={{width: '100%', height: '100%'}}
            >
              <MapBridge
                fitSignal={fitSignal}
                fitPoints={allPoints}
                panTarget={panTarget}
                onPanDone={() => setPanTarget(null)}
              />

              {/* Draft fiber polyline while drawing */}
              {draftPath.length >= 2 && (
                <Polyline
                  path={draftPath}
                  strokeColor="#15803D"
                  strokeWeight={4}
                  strokeOpacity={0.95}
                />
              )}
              {draftPath.map((pt, i) => (
                <AdvancedMarker key={`draft-${i}`} position={pt}>
                  <div className="w-3 h-3 rounded-full bg-nominal border-2 border-white shadow" />
                </AdvancedMarker>
              ))}

              {/* Saved Fiber Cable Routes */}
              {filteredCables.map((cable) => {
                const meta = GIS_CABLE_META[cable.tier];
                const isSelected = selectedCableId === cable.id;
                const isCut = cable.status === 'cut';
                const isDegraded = cable.status === 'degraded';
                const color = isCut ? '#DC2626' : isDegraded ? '#D97706' : meta.color;
                const faultPt =
                  cable.faultDistanceM && cable.faultDistanceM > 0
                    ? pointAtDistanceAlongPath(cable.path, cable.faultDistanceM)
                    : null;

                return (
                  <React.Fragment key={cable.id}>
                    <Polyline
                      path={cable.path}
                      strokeColor={color}
                      strokeWeight={isSelected ? meta.weight + 3 : isCut ? meta.weight + 2 : meta.weight}
                      strokeOpacity={isSelected ? 1 : isCut ? 0.95 : 0.82}
                      onClick={() => {
                        setSelectedNodeId(null);
                        setSyncedInfoPin(null);
                        setSelectedCableId(cable.id);
                      }}
                    />
                    {faultPt && (
                      <AdvancedMarker
                        position={faultPt}
                        title={`OTDR Fault on ${cable.code} at ${formatDistance(cable.faultDistanceM || 0)}`}
                        onClick={() => {
                          setSelectedNodeId(null);
                          setSelectedCableId(cable.id);
                        }}
                      >
                        <div className="flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-alert text-white text-[9px] font-mono font-bold border-2 border-white shadow-lg animate-pulse">
                          <AlertTriangle className="w-3 h-3" />
                          {formatDistance(cable.faultDistanceM || 0)}
                        </div>
                      </AdvancedMarker>
                    )}
                  </React.Fragment>
                );
              })}

              {/* FAT / FDC Drop Coverage Radius Circles */}
              {showCoverageCircles &&
                filteredNodes
                  .filter(
                    (n) =>
                      (n.nodeType === 'fat' || n.nodeType === 'fdc') &&
                      typeof n.coverageRadiusM === 'number' &&
                      n.coverageRadiusM > 0
                  )
                  .map((n) => {
                    const color = GIS_NODE_META[n.nodeType].color;
                    return (
                      <Circle
                        key={`cov-${n.id}`}
                        center={{lat: n.lat, lng: n.lng}}
                        radius={n.coverageRadiusM || 150}
                        strokeColor={color}
                        strokeOpacity={0.35}
                        strokeWeight={1}
                        fillColor={color}
                        fillOpacity={selectedNodeId === n.id ? 0.16 : 0.06}
                        clickable={false}
                      />
                    );
                  })}

              {/* Saved GIS Topology Nodes */}
              {filteredNodes.map((node) => {
                const meta = GIS_NODE_META[node.nodeType];
                const isSelected = selectedNodeId === node.id;
                const isTraced = tracedIds.has(node.id);
                const isFault = node.status === 'los';
                const bg = isFault ? '#DC2626' : node.status === 'degraded' ? '#D97706' : meta.color;
                const ringClass = isSelected
                  ? 'ring-4 ring-white scale-110'
                  : isTraced
                    ? 'ring-2 ring-amber-300'
                    : '';

                return (
                  <AdvancedMarker
                    key={node.id}
                    position={{lat: node.lat, lng: node.lng}}
                    title={`${node.code} — ${node.label}`}
                    onClick={() => handleNodeClick(node)}
                  >
                    <div className="relative flex flex-col items-center cursor-pointer select-none">
                      <div
                        className={`flex items-center justify-center rounded-lg border-2 border-white shadow-md text-white transition-transform ${ringClass} ${
                          node.nodeType === 'pop' || node.nodeType === 'olt'
                            ? 'w-8 h-8'
                            : node.nodeType === 'pole'
                              ? 'w-5 h-5 rounded-full'
                              : 'w-6 h-6'
                        } ${isFault ? 'animate-pulse' : ''}`}
                        style={{backgroundColor: bg}}
                      >
                        {node.nodeType === 'pop' ? (
                          <RadioTower className="w-4 h-4" />
                        ) : node.nodeType === 'olt' ? (
                          <Router className="w-4 h-4" />
                        ) : node.nodeType === 'onu' ? (
                          <span className="text-[8px] font-mono font-bold">ON</span>
                        ) : (
                          <span className="text-[8px] font-mono font-bold">{meta.short}</span>
                        )}
                      </div>
                      {(spliceCountByNode[node.id] || 0) > 0 && (
                        <span
                          className="absolute -top-1.5 -right-2 px-1 py-px rounded-full bg-accent text-white font-mono text-[8px] font-bold leading-none border border-white shadow"
                          title={`${spliceCountByNode[node.id]} core splice(s)`}
                        >
                          {spliceCountByNode[node.id]}
                        </span>
                      )}
                      {(node.nodeType !== 'pole' || isSelected) && (
                        <span className="mt-0.5 px-1 py-px rounded bg-ink/80 text-white font-mono text-[9px] leading-tight whitespace-nowrap shadow-sm">
                          {node.code}
                        </span>
                      )}
                    </div>
                  </AdvancedMarker>
                );
              })}

              {/* Optional Synced Locations & Splice Logs not yet imported */}
              {showSyncedPins &&
                syncedExtras.map((e) => (
                  <AdvancedMarker
                    key={e.id}
                    position={{lat: e.lat, lng: e.lng}}
                    title={`${e.title} (Synced)`}
                    onClick={() => setSyncedInfoPin(e)}
                  >
                    <div
                      className="w-4 h-4 rounded-full border-2 border-white shadow opacity-75 cursor-pointer"
                      style={{backgroundColor: e.kind === 'loc' ? '#0B5FFF' : '#7C3AED'}}
                    />
                  </AdvancedMarker>
                ))}

              {syncedInfoPin && (
                <InfoWindow
                  position={{lat: syncedInfoPin.lat, lng: syncedInfoPin.lng}}
                  onCloseClick={() => setSyncedInfoPin(null)}
                >
                  <div className="text-xs text-ink p-1 max-w-[180px]">
                    <p className="font-bold">{syncedInfoPin.title}</p>
                    <p className="text-[11px] text-ink-muted">{syncedInfoPin.subtitle}</p>
                    <p className="text-[10px] text-ink-subtle mt-1">
                      Tap &ldquo;Import Sites&rdquo; above to link cables &amp; splitters.
                    </p>
                  </div>
                </InfoWindow>
              )}
            </GoogleMap>
          </APIProvider>
        ) : (
          // No Google Maps key: use the free Leaflet + OpenStreetMap canvas.
          <GisLeafletMap
            nodes={filteredNodes}
            cables={filteredCables}
            center={mapCenter}
            mapType={mapType}
            showCoverageCircles={showCoverageCircles}
            selectedNodeId={selectedNodeId}
            selectedCableId={selectedCableId}
            draftPath={draftPath}
            fitSignal={fitSignal}
            panTarget={panTarget}
            onMapClick={handleMapClick}
            onNodeClick={handleNodeClick}
            onCableClick={(cable) => {
              setSelectedNodeId(null);
              setSyncedInfoPin(null);
              setSelectedCableId(cable.id);
            }}
          />
        )}
      </div>

      {/* Modal: Save New GIS Node */}
      {nodeModalCoords && (
        <ModalShell title="Add FTTH GIS Node" onClose={() => setNodeModalCoords(null)}>
          <form onSubmit={(e) => void handleSaveNewNode(e)} className="space-y-3 text-xs">
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Node Code *</span>
                <input
                  required
                  value={nCode}
                  onChange={(e) => setNCode(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono uppercase"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Type</span>
                <select
                  value={nType}
                  onChange={(e) => setNType(e.target.value as GisNodeType)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  {NODE_TYPE_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {GIS_NODE_META[t].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Display Label</span>
              <input
                value={nLabel}
                onChange={(e) => setNLabel(e.target.value)}
                placeholder="Ward 5 Junction Box"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Status</span>
                <select
                  value={nStatus}
                  onChange={(e) => setNStatus(e.target.value as GisNodeStatus)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="active">Online</option>
                  <option value="degraded">Weak Signal</option>
                  <option value="los">LOS / Down</option>
                  <option value="maintenance">Maintenance</option>
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Upstream Parent Node</span>
                <select
                  value={nParent}
                  onChange={(e) => setNParent(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="">None (Root)</option>
                  {nodes
                    .filter((n) => n.nodeType !== 'onu' && n.nodeType !== 'pole')
                    .map((n) => (
                      <option key={n.id} value={n.id}>
                        {n.code} — {GIS_NODE_META[n.nodeType].short}
                      </option>
                    ))}
                </select>
              </label>
            </div>

            {(nType === 'fat' || nType === 'fdc' || nType === 'joint' || nType === 'olt') && (
              <div className="grid grid-cols-3 gap-2">
                <label className="block">
                  <span className="text-ink-muted block mb-1">Splitter</span>
                  <select
                    value={nSplitter}
                    onChange={(e) => setNSplitter(e.target.value as GisSplitterRatio)}
                    className="w-full px-2 py-2 border border-line rounded-lg bg-surface"
                  >
                    <option value="none">None</option>
                    <option value="1:4">1:4</option>
                    <option value="1:8">1:8</option>
                    <option value="1:16">1:16</option>
                    <option value="1:32">1:32</option>
                    <option value="1:64">1:64</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-ink-muted block mb-1">Ports Total</span>
                  <input
                    type="number"
                    min="0"
                    value={nPortsTotal}
                    onChange={(e) => setNPortsTotal(e.target.value)}
                    className="w-full px-2 py-2 border border-line rounded-lg font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-ink-muted block mb-1">Radius (m)</span>
                  <input
                    type="number"
                    min="0"
                    value={nRadius}
                    onChange={(e) => setNRadius(e.target.value)}
                    className="w-full px-2 py-2 border border-line rounded-lg font-mono"
                  />
                </label>
              </div>
            )}

            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">PON Port</span>
                <input
                  value={nPonPort}
                  onChange={(e) => setNPonPort(e.target.value)}
                  placeholder="0/1/4"
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Optical RX (dBm)</span>
                <input
                  type="number"
                  step="0.1"
                  value={nDbm}
                  onChange={(e) => setNDbm(e.target.value)}
                  placeholder="-19.5"
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                />
              </label>
            </div>

            {nType === 'onu' && (
              <div className="grid grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-ink-muted block mb-1">Subscriber PPPoE ID</span>
                  <input
                    value={nSubId}
                    onChange={(e) => setNSubId(e.target.value)}
                    placeholder="pppoe_ram01"
                    className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                  />
                </label>
                <label className="block">
                  <span className="text-ink-muted block mb-1">Phone</span>
                  <input
                    value={nSubPhone}
                    onChange={(e) => setNSubPhone(e.target.value)}
                    placeholder="98XXXXXXXX"
                    className="w-full px-3 py-2 border border-line rounded-lg font-mono"
                  />
                </label>
              </div>
            )}

            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <input
                value={nNotes}
                onChange={(e) => setNNotes(e.target.value)}
                placeholder="Pole ID, landmark, rack slot…"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>

            <p className="font-mono text-[10px] text-ink-subtle">
              GPS: {nodeModalCoords.lat.toFixed(6)}, {nodeModalCoords.lng.toFixed(6)}
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNodeModalCoords(null)}
                className="px-3 py-2 rounded-lg border border-line text-ink-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold"
              >
                {busy ? 'Saving…' : 'Save Node'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Modal: Save Drawn Fiber Cable */}
      {cableModalOpen && (
        <ModalShell title="Save Fiber Cable Route" onClose={() => setCableModalOpen(false)}>
          <form onSubmit={(e) => void handleSaveNewCable(e)} className="space-y-3 text-xs">
            <div className="p-2.5 rounded-lg bg-nominal/10 border border-nominal/30 font-mono text-nominal text-xs tabular-nums">
              {draftPath.length} vertices · Total Length: <strong>{formatDistance(draftLengthM)}</strong>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                <span className="text-ink-muted block mb-1">Cable Code *</span>
                <input
                  required
                  value={cCode}
                  onChange={(e) => setCCode(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg font-mono uppercase"
                />
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Tier</span>
                <select
                  value={cTier}
                  onChange={(e) => {
                    const next = e.target.value as GisCableTier;
                    setCTier(next);
                    setCCores(String(GIS_CABLE_META[next].defaultCores));
                  }}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface"
                >
                  {CABLE_TIER_ORDER.map((t) => (
                    <option key={t} value={t}>
                      {GIS_CABLE_META[t].label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Route Label</span>
              <input
                value={cLabel}
                onChange={(e) => setCLabel(e.target.value)}
                placeholder="POP-01 to Ward-5 Feeder"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="grid grid-cols-3 gap-2">
              <label className="block">
                <span className="text-ink-muted block mb-1">Cores</span>
                <select
                  value={cCores}
                  onChange={(e) => setCCores(e.target.value)}
                  className="w-full px-2 py-2 border border-line rounded-lg bg-surface font-mono"
                >
                  {[1, 2, 4, 6, 8, 12, 24, 48, 72, 96, 144].map((c) => (
                    <option key={c} value={c}>
                      {c}F
                    </option>
                  ))}
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Install</span>
                <select
                  value={cInstall}
                  onChange={(e) => setCInstall(e.target.value as GisCableInstallType)}
                  className="w-full px-2 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="aerial">Aerial</option>
                  <option value="underground">Underground</option>
                  <option value="duct">Duct</option>
                </select>
              </label>
              <label className="block">
                <span className="text-ink-muted block mb-1">Status</span>
                <select
                  value={cStatus}
                  onChange={(e) => setCStatus(e.target.value as GisCableStatus)}
                  className="w-full px-2 py-2 border border-line rounded-lg bg-surface"
                >
                  <option value="active">Active</option>
                  <option value="planned">Planned</option>
                  <option value="degraded">Degraded</option>
                  <option value="cut">Cut</option>
                </select>
              </label>
            </div>
            <label className="block">
              <span className="text-ink-muted block mb-1">Linked Fiber Drum (optional)</span>
              <select
                value={cDrumTag}
                onChange={(e) => setCDrumTag(e.target.value)}
                className="w-full px-3 py-2 border border-line rounded-lg bg-surface font-mono"
              >
                <option value="">None</option>
                {fiberDrums.map((d) => (
                  <option key={d.id} value={d.assetTag}>
                    {d.assetTag} — {d.name} ({d.quantity}m left)
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-ink-muted block mb-1">Notes</span>
              <input
                value={cNotes}
                onChange={(e) => setCNotes(e.target.value)}
                placeholder="Street, pole series, slack loops…"
                className="w-full px-3 py-2 border border-line rounded-lg"
              />
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCableModalOpen(false)}
                className="px-3 py-2 rounded-lg border border-line text-ink-muted"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 rounded-lg bg-nominal text-white font-semibold"
              >
                {busy ? 'Saving…' : 'Save Fiber Route'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Visual JC Box Splicing, Cable Core Map, Topology Tree & Port Connector Studio */}
      {spliceStudio && (
        <JcSpliceModal
          initialTab={spliceStudio.tab}
          jointNode={spliceStudio.joint || null}
          focusedCable={spliceStudio.cable || null}
          nodes={nodes}
          cables={cables}
          splices={splices}
          actor={actor}
          onClose={() => setSpliceStudio(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
};
