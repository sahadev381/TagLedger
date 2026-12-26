import React, {useMemo, useState} from 'react';
import {
  Cable,
  Check,
  GitBranch,
  Link2,
  MinusCircle,
  Plus,
  RadioTower,
  Router,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  createGisCable,
  createGisSplice,
  deleteGisSplice,
  updateGisCable,
  updateGisNode,
  updateGisSplice,
} from '../lib/gisService';
import {
  formatDistance,
  haversineMeters,
  parseCoreAssignments,
  serializeCoreAssignments,
  TIA_598_COLORS,
} from '../lib/gisUtils';
import {
  ActorInfo,
  GIS_NODE_META,
  GIS_SPLICE_STATUS_META,
  GisCableRecord,
  GisCableTier,
  GisInternalSplitter,
  GisNodeRecord,
  GisSpliceEndpointKind,
  GisSpliceRecord,
  GisSpliceStatus,
  ToastMessage,
} from '../types';

export type SpliceStudioTab = 'jc' | 'cable' | 'tree' | 'connect';

interface JcSpliceModalProps {
  initialTab?: SpliceStudioTab;
  jointNode: GisNodeRecord | null;
  focusedCable: GisCableRecord | null;
  nodes: GisNodeRecord[];
  cables: GisCableRecord[];
  splices: GisSpliceRecord[];
  actor: ActorInfo;
  onClose: () => void;
  onToast: (t: Omit<ToastMessage, 'id'>) => void;
}

interface PendingEndpoint {
  side: 'left' | 'right';
  kind: GisSpliceEndpointKind;
  id: string;
  port: number;
  label: string;
}

interface AnchorPos {
  x: number;
  y: number;
}

const SPLICE_STATUS_ORDER: GisSpliceStatus[] = ['used', 'unused', 'spliced', 'unspliced', 'faulty'];

function parseInternalSplitters(raw?: string): GisInternalSplitter[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (s): s is GisInternalSplitter =>
        s && typeof s.id === 'string' && typeof s.label === 'string' && typeof s.ports === 'number'
    );
  } catch {
    return [];
  }
}

function endpointKey(side: 'left' | 'right', kind: GisSpliceEndpointKind, id: string, port: number): string {
  return `${side}:${kind}:${id}:${port}`;
}

export const JcSpliceModal: React.FC<JcSpliceModalProps> = ({
  initialTab = 'jc',
  jointNode,
  focusedCable,
  nodes,
  cables,
  splices,
  actor,
  onClose,
  onToast,
}) => {
  const [tab, setTab] = useState<SpliceStudioTab>(initialTab);
  const [activeStatus, setActiveStatus] = useState<GisSpliceStatus>('used');
  const [wireColorMode, setWireColorMode] = useState<'fiber' | 'status'>('fiber');
  const [pendingStart, setPendingStart] = useState<PendingEndpoint | null>(null);
  const [selectedSpliceId, setSelectedSpliceId] = useState<string | null>(null);
  const [hoverTraceKey, setHoverTraceKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Live JC Box selector (avoids stale snapshot prop after adding internal splitters)
  const [selectedJointId, setSelectedJointId] = useState<string>(jointNode?.id || '');

  // Manual multi-cable attach / quick-create state for JC Box (supports 1, 2, 3+ IN & OUT cables)
  const [manualInCableIds, setManualInCableIds] = useState<string[]>([]);
  const [manualOutCableIds, setManualOutCableIds] = useState<string[]>([]);
  const [detachedCableIds, setDetachedCableIds] = useState<string[]>([]);
  const [pickInCableId, setPickInCableId] = useState('');
  const [pickOutCableId, setPickOutCableId] = useState('');
  const [quickCableSide, setQuickCableSide] = useState<'in' | 'out' | null>(null);
  const [quickCableCode, setQuickCableCode] = useState('');
  const [quickCableCores, setQuickCableCores] = useState<number>(8);
  const [quickCableLabel, setQuickCableLabel] = useState('');
  const [newSplitterRatio, setNewSplitterRatio] = useState<'1:2' | '1:4' | '1:8' | '1:16'>('1:2');

  // Auto-straight splice pair picker
  const [autoInId, setAutoInId] = useState('');
  const [autoOutId, setAutoOutId] = useState('');

  // Cable Core Map tab state
  const [mapCableId, setMapCableId] = useState<string>(focusedCable?.id || cables[0]?.id || '');
  const [coreDraftLabel, setCoreDraftLabel] = useState('');
  const [coreDraftNum, setCoreDraftNum] = useState(1);

  // Connect Equipment tab state (inventory-mapping_b094f2ef.jpg)
  const [connFromId, setConnFromId] = useState<string>(
    focusedCable?.fromNodeId || jointNode?.id || nodes[0]?.id || ''
  );
  const [connToId, setConnToId] = useState<string>(
    focusedCable?.toNodeId || nodes.find((n) => n.id !== (jointNode?.id || ''))?.id || ''
  );
  const [connFromPort, setConnFromPort] = useState<number>(focusedCable?.fromPort || 1);
  const [connToPort, setConnToPort] = useState<number>(focusedCable?.toPort || 1);
  const [connCores, setConnCores] = useState<number>(focusedCable?.coreCount || 8);
  const [connTier, setConnTier] = useState<GisCableTier>(focusedCable?.tier || 'distribution');
  const [connLossDb, setConnLossDb] = useState<string>('0.05');

  const nodesById = useMemo(() => {
    const rec: Record<string, GisNodeRecord> = {};
    for (const n of nodes) rec[n.id] = n;
    return rec;
  }, [nodes]);

  const cablesById = useMemo(() => {
    const rec: Record<string, GisCableRecord> = {};
    for (const c of cables) rec[c.id] = c;
    return rec;
  }, [cables]);

  // Always resolve the freshest live node object from Firestore state
  const activeJoint = useMemo(() => {
    if (selectedJointId && nodesById[selectedJointId]) return nodesById[selectedJointId];
    if (jointNode?.id && nodesById[jointNode.id]) return nodesById[jointNode.id];
    if (focusedCable?.toNodeId && nodesById[focusedCable.toNodeId]) return nodesById[focusedCable.toNodeId];
    return nodes.find((n) => n.nodeType === 'joint' || n.nodeType === 'fat' || n.nodeType === 'fdc') || nodes[0] || null;
  }, [selectedJointId, jointNode, focusedCable, nodesById, nodes]);

  const internalSplitters = useMemo(
    () => parseInternalSplitters(activeJoint?.internalSplitters),
    [activeJoint?.internalSplitters]
  );

  const splittersById = useMemo(() => {
    const rec: Record<string, GisInternalSplitter> = {};
    for (const sp of internalSplitters) rec[sp.id] = sp;
    return rec;
  }, [internalSplitters]);

  // Automatically detect ALL incoming & outgoing cables touching this JC Box (supports 1, 2, 3+ fibers each side)
  const {inCables, outCables} = useMemo(() => {
    if (!activeJoint) return {inCables: [] as GisCableRecord[], outCables: [] as GisCableRecord[]};
    const incoming: GisCableRecord[] = [];
    const outgoing: GisCableRecord[] = [];
    const seenIn = new Set<string>();
    const seenOut = new Set<string>();
    const detached = new Set(detachedCableIds);

    const pushIn = (c: GisCableRecord) => {
      if (seenIn.has(c.id)) return;
      seenIn.add(c.id);
      incoming.push(c);
    };
    const pushOut = (c: GisCableRecord) => {
      if (seenOut.has(c.id)) return;
      seenOut.add(c.id);
      outgoing.push(c);
    };

    for (const c of cables) {
      if (detached.has(c.id)) continue;
      if (c.toNodeId === activeJoint.id) {
        pushIn(c);
        continue;
      }
      if (c.fromNodeId === activeJoint.id) {
        pushOut(c);
        continue;
      }
      // Proximity fallback (within 25m of joint coordinates)
      if (c.path.length >= 2) {
        const dStart = haversineMeters(c.path[0], {lat: activeJoint.lat, lng: activeJoint.lng});
        const dEnd = haversineMeters(c.path[c.path.length - 1], {lat: activeJoint.lat, lng: activeJoint.lng});
        if (dEnd <= 25 && dEnd <= dStart) pushIn(c);
        else if (dStart <= 25) pushOut(c);
      }
    }
    for (const id of manualInCableIds) {
      const m = cablesById[id];
      if (m && !seenOut.has(m.id)) pushIn(m);
    }
    for (const id of manualOutCableIds) {
      const m = cablesById[id];
      if (m && !seenIn.has(m.id)) pushOut(m);
    }
    return {inCables: incoming, outCables: outgoing};
  }, [activeJoint, cables, cablesById, manualInCableIds, manualOutCableIds, detachedCableIds]);

  const jointSplices = useMemo(
    () => (activeJoint ? splices.filter((s) => s.jointNodeId === activeJoint.id) : []),
    [activeJoint, splices]
  );

  // Full end-to-end trace highlighting across cables and internal splitters
  const tracedSpliceIds = useMemo(() => {
    const set = new Set<string>();
    const seedKey = hoverTraceKey || (selectedSpliceId ? `splice:${selectedSpliceId}` : null);
    if (!seedKey) return set;

    const visitedNodes = new Set<string>();
    const queueSpliceIds: string[] = [];

    if (seedKey.startsWith('splice:')) {
      const sid = seedKey.slice(7);
      if (sid) {
        set.add(sid);
        queueSpliceIds.push(sid);
      }
    } else {
      for (const sp of jointSplices) {
        const lk = endpointKey('left', sp.fromKind, sp.fromId, sp.fromPort);
        const rk = endpointKey('right', sp.toKind, sp.toId, sp.toPort);
        if (lk === seedKey || rk === seedKey) {
          set.add(sp.id);
          queueSpliceIds.push(sp.id);
        }
      }
    }

    // BFS across internal splitters so hovering IN:C6 highlights IN:C6 -> Splitter IN -> Splitter P1/P2 -> OUT:C1
    while (queueSpliceIds.length > 0) {
      const sid = queueSpliceIds.shift()!;
      const sp = jointSplices.find((x) => x.id === sid);
      if (!sp) continue;

      if (sp.toKind === 'splitter' && !visitedNodes.has(`sp:${sp.toId}:out`)) {
        visitedNodes.add(`sp:${sp.toId}:out`);
        for (const next of jointSplices) {
          if (next.fromKind === 'splitter' && next.fromId === sp.toId && !set.has(next.id)) {
            set.add(next.id);
            queueSpliceIds.push(next.id);
          }
        }
      }
      if (sp.fromKind === 'splitter' && !visitedNodes.has(`sp:${sp.fromId}:in`)) {
        visitedNodes.add(`sp:${sp.fromId}:in`);
        for (const prev of jointSplices) {
          if (prev.toKind === 'splitter' && prev.toId === sp.fromId && !set.has(prev.id)) {
            set.add(prev.id);
            queueSpliceIds.push(prev.id);
          }
        }
      }
    }
    return set;
  }, [hoverTraceKey, selectedSpliceId, jointSplices]);

  const selectedSplice = selectedSpliceId ? jointSplices.find((s) => s.id === selectedSpliceId) || null : null;

  // --- SVG Layout Geometry for JC Box Core Splicing Canvas (multi-IN / multi-OUT + internal splitters) ---
  const diagramLayout = useMemo(() => {
    const ROW_H = 30;
    const CABLE_GAP = 32;
    const TOP_PAD = 48;
    const MAX_CORES_SHOW = 24;

    const W = 1120;
    const X_LEFT_EQ = 14;
    const X_LEFT_SHEATH = 160;
    const X_LEFT_CORE = 224;
    const X_CENTER_LEFT = 352;
    const X_CENTER_RIGHT = 768;
    const X_RIGHT_CORE = 896;
    const X_RIGHT_SHEATH = 958;
    const X_RIGHT_EQ = 998;

    const anchors: Record<string, AnchorPos> = {};

    // Incoming cables on left (IN 1, IN 2, IN 3...)
    const leftBlocks: {
      cable: GisCableRecord;
      index: number;
      y: number;
      h: number;
      cores: number;
      fromNode: GisNodeRecord | null;
    }[] = [];
    let curY = TOP_PAD;
    inCables.forEach((c, idx) => {
      const cores = Math.min(MAX_CORES_SHOW, Math.max(2, c.coreCount));
      const h = cores * ROW_H + 18;
      leftBlocks.push({
        cable: c,
        index: idx + 1,
        y: curY,
        h,
        cores,
        fromNode: c.fromNodeId ? nodesById[c.fromNodeId] || null : null,
      });
      for (let i = 1; i <= cores; i++) {
        const py = curY + 9 + (i - 0.5) * ROW_H;
        anchors[endpointKey('left', 'cable', c.id, i)] = {x: X_CENTER_LEFT, y: py};
      }
      curY += h + CABLE_GAP;
    });
    const leftEnd = curY;

    // Outgoing cables on right (OUT 1, OUT 2, OUT 3...)
    const rightBlocks: {
      cable: GisCableRecord;
      index: number;
      y: number;
      h: number;
      cores: number;
      toNode: GisNodeRecord | null;
    }[] = [];
    curY = TOP_PAD;
    outCables.forEach((c, idx) => {
      const cores = Math.min(MAX_CORES_SHOW, Math.max(2, c.coreCount));
      const h = cores * ROW_H + 18;
      rightBlocks.push({
        cable: c,
        index: idx + 1,
        y: curY,
        h,
        cores,
        toNode: c.toNodeId ? nodesById[c.toNodeId] || null : null,
      });
      for (let i = 1; i <= cores; i++) {
        const py = curY + 9 + (i - 0.5) * ROW_H;
        anchors[endpointKey('right', 'cable', c.id, i)] = {x: X_CENTER_RIGHT, y: py};
      }
      curY += h + CABLE_GAP;
    });
    const rightEnd = curY;

    // Internal PLC Splitters inside the center JC Box tray
    // Matches reference image: tucked neatly near bottom of the center white tray aligned with extra OUT drop cables
    const splitterBlocks: {splitter: GisInternalSplitter; x: number; y: number; w: number; h: number}[] = [];
    const spW = 122;
    const spX = (X_CENTER_LEFT + X_CENTER_RIGHT) / 2 - spW / 2;
    const splitterHeights = internalSplitters.map((sp) => {
      const ports = Math.min(16, Math.max(2, sp.ports));
      return Math.max(76, ports * 24 + 26);
    });
    const totalSpH = splitterHeights.reduce((a, b) => a + b, 0) + Math.max(0, internalSplitters.length - 1) * 20;
    const maxSideEnd = Math.max(leftEnd, rightEnd);
    let spY =
      internalSplitters.length > 0 && rightEnd > leftEnd + 50
        ? Math.max(leftEnd - 12, rightEnd - totalSpH - 22)
        : Math.max(TOP_PAD + 12, maxSideEnd - 14);
    if (leftBlocks.length === 0 && rightBlocks.length === 0) spY = TOP_PAD + 24;

    internalSplitters.forEach((sp, sIdx) => {
      const ports = Math.min(16, Math.max(2, sp.ports));
      const h = splitterHeights[sIdx];
      splitterBlocks.push({splitter: sp, x: spX, y: spY, w: spW, h});
      // Input 1 anchor on left edge (destination for incoming fiber core)
      anchors[endpointKey('right', 'splitter', sp.id, 1)] = {x: spX, y: spY + h / 2};
      // Output ports on right edge (source for outgoing fiber cores)
      for (let p = 1; p <= ports; p++) {
        const py = spY + 13 + (p - 0.5) * ((h - 26) / ports);
        anchors[endpointKey('left', 'splitter', sp.id, p)] = {x: spX + spW, y: py};
      }
      spY += h + 20;
    });

    const totalH = Math.max(380, leftEnd + 26, rightEnd + 26, spY + 34);

    return {
      W,
      totalH,
      ROW_H,
      X_LEFT_EQ,
      X_LEFT_SHEATH,
      X_LEFT_CORE,
      X_CENTER_LEFT,
      X_CENTER_RIGHT,
      X_RIGHT_CORE,
      X_RIGHT_SHEATH,
      X_RIGHT_EQ,
      spX,
      spW,
      leftBlocks,
      rightBlocks,
      splitterBlocks,
      anchors,
    };
  }, [inCables, outCables, internalSplitters, nodesById]);

  const resolveEndpointAnchor = (side: 'left' | 'right', kind: GisSpliceEndpointKind, id: string, port: number) => {
    return diagramLayout.anchors[endpointKey(side, kind, id, port)] || null;
  };

  // Precompute staggered orthogonal routing lanes so cross-connection wires never stack on top of each other
  const routedWires = useMemo(() => {
    interface WireItem {
      splice: GisSpliceRecord;
      p1: AnchorPos;
      p2: AnchorPos;
      isStraight: boolean;
      isCrossConnect: boolean;
      routeKind: 'straight' | 'cross' | 'to_splitter' | 'from_splitter';
      laneX: number;
      midY: number;
      pathD: string;
      fiberHex: string;
      fiberName: string;
      fiberDarkText: boolean;
      fromLabel: string;
      toLabel: string;
      fromCableIndex: number;
      toCableIndex: number;
    }

    const raw: Omit<WireItem, 'laneX' | 'pathD'>[] = [];
    for (const sp of jointSplices) {
      const p1 = resolveEndpointAnchor('left', sp.fromKind, sp.fromId, sp.fromPort);
      const p2 = resolveEndpointAnchor('right', sp.toKind, sp.toId, sp.toPort);
      if (!p1 || !p2) continue;

      const fromCableIdx = inCables.findIndex((c) => c.id === sp.fromId) + 1;
      const toCableIdx = outCables.findIndex((c) => c.id === sp.toId) + 1;
      const srcColor = TIA_598_COLORS[(Math.max(1, sp.fromPort) - 1) % 12];
      const dstColor = TIA_598_COLORS[(Math.max(1, sp.toPort) - 1) % 12];

      const isStraight =
        sp.fromKind === 'cable' &&
        sp.toKind === 'cable' &&
        Math.abs(p1.y - p2.y) <= 2 &&
        sp.fromPort === sp.toPort &&
        fromCableIdx === toCableIdx;

      const routeKind: WireItem['routeKind'] =
        sp.toKind === 'splitter'
          ? 'to_splitter'
          : sp.fromKind === 'splitter'
            ? 'from_splitter'
            : isStraight
              ? 'straight'
              : 'cross';

      const fromCable = sp.fromKind === 'cable' ? cablesById[sp.fromId] : null;
      const toCable = sp.toKind === 'cable' ? cablesById[sp.toId] : null;
      const fromSp = sp.fromKind === 'splitter' ? splittersById[sp.fromId] : null;
      const toSp = sp.toKind === 'splitter' ? splittersById[sp.toId] : null;

      raw.push({
        splice: sp,
        p1,
        p2,
        isStraight,
        isCrossConnect: routeKind === 'cross',
        routeKind,
        midY: (p1.y + p2.y) / 2,
        fiberHex: sp.fromKind === 'splitter' ? dstColor.hex : srcColor.hex,
        fiberName: sp.fromKind === 'splitter' ? dstColor.name : srcColor.name,
        fiberDarkText: Boolean(sp.fromKind === 'splitter' ? dstColor.textDark : srcColor.textDark),
        fromLabel: fromCable
          ? `IN ${fromCableIdx || '?'} · ${fromCable.code} C${sp.fromPort}`
          : `${fromSp?.label || 'Splitter'} P${sp.fromPort}`,
        toLabel: toCable
          ? `OUT ${toCableIdx || '?'} · ${toCable.code} C${sp.toPort}`
          : `${toSp?.label || 'Splitter'} IN ${sp.toPort}`,
        fromCableIndex: fromCableIdx,
        toCableIndex: toCableIdx,
      });
    }

    // Group non-straight wires into 3 separate lane bands so wires stay clean and legible
    const hasSplitters = diagramLayout.splitterBlocks.length > 0;
    const crossBandStart = diagramLayout.X_CENTER_LEFT + 34;
    const crossBandEnd = hasSplitters
      ? diagramLayout.spX - 46
      : diagramLayout.X_CENTER_RIGHT - 34;
    const toSpBandStart = hasSplitters ? diagramLayout.X_CENTER_LEFT + 28 : crossBandStart;
    const toSpBandEnd = hasSplitters ? diagramLayout.spX - 42 : crossBandEnd;
    const fromSpBandStart = hasSplitters ? diagramLayout.spX + diagramLayout.spW + 36 : crossBandStart;
    const fromSpBandEnd = diagramLayout.X_CENTER_RIGHT - 28;

    const assignLanes = (
      items: typeof raw,
      startX: number,
      endX: number
    ): Record<string, number> => {
      const map: Record<string, number> = {};
      if (items.length === 0) return map;
      const sorted = [...items].sort((a, b) => a.p1.y - b.p1.y || a.p2.y - b.p2.y);
      const span = Math.max(24, endX - startX);
      const count = sorted.length;
      sorted.forEach((item, idx) => {
        if (count === 1) map[item.splice.id] = (startX + endX) / 2;
        else map[item.splice.id] = startX + (span * idx) / (count - 1);
      });
      return map;
    };

    const crossItems = raw.filter((r) => r.routeKind === 'cross');
    const toSpItems = raw.filter((r) => r.routeKind === 'to_splitter');
    const fromSpItems = raw.filter((r) => r.routeKind === 'from_splitter');

    // If no splitters, give cross-connects the full center width; with splitters, route cable-to-cable around right lane if going lower
    const crossFullStart = diagramLayout.X_CENTER_LEFT + 38;
    const crossFullEnd = diagramLayout.X_CENTER_RIGHT - 38;
    const crossLanes = assignLanes(
      crossItems,
      hasSplitters ? diagramLayout.spX + diagramLayout.spW + 46 : crossFullStart,
      hasSplitters ? diagramLayout.X_CENTER_RIGHT - 30 : crossFullEnd
    );
    const toSpLanes = assignLanes(toSpItems, toSpBandStart, Math.max(toSpBandStart + 22, toSpBandEnd));
    const fromSpLanes = assignLanes(fromSpItems, fromSpBandStart, Math.max(fromSpBandStart + 22, fromSpBandEnd));

    return raw.map((r): WireItem => {
      const laneX =
        r.routeKind === 'straight'
          ? (r.p1.x + r.p2.x) / 2
          : r.routeKind === 'to_splitter'
            ? toSpLanes[r.splice.id] ?? (r.p1.x + r.p2.x) / 2
            : r.routeKind === 'from_splitter'
              ? fromSpLanes[r.splice.id] ?? (r.p1.x + r.p2.x) / 2
              : crossLanes[r.splice.id] ?? Math.max(crossBandStart, Math.min(crossBandEnd, (r.p1.x + r.p2.x) / 2));

      const pathD = r.isStraight
        ? `M ${r.p1.x} ${r.p1.y} L ${r.p2.x} ${r.p2.y}`
        : `M ${r.p1.x} ${r.p1.y} L ${laneX} ${r.p1.y} L ${laneX} ${r.p2.y} L ${r.p2.x} ${r.p2.y}`;

      return {
        ...r,
        laneX,
        pathD,
      };
    });
  }, [jointSplices, diagramLayout, inCables, outCables, cablesById, splittersById]);

  const spliceStats = useMemo(() => {
    const straight = routedWires.filter((w) => w.routeKind === 'straight').length;
    const cross = routedWires.filter((w) => w.routeKind === 'cross').length;
    const splitterLinks = routedWires.filter(
      (w) => w.routeKind === 'to_splitter' || w.routeKind === 'from_splitter'
    ).length;
    return {straight, cross, splitterLinks};
  }, [routedWires]);

  // Attach an existing GIS cable permanently as IN or OUT of this JC Box
  const handleAttachExistingCable = async (side: 'in' | 'out', cableId: string) => {
    if (!activeJoint || !cableId) return;
    setDetachedCableIds((prev) => prev.filter((id) => id !== cableId));
    if (side === 'in') {
      setManualInCableIds((prev) => (prev.includes(cableId) ? prev : [...prev, cableId]));
      setManualOutCableIds((prev) => prev.filter((id) => id !== cableId));
      setPickInCableId('');
    } else {
      setManualOutCableIds((prev) => (prev.includes(cableId) ? prev : [...prev, cableId]));
      setManualInCableIds((prev) => prev.filter((id) => id !== cableId));
      setPickOutCableId('');
    }
    try {
      await updateGisCable(
        cableId,
        side === 'in' ? {toNodeId: activeJoint.id} : {fromNodeId: activeJoint.id}
      );
      const c = cablesById[cableId];
      onToast({
        tone: 'success',
        title: `Linked ${c?.code || 'cable'} as ${side === 'in' ? 'IN' : 'OUT'} fiber on ${activeJoint.code}`,
      });
    } catch {
      onToast({tone: 'warning', title: 'Attached locally in tray (could not update route link)'});
    }
  };

  const handleDetachCable = async (side: 'in' | 'out', cableId: string) => {
    if (!activeJoint) return;
    setDetachedCableIds((prev) => (prev.includes(cableId) ? prev : [...prev, cableId]));
    setManualInCableIds((prev) => prev.filter((id) => id !== cableId));
    setManualOutCableIds((prev) => prev.filter((id) => id !== cableId));
    try {
      await updateGisCable(cableId, side === 'in' ? {toNodeId: ''} : {fromNodeId: ''});
      onToast({tone: 'info', title: `Detached ${cablesById[cableId]?.code || 'cable'} from ${activeJoint.code}`});
    } catch {
      onToast({tone: 'info', title: 'Hidden from tray'});
    }
  };

  const handleQuickCreateCable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeJoint || !quickCableSide) return;
    const side = quickCableSide;
    const count = (side === 'in' ? inCables.length : outCables.length) + 1;
    const code = (quickCableCode.trim() || `${side.toUpperCase()}-${activeJoint.code}-${count}`).toUpperCase();
    const latOffset = side === 'in' ? -0.0005 : 0.0005 * count;
    const lngOffset = side === 'in' ? -0.0005 * count : 0.0005;
    setBusy(true);
    try {
      const newId = await createGisCable(
        {
          code,
          label: quickCableLabel.trim() || `${side === 'in' ? 'Incoming' : 'Outgoing'} ${quickCableCores}F (${activeJoint.code})`,
          tier: quickCableCores <= 2 ? 'drop' : quickCableCores <= 8 ? 'distribution' : 'feeder',
          installType: 'aerial',
          coreCount: quickCableCores,
          lengthMeters: 120,
          status: 'active',
          path:
            side === 'in'
              ? [
                  {lat: Number((activeJoint.lat + latOffset).toFixed(6)), lng: Number((activeJoint.lng + lngOffset).toFixed(6))},
                  {lat: activeJoint.lat, lng: activeJoint.lng},
                ]
              : [
                  {lat: activeJoint.lat, lng: activeJoint.lng},
                  {lat: Number((activeJoint.lat + latOffset).toFixed(6)), lng: Number((activeJoint.lng + lngOffset).toFixed(6))},
                ],
          fromNodeId: side === 'out' ? activeJoint.id : undefined,
          toNodeId: side === 'in' ? activeJoint.id : undefined,
          notes: `Added from JC Box ${activeJoint.code}`,
        },
        actor
      );
      setDetachedCableIds((prev) => prev.filter((id) => id !== newId));
      setQuickCableSide(null);
      setQuickCableCode('');
      setQuickCableLabel('');
      onToast({tone: 'success', title: `Added ${side.toUpperCase()} Fiber ${code} (${quickCableCores}F)`});
    } catch {
      onToast({tone: 'error', title: 'Could not create fiber cable'});
    } finally {
      setBusy(false);
    }
  };

  const handlePortClick = async (ep: PendingEndpoint) => {
    if (!activeJoint) return;
    if (!pendingStart) {
      setPendingStart(ep);
      return;
    }
    // Clicking same endpoint cancels
    if (
      pendingStart.kind === ep.kind &&
      pendingStart.id === ep.id &&
      pendingStart.port === ep.port &&
      pendingStart.side === ep.side
    ) {
      setPendingStart(null);
      return;
    }
    // Ensure we always connect a 'left' source -> 'right' destination
    let src = pendingStart;
    let dst = ep;
    if (src.side === 'right' && dst.side === 'left') {
      src = ep;
      dst = pendingStart;
    } else if (src.side === dst.side) {
      // Allow re-picking on the same side smoothly
      setPendingStart(ep);
      return;
    }

    setBusy(true);
    try {
      await createGisSplice(
        {
          jointNodeId: activeJoint.id,
          fromKind: src.kind,
          fromId: src.id,
          fromPort: src.port,
          toKind: dst.kind,
          toId: dst.id,
          toPort: dst.port,
          status: activeStatus,
          lossDb: connLossDb ? Number(connLossDb) : 0.05,
          label: `${src.label} → ${dst.label}`,
        },
        actor
      );
      setPendingStart(null);
      onToast({tone: 'success', title: `Spliced ${src.label} → ${dst.label}`});
    } catch {
      onToast({tone: 'error', title: 'Could not save splice connection'});
    } finally {
      setBusy(false);
    }
  };

  const handleAddInternalSplitter = async () => {
    if (!activeJoint) return;
    const ports = Number(newSplitterRatio.split(':')[1]) || 2;
    const next: GisInternalSplitter[] = [
      ...internalSplitters,
      {
        id: `sp_${Date.now().toString(36)}`,
        label: `Splitter ${newSplitterRatio}`,
        ratio: newSplitterRatio,
        ports,
      },
    ];
    setBusy(true);
    try {
      await updateGisNode(activeJoint.id, {internalSplitters: JSON.stringify(next)});
      onToast({tone: 'success', title: `Added ${newSplitterRatio} PLC Splitter inside ${activeJoint.code}`});
    } catch {
      onToast({tone: 'error', title: 'Failed to add internal splitter'});
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveInternalSplitter = async (spId: string) => {
    if (!activeJoint) return;
    const next = internalSplitters.filter((s) => s.id !== spId);
    setBusy(true);
    try {
      await updateGisNode(activeJoint.id, {internalSplitters: JSON.stringify(next)});
      const linked = jointSplices.filter(
        (s) => (s.fromKind === 'splitter' && s.fromId === spId) || (s.toKind === 'splitter' && s.toId === spId)
      );
      for (const s of linked) await deleteGisSplice(s.id);
      onToast({tone: 'info', title: 'Removed internal splitter'});
    } finally {
      setBusy(false);
    }
  };

  const handleAutoStraightSplice = async () => {
    if (!activeJoint || inCables.length === 0 || outCables.length === 0) return;
    const inC = inCables.find((c) => c.id === autoInId) || inCables[0];
    const outC = outCables.find((c) => c.id === autoOutId) || outCables[0];
    const count = Math.min(inC.coreCount, outC.coreCount, 24);
    setBusy(true);
    try {
      let created = 0;
      for (let i = 1; i <= count; i++) {
        const exists = jointSplices.some(
          (s) =>
            s.fromKind === 'cable' &&
            s.fromId === inC.id &&
            s.fromPort === i &&
            s.toKind === 'cable' &&
            s.toId === outC.id &&
            s.toPort === i
        );
        if (exists) continue;
        const cName = TIA_598_COLORS[(i - 1) % 12].name;
        await createGisSplice(
          {
            jointNodeId: activeJoint.id,
            fromKind: 'cable',
            fromId: inC.id,
            fromPort: i,
            toKind: 'cable',
            toId: outC.id,
            toPort: i,
            status: 'spliced',
            lossDb: 0.04,
            label: `${inC.code}:C${i}(${cName}) → ${outC.code}:C${i}(${cName})`,
          },
          actor
        );
        created++;
      }
      onToast({tone: 'success', title: `Straight-spliced ${created} core(s): ${inC.code} → ${outC.code}`});
    } finally {
      setBusy(false);
    }
  };

  // --- Cable Core Map active cable ---
  const activeMapCable = useMemo(
    () => cables.find((c) => c.id === mapCableId) || focusedCable || cables[0] || null,
    [cables, mapCableId, focusedCable]
  );

  // --- Topology Tree Data (bh_c3e91875.jpg style) ---
  const topologyTree = useMemo(() => {
    const startNode = activeJoint || nodes[0] || null;
    if (!startNode) return null;
    // Walk up to root POP/OLT ancestor
    let root = startNode;
    const seen = new Set<string>([root.id]);
    while (root.parentNodeId && nodesById[root.parentNodeId] && !seen.has(root.parentNodeId)) {
      root = nodesById[root.parentNodeId];
      seen.add(root.id);
    }
    const childrenByParent: Record<string, GisNodeRecord[]> = {};
    for (const n of nodes) {
      if (!n.parentNodeId) continue;
      if (!childrenByParent[n.parentNodeId]) childrenByParent[n.parentNodeId] = [];
      childrenByParent[n.parentNodeId].push(n);
    }
    // BFS lay out tree levels
    const levels: GisNodeRecord[][] = [];
    const queue: {node: GisNodeRecord; depth: number}[] = [{node: root, depth: 0}];
    const visited = new Set<string>([root.id]);
    while (queue.length > 0) {
      const {node, depth} = queue.shift()!;
      if (depth > 4) continue;
      if (!levels[depth]) levels[depth] = [];
      levels[depth].push(node);
      for (const ch of childrenByParent[node.id] || []) {
        if (!visited.has(ch.id)) {
          visited.add(ch.id);
          queue.push({node: ch, depth: depth + 1});
        }
      }
    }
    const treeIds = visited;
    const treeCables = cables.filter(
      (c) => (c.fromNodeId && treeIds.has(c.fromNodeId)) || (c.toNodeId && treeIds.has(c.toNodeId))
    );
    return {root, levels, childrenByParent, treeCables};
  }, [activeJoint, nodes, nodesById, cables]);

  // --- Connect Equipment handler (inventory-mapping_b094f2ef.jpg) ---
  const handleConnectEquipment = async (e: React.FormEvent) => {
    e.preventDefault();
    const fromN = nodesById[connFromId];
    const toN = nodesById[connToId];
    if (!fromN || !toN || fromN.id === toN.id) {
      onToast({tone: 'warning', title: 'Select two different nodes to connect'});
      return;
    }
    setBusy(true);
    try {
      const lengthMeters = Math.max(
        1,
        Math.round(haversineMeters({lat: fromN.lat, lng: fromN.lng}, {lat: toN.lat, lng: toN.lng}))
      );
      if (focusedCable && focusedCable.fromNodeId === fromN.id && focusedCable.toNodeId === toN.id) {
        await updateGisCable(focusedCable.id, {
          fromPort: connFromPort,
          toPort: connToPort,
          coreCount: connCores,
          tier: connTier,
        });
        onToast({tone: 'success', title: `Updated ${focusedCable.code} port mapping`});
      } else {
        const seq = cables.length + 1;
        const newId = await createGisCable(
          {
            code: `FBR-${String(seq).padStart(2, '0')}`,
            label: `${fromN.code} → ${toN.code}`,
            tier: connTier,
            installType: 'aerial',
            coreCount: connCores,
            lengthMeters,
            status: 'active',
            path: [
              {lat: fromN.lat, lng: fromN.lng},
              {lat: toN.lat, lng: toN.lng},
            ],
            fromNodeId: fromN.id,
            toNodeId: toN.id,
            fromPort: connFromPort,
            toPort: connToPort,
            notes: `Port ${connFromPort} → Port ${connToPort}`,
          },
          actor
        );
        setMapCableId(newId);
        onToast({tone: 'success', title: `Connected ${fromN.code}:P${connFromPort} → ${toN.code}:P${connToPort}`});
      }
      setTab('cable');
    } catch {
      onToast({tone: 'error', title: 'Failed to connect equipment'});
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-ink/55 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4">
      <div className="bg-surface border border-line rounded-2xl shadow-2xl w-full max-w-[1280px] max-h-[94vh] flex flex-col overflow-hidden">
        {/* Top Header */}
        <div className="px-4 sm:px-5 py-3 border-b border-line flex flex-wrap items-center justify-between gap-2 bg-surface">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
                <GitBranch className="w-4 h-4 text-[#7C3AED]" />
                {tab === 'jc' && activeJoint
                  ? `JC BOX — ${activeJoint.code}`
                  : tab === 'cable' && activeMapCable
                    ? `Fiber Optic Cable — ${activeMapCable.code} (${activeMapCable.coreCount} Core)`
                    : tab === 'tree' && topologyTree
                      ? `Topology Tree — ${topologyTree.root.code}`
                      : 'Connect Equipment & Port Mapping'}
              </h2>
              {tab === 'jc' && nodes.length > 1 && (
                <select
                  value={activeJoint?.id || ''}
                  onChange={(e) => {
                    setSelectedJointId(e.target.value);
                    setManualInCableIds([]);
                    setManualOutCableIds([]);
                    setDetachedCableIds([]);
                    setPendingStart(null);
                    setSelectedSpliceId(null);
                  }}
                  className="px-2 py-1 rounded-md border border-line bg-surface-subtle font-mono text-[11px] text-ink"
                  title="Switch JC Box / FAT / FDC"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} ({GIS_NODE_META[n.nodeType].short})
                    </option>
                  ))}
                </select>
              )}
            </div>
            {tab === 'jc' && activeJoint && (
              <p className="text-[11px] text-ink-muted font-mono mt-0.5 tabular-nums flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span>
                  IN Fibers: <strong className="text-ink">{inCables.length}</strong>
                </span>
                <span>
                  OUT Fibers: <strong className="text-ink">{outCables.length}</strong>
                </span>
                <span>
                  Splitters in Box: <strong className="text-[#EA580C]">{internalSplitters.length}</strong>
                </span>
                <span>
                  Straight: <strong className="text-nominal">{spliceStats.straight}</strong>
                </span>
                <span>
                  Cross-Connects: <strong className="text-[#7C3AED]">{spliceStats.cross}</strong>
                </span>
                <span>
                  Total Splices: <strong className="text-accent">{jointSplices.length}</strong>
                </span>
              </p>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            {(
              [
                {id: 'jc', label: 'JC Box Splicing', icon: GitBranch},
                {id: 'cable', label: 'Cable Core Map', icon: Cable},
                {id: 'tree', label: 'Topology Tree', icon: RadioTower},
                {id: 'connect', label: 'Connect Ports', icon: Link2},
              ] as {id: SpliceStudioTab; label: string; icon: typeof Cable}[]
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setPendingStart(null);
                    setTab(t.id);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1.5 min-h-[34px] text-xs font-medium rounded-lg border transition-colors ${
                    tab === t.id
                      ? 'bg-ink text-white border-ink'
                      : 'bg-surface-subtle border-line text-ink-muted hover:text-ink'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-lg text-ink-subtle hover:text-ink hover:bg-surface-subtle"
              title="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-auto p-4 sm:p-5 bg-canvas">
          {/* ========= TAB 1: INTERACTIVE JC BOX CORE-TO-CORE SPLICING (Splicing-Details style) ========= */}
          {tab === 'jc' && (
            <div className="space-y-3">
              {/* Row 1: Wire Color Mode + Status Legend + Internal Splitter & Straight 1->1 */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-line rounded-xl px-3 py-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="inline-flex rounded-lg border border-line overflow-hidden mr-1.5">
                    <button
                      type="button"
                      onClick={() => setWireColorMode('fiber')}
                      className={`px-2 py-1 text-[10px] font-semibold transition-colors ${
                        wireColorMode === 'fiber' ? 'bg-ink text-white' : 'bg-surface text-ink-muted hover:text-ink'
                      }`}
                      title="Draw wires using real TIA-598 fiber colors (Blue, Orange, Green...)"
                    >
                      Fiber Color
                    </button>
                    <button
                      type="button"
                      onClick={() => setWireColorMode('status')}
                      className={`px-2 py-1 text-[10px] font-semibold transition-colors ${
                        wireColorMode === 'status' ? 'bg-ink text-white' : 'bg-surface text-ink-muted hover:text-ink'
                      }`}
                      title="Draw wires using status colors (Used/Unused/Spliced/Faulty)"
                    >
                      Status Color
                    </button>
                  </div>

                  <span className="text-[10px] font-medium text-ink-subtle">New Wire Status:</span>
                  {SPLICE_STATUS_ORDER.map((st) => {
                    const meta = GIS_SPLICE_STATUS_META[st];
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setActiveStatus(st)}
                        className={`inline-flex items-center gap-1 px-1.5 py-1 rounded-md border text-[10px] font-semibold transition-colors ${
                          activeStatus === st
                            ? 'bg-surface border-ink text-ink shadow-xs'
                            : 'border-transparent text-ink-muted hover:bg-surface-subtle'
                        }`}
                      >
                        <span className={`w-2 h-2 rounded-full ${meta.dotClass}`} />
                        {meta.label}
                      </button>
                    );
                  })}
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <select
                    value={newSplitterRatio}
                    onChange={(e) => setNewSplitterRatio(e.target.value as '1:2' | '1:4' | '1:8' | '1:16')}
                    className="px-2 py-1 rounded border border-line bg-surface text-[11px] font-mono"
                  >
                    <option value="1:2">PLC 1:2</option>
                    <option value="1:4">PLC 1:4</option>
                    <option value="1:8">PLC 1:8</option>
                    <option value="1:16">PLC 1:16</option>
                  </select>
                  <button
                    type="button"
                    disabled={busy || !activeJoint}
                    onClick={() => void handleAddInternalSplitter()}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EA580C] text-white text-[11px] font-semibold hover:opacity-90"
                  >
                    <Plus className="w-3 h-3" /> Splitter
                  </button>
                </div>
              </div>

              {/* Row 2: Multi-Fiber IN (1, 2, 3+) & OUT (1, 2, 3+) Cable Manager */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 text-[11px]">
                {/* INCOMING FIBERS */}
                <div className="bg-surface border border-line rounded-xl p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-ink">
                      IN Fibers ({inCables.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={pickInCableId}
                        onChange={(e) => {
                          if (e.target.value) void handleAttachExistingCable('in', e.target.value);
                        }}
                        className="px-2 py-1 rounded border border-line bg-surface-subtle font-mono text-[10px] text-ink max-w-[175px]"
                      >
                        <option value="">+ Attach Existing IN…</option>
                        {cables
                          .filter((c) => !inCables.some((x) => x.id === c.id) && !outCables.some((x) => x.id === c.id))
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} ({c.coreCount}F)
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCableSide('in');
                          setQuickCableCores(8);
                          setQuickCableCode('');
                          setQuickCableLabel('');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-accent/10 text-accent font-semibold hover:bg-accent/15"
                      >
                        <Plus className="w-3 h-3" /> New IN
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {inCables.length === 0 ? (
                      <span className="text-ink-subtle text-[10px]">No incoming fiber yet — attach or click + New IN.</span>
                    ) : (
                      inCables.map((c, idx) => (
                        <span
                          key={c.id}
                          className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full bg-blue-50 border border-blue-200 text-blue-900 font-mono text-[10px] font-semibold"
                        >
                          IN {idx + 1}: {c.code} ({c.coreCount}F)
                          <button
                            type="button"
                            onClick={() => void handleDetachCable('in', c.id)}
                            className="p-0.5 rounded-full hover:bg-blue-200/70 text-blue-700"
                            title="Detach from this JC Box"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>

                {/* OUTGOING FIBERS */}
                <div className="bg-surface border border-line rounded-xl p-2.5 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-semibold text-ink">
                      OUT Fibers ({outCables.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <select
                        value={pickOutCableId}
                        onChange={(e) => {
                          if (e.target.value) void handleAttachExistingCable('out', e.target.value);
                        }}
                        className="px-2 py-1 rounded border border-line bg-surface-subtle font-mono text-[10px] text-ink max-w-[175px]"
                      >
                        <option value="">+ Attach Existing OUT…</option>
                        {cables
                          .filter((c) => !inCables.some((x) => x.id === c.id) && !outCables.some((x) => x.id === c.id))
                          .map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.code} ({c.coreCount}F)
                            </option>
                          ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickCableSide('out');
                          setQuickCableCores(2);
                          setQuickCableCode('');
                          setQuickCableLabel('');
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-nominal/10 text-nominal font-semibold hover:bg-nominal/15"
                      >
                        <Plus className="w-3 h-3" /> New OUT
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {outCables.length === 0 ? (
                      <span className="text-ink-subtle text-[10px]">No outgoing fiber yet — attach 1, 2, 3+ cables or click + New OUT.</span>
                    ) : (
                      outCables.map((c, idx) => (
                        <span
                          key={c.id}
                          className="inline-flex items-center gap-1.5 pl-2 pr-1 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-900 font-mono text-[10px] font-semibold"
                        >
                          OUT {idx + 1}: {c.code} ({c.coreCount}F)
                          <button
                            type="button"
                            onClick={() => void handleDetachCable('out', c.id)}
                            className="p-0.5 rounded-full hover:bg-emerald-200/70 text-emerald-700"
                            title="Detach from this JC Box"
                          >
                            <X className="w-2.5 h-2.5" />
                          </button>
                        </span>
                      ))
                    )}
                  </div>
                </div>
              </div>

              {/* Inline Quick New IN/OUT Fiber Creator */}
              {quickCableSide && (
                <form
                  onSubmit={(e) => void handleQuickCreateCable(e)}
                  className="bg-surface border border-accent/40 rounded-xl p-2.5 flex flex-wrap items-center gap-2 text-xs"
                >
                  <span className="font-mono font-bold text-accent uppercase text-[10px]">
                    New {quickCableSide} Fiber:
                  </span>
                  <input
                    value={quickCableCode}
                    onChange={(e) => setQuickCableCode(e.target.value)}
                    placeholder={`Code (auto)`}
                    className="w-32 px-2 py-1 rounded border border-line bg-surface-subtle font-mono text-[11px]"
                  />
                  <select
                    value={quickCableCores}
                    onChange={(e) => setQuickCableCores(Number(e.target.value))}
                    className="px-2 py-1 rounded border border-line bg-surface-subtle font-mono text-[11px]"
                  >
                    {[2, 4, 6, 8, 12, 24].map((n) => (
                      <option key={n} value={n}>
                        {n} Core ({n}F)
                      </option>
                    ))}
                  </select>
                  <input
                    value={quickCableLabel}
                    onChange={(e) => setQuickCableLabel(e.target.value)}
                    placeholder="Direction / Building / Pole note"
                    className="flex-1 min-w-[160px] px-2 py-1 rounded border border-line bg-surface-subtle text-[11px]"
                  />
                  <button
                    type="submit"
                    disabled={busy}
                    className="px-3 py-1 rounded-lg bg-accent text-white text-[11px] font-semibold"
                  >
                    Add to JC Box
                  </button>
                  <button
                    type="button"
                    onClick={() => setQuickCableSide(null)}
                    className="px-2 py-1 rounded-lg border border-line text-ink-muted text-[11px]"
                  >
                    Cancel
                  </button>
                </form>
              )}

              {/* Quick Straight 1->1 Picker when IN and OUT exist */}
              {inCables.length > 0 && outCables.length > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-surface/80 border border-dashed border-line rounded-lg px-3 py-1.5 text-[11px]">
                  <span className="text-ink-muted">
                    Click any <strong className="text-ink">Left Core / Splitter Port</strong> → then any{' '}
                    <strong className="text-ink">Right Core / Splitter IN</strong> to make a straight or cross-connection. Hover any wire/core to trace its color path.
                  </span>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={autoInId || inCables[0]?.id || ''}
                      onChange={(e) => setAutoInId(e.target.value)}
                      className="px-1.5 py-0.5 rounded border border-line bg-surface font-mono text-[10px]"
                    >
                      {inCables.map((c, i) => (
                        <option key={c.id} value={c.id}>
                          IN {i + 1}: {c.code}
                        </option>
                      ))}
                    </select>
                    <span className="text-ink-subtle">→</span>
                    <select
                      value={autoOutId || outCables[0]?.id || ''}
                      onChange={(e) => setAutoOutId(e.target.value)}
                      className="px-1.5 py-0.5 rounded border border-line bg-surface font-mono text-[10px]"
                    >
                      {outCables.map((c, i) => (
                        <option key={c.id} value={c.id}>
                          OUT {i + 1}: {c.code}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAutoStraightSplice()}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded border border-accent/40 bg-accent/10 text-accent text-[10px] font-semibold hover:bg-accent/15"
                    >
                      <Wand2 className="w-3 h-3" /> Straight 1→1
                    </button>
                  </div>
                </div>
              )}

              {pendingStart && (
                <div className="px-3 py-2 rounded-lg bg-accent/10 border border-accent/40 text-xs text-accent flex items-center justify-between">
                  <span>
                    Wiring from <strong className="font-mono">{pendingStart.label}</strong> — click any{' '}
                    <strong>
                      {pendingStart.side === 'left'
                        ? 'right-side OUT core or Splitter IN'
                        : 'left-side IN core or Splitter Output'}
                    </strong>{' '}
                    to fuse.
                  </span>
                  <button
                    type="button"
                    onClick={() => setPendingStart(null)}
                    className="text-[11px] font-semibold underline"
                  >
                    Cancel
                  </button>
                </div>
              )}

              {/* Interactive SVG JC Box Diagram */}
              <div className="bg-surface border border-line rounded-xl overflow-x-auto shadow-xs">
                <svg
                  viewBox={`0 0 ${diagramLayout.W} ${diagramLayout.totalH}`}
                  className="w-full min-w-[920px] h-auto select-none block"
                >
                  {/* Column Headers */}
                  <text x={72} y={24} textAnchor="middle" className="fill-[#475569] text-[12px] font-bold">
                    From Equipment ({inCables.length} IN)
                  </text>
                  <text x={560} y={24} textAnchor="middle" className="fill-[#0F172A] text-[13px] font-bold">
                    JC Box Tray — {activeJoint?.code || 'Closure'}
                  </text>
                  <text x={1048} y={24} textAnchor="middle" className="fill-[#475569] text-[12px] font-bold">
                    To Equipment ({outCables.length} OUT)
                  </text>

                  {/* Center White JC Box Tray Panel */}
                  <rect
                    x={diagramLayout.X_CENTER_LEFT - 20}
                    y={36}
                    width={diagramLayout.X_CENTER_RIGHT - diagramLayout.X_CENTER_LEFT + 40}
                    height={diagramLayout.totalH - 48}
                    rx={16}
                    fill="#F8FAFC"
                    stroke="#CBD5E1"
                    strokeWidth={1.5}
                  />

                  {/* Subtle horizontal guide lines inside tray for straight orientation */}
                  {diagramLayout.leftBlocks.map(({cable, y, cores}) =>
                    Array.from({length: cores}).map((_, idx) => {
                      const py = y + 9 + (idx + 0.5) * diagramLayout.ROW_H;
                      return (
                        <line
                          key={`guide-${cable.id}-${idx}`}
                          x1={diagramLayout.X_CENTER_LEFT}
                          y1={py}
                          x2={diagramLayout.X_CENTER_RIGHT}
                          y2={py}
                          stroke="#E2E8F0"
                          strokeWidth={0.7}
                          strokeDasharray="2 4"
                        />
                      );
                    })
                  )}

                  {/* Existing Splice Fusion Wires — staggered orthogonal cross-connection lanes */}
                  {routedWires.map((wire) => {
                    const {splice: sp, p1, p2, pathD, laneX, midY, fiberHex, fiberDarkText, routeKind} = wire;
                    const meta = GIS_SPLICE_STATUS_META[sp.status];
                    const strokeColor = wireColorMode === 'fiber' ? fiberHex : meta.hex;
                    const isSel = selectedSpliceId === sp.id;
                    const isTraced = tracedSpliceIds.has(sp.id);
                    const hasTraceFocus = tracedSpliceIds.size > 0;
                    const opacity = hasTraceFocus ? (isTraced ? 1 : 0.16) : 0.94;
                    const needsHalo = wireColorMode === 'fiber' && fiberDarkText;
                    const btnX = routeKind === 'straight' ? (p1.x + p2.x) / 2 : laneX;
                    const btnY = routeKind === 'straight' ? p1.y : midY;

                    return (
                      <g
                        key={sp.id}
                        style={{opacity}}
                        className="transition-opacity duration-150"
                        onMouseEnter={() => setHoverTraceKey(`splice:${sp.id}`)}
                        onMouseLeave={() => setHoverTraceKey(null)}
                      >
                        {/* Dark contrast halo for light TIA-598 fibers (White / Yellow) or selected trace */}
                        {(needsHalo || isSel || isTraced) && (
                          <path
                            d={pathD}
                            fill="none"
                            stroke={isSel || isTraced ? '#0F172A' : '#475569'}
                            strokeWidth={isSel ? 7 : isTraced ? 5.6 : 4.2}
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}
                        {/* Invisible wide hit-area for easy hover/click */}
                        <path
                          d={pathD}
                          fill="none"
                          stroke="transparent"
                          strokeWidth={12}
                          className="cursor-pointer"
                          onClick={() => setSelectedSpliceId(isSel ? null : sp.id)}
                        />
                        {/* Visible fiber wire */}
                        <path
                          d={pathD}
                          fill="none"
                          stroke={strokeColor}
                          strokeWidth={isSel ? 3.8 : isTraced ? 3.2 : 2.6}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeDasharray={sp.status === 'faulty' ? '6 4' : undefined}
                          className="cursor-pointer"
                          onClick={() => setSelectedSpliceId(isSel ? null : sp.id)}
                        >
                          <title>
                            {wire.fromLabel} ({wire.fiberName}) → {wire.toLabel} · {meta.label}
                            {sp.lossDb !== undefined ? ` · ${sp.lossDb} dB` : ''}
                          </title>
                        </path>

                        {/* Status dot badge right beside midpoint */}
                        <circle
                          cx={btnX + 12}
                          cy={btnY - 9}
                          r={3.5}
                          fill={meta.hex}
                          stroke="#FFFFFF"
                          strokeWidth={1}
                        />

                        {/* Reference-style Red Circular Disconnect (-) Button at midpoint */}
                        <g
                          className="cursor-pointer"
                          onClick={async (e) => {
                            e.stopPropagation();
                            if (isSel) {
                              await deleteGisSplice(sp.id);
                              setSelectedSpliceId(null);
                              onToast({tone: 'info', title: `Disconnected ${wire.fromLabel} → ${wire.toLabel}`});
                            } else {
                              setSelectedSpliceId(sp.id);
                            }
                          }}
                        >
                          <circle
                            cx={btnX}
                            cy={btnY}
                            r={isSel ? 9 : 7.5}
                            fill={isSel ? '#FEE2E2' : '#FFFFFF'}
                            stroke="#DC2626"
                            strokeWidth={isSel ? 2 : 1.3}
                          />
                          <line
                            x1={btnX - 4}
                            y1={btnY}
                            x2={btnX + 4}
                            y2={btnY}
                            stroke="#DC2626"
                            strokeWidth={1.8}
                            strokeLinecap="round"
                          />
                          <title>
                            {isSel ? 'Click again to DISCONNECT this splice' : 'Click to select / edit status & loss'}
                          </title>
                        </g>
                      </g>
                    );
                  })}

                  {/* Incoming Cable Blocks (Left Column: IN 1, IN 2, IN 3...) */}
                  {diagramLayout.leftBlocks.map(({cable, index, y, h, cores, fromNode}) => {
                    const fromColor = fromNode ? GIS_NODE_META[fromNode.nodeType].color : '#EA580C';
                    const cardH = Math.min(86, Math.max(66, h - 6));
                    const cardY = y + Math.max(0, (h - cardH) / 2);
                    return (
                      <g key={`in-${cable.id}`}>
                        {/* Equipment Card */}
                        <rect
                          x={diagramLayout.X_LEFT_EQ}
                          y={cardY}
                          width={106}
                          height={cardH}
                          rx={10}
                          fill="#FFFFFF"
                          stroke="#CBD5E1"
                          strokeWidth={1.2}
                        />
                        <rect x={diagramLayout.X_LEFT_EQ + 31} y={cardY + 9} width={44} height={32} rx={8} fill={fromColor} />
                        <text
                          x={diagramLayout.X_LEFT_EQ + 53}
                          y={cardY + 29}
                          textAnchor="middle"
                          fontSize={11}
                          fontWeight="bold"
                          fill="#FFFFFF"
                        >
                          {fromNode ? GIS_NODE_META[fromNode.nodeType].short : 'SRC'}
                        </text>
                        <text
                          x={diagramLayout.X_LEFT_EQ + 53}
                          y={cardY + 52}
                          textAnchor="middle"
                          fontSize={10}
                          fontWeight="700"
                          fill="#0F172A"
                        >
                          {fromNode?.code || cable.code}
                        </text>
                        <text
                          x={diagramLayout.X_LEFT_EQ + 53}
                          y={cardY + 63}
                          textAnchor="middle"
                          fontSize={8.5}
                          fill="#64748B"
                        >
                          {fromNode?.splitterRatio && fromNode.splitterRatio !== 'none'
                            ? `Splitter ${fromNode.splitterRatio}`
                            : `IN ${index} · ${cable.coreCount}F`}
                        </text>

                        {/* Blue Vertical Cable Sheath Bar */}
                        <rect
                          x={diagramLayout.X_LEFT_SHEATH}
                          y={y}
                          width={40}
                          height={h}
                          rx={5}
                          fill="#93C5FD"
                          stroke="#3B82F6"
                          strokeWidth={1}
                        />
                        <text
                          x={diagramLayout.X_LEFT_SHEATH + 20}
                          y={y - 5}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight="700"
                          fill="#1D4ED8"
                        >
                          IN {index}
                        </text>
                        <text
                          x={diagramLayout.X_LEFT_SHEATH + 20}
                          y={y + h + 13}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight="700"
                          fill="#1E3A8A"
                        >
                          {cable.code} ({cable.coreCount}F)
                        </text>

                        {/* Core Tubes — vividly showing TIA-598 color & name */}
                        {Array.from({length: cores}).map((_, idx) => {
                          const coreNum = idx + 1;
                          const py = y + 9 + (idx + 0.5) * diagramLayout.ROW_H;
                          const cColor = TIA_598_COLORS[idx % 12];
                          const matchedSplice = jointSplices.find(
                            (s) => s.fromKind === 'cable' && s.fromId === cable.id && s.fromPort === coreNum
                          );
                          const statusColor = matchedSplice
                            ? GIS_SPLICE_STATUS_META[matchedSplice.status].hex
                            : '#CBD5E1';
                          const key = endpointKey('left', 'cable', cable.id, coreNum);
                          const isPending =
                            pendingStart?.side === 'left' &&
                            pendingStart.kind === 'cable' &&
                            pendingStart.id === cable.id &&
                            pendingStart.port === coreNum;
                          const pillFill = cColor.hex;
                          const pillText = cColor.textDark ? '#0F172A' : '#FFFFFF';
                          return (
                            <g
                              key={`lc-${cable.id}-${coreNum}`}
                              className="cursor-pointer"
                              onMouseEnter={() => matchedSplice && setHoverTraceKey(key)}
                              onMouseLeave={() => setHoverTraceKey(null)}
                              onClick={() =>
                                void handlePortClick({
                                  side: 'left',
                                  kind: 'cable',
                                  id: cable.id,
                                  port: coreNum,
                                  label: `IN${index}:${cable.code}:C${coreNum}(${cColor.name})`,
                                })
                              }
                            >
                              {/* Equipment port chip */}
                              <rect x={120} y={py - 7} width={40} height={14} rx={3} fill={matchedSplice ? statusColor : '#94A3B8'} />
                              <text x={140} y={py + 3} textAnchor="middle" fontSize={8} fontWeight="bold" fill="#FFFFFF">
                                P{coreNum}
                              </text>

                              {/* Line from sheath into core pill */}
                              <line
                                x1={diagramLayout.X_LEFT_SHEATH + 40}
                                y1={py}
                                x2={diagramLayout.X_LEFT_CORE}
                                y2={py}
                                stroke={matchedSplice ? (wireColorMode === 'fiber' ? cColor.hex : statusColor) : '#CBD5E1'}
                                strokeWidth={matchedSplice ? 2.8 : 1.6}
                              />

                              {/* TIA-598 Colored Core Pill */}
                              <rect
                                x={diagramLayout.X_LEFT_CORE}
                                y={py - 9}
                                width={114}
                                height={18}
                                rx={9}
                                fill={pillFill}
                                stroke={isPending ? '#0B5FFF' : cColor.textDark ? '#64748B' : '#FFFFFF'}
                                strokeWidth={isPending ? 2.8 : 1}
                              />
                              <text
                                x={diagramLayout.X_LEFT_CORE + 52}
                                y={py + 3.2}
                                textAnchor="middle"
                                fontSize={9.5}
                                fontWeight="700"
                                fill={pillText}
                              >
                                C{coreNum} · {cColor.name}
                              </text>

                              {/* Status Dot inside pill right end */}
                              <circle
                                cx={diagramLayout.X_LEFT_CORE + 104}
                                cy={py}
                                r={3.6}
                                fill={matchedSplice ? statusColor : '#E2E8F0'}
                                stroke="#FFFFFF"
                                strokeWidth={1}
                              />

                              {/* Fusion Anchor Dot */}
                              <circle
                                cx={diagramLayout.X_CENTER_LEFT}
                                cy={py}
                                r={isPending ? 7.5 : 5.5}
                                fill={isPending ? '#0B5FFF' : matchedSplice ? (wireColorMode === 'fiber' ? cColor.hex : statusColor) : '#E2E8F0'}
                                stroke={isPending ? '#FFFFFF' : '#475569'}
                                strokeWidth={isPending ? 2 : 1}
                              />
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}

                  {/* Outgoing Cable Blocks (Right Column: OUT 1, OUT 2, OUT 3...) */}
                  {diagramLayout.rightBlocks.map(({cable, index, y, h, cores, toNode}) => {
                    const toColor = toNode ? GIS_NODE_META[toNode.nodeType].color : '#16A34A';
                    const cardH = Math.min(86, Math.max(66, h - 6));
                    const cardY = y + Math.max(0, (h - cardH) / 2);
                    return (
                      <g key={`out-${cable.id}`}>
                        {/* Blue Vertical Cable Sheath Bar */}
                        <rect
                          x={diagramLayout.X_RIGHT_SHEATH}
                          y={y}
                          width={40}
                          height={h}
                          rx={5}
                          fill="#93C5FD"
                          stroke="#3B82F6"
                          strokeWidth={1}
                        />
                        <text
                          x={diagramLayout.X_RIGHT_SHEATH + 20}
                          y={y - 5}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight="700"
                          fill="#047857"
                        >
                          OUT {index}
                        </text>
                        <text
                          x={diagramLayout.X_RIGHT_SHEATH + 20}
                          y={y + h + 13}
                          textAnchor="middle"
                          fontSize={9}
                          fontWeight="700"
                          fill="#1E3A8A"
                        >
                          {cable.code} ({cable.coreCount}F)
                        </text>

                        {/* Downstream Equipment Card */}
                        <rect
                          x={diagramLayout.X_RIGHT_EQ + 16}
                          y={cardY}
                          width={94}
                          height={cardH}
                          rx={10}
                          fill="#FFFFFF"
                          stroke="#CBD5E1"
                          strokeWidth={1.2}
                        />
                        <rect x={diagramLayout.X_RIGHT_EQ + 41} y={cardY + 9} width={44} height={32} rx={8} fill={toColor} />
                        <text
                          x={diagramLayout.X_RIGHT_EQ + 63}
                          y={cardY + 29}
                          textAnchor="middle"
                          fontSize={10.5}
                          fontWeight="bold"
                          fill="#FFFFFF"
                        >
                          {toNode ? GIS_NODE_META[toNode.nodeType].short : 'DST'}
                        </text>
                        <text
                          x={diagramLayout.X_RIGHT_EQ + 63}
                          y={cardY + 52}
                          textAnchor="middle"
                          fontSize={9.5}
                          fontWeight="700"
                          fill="#0F172A"
                        >
                          {toNode?.code || cable.code}
                        </text>
                        <text
                          x={diagramLayout.X_RIGHT_EQ + 63}
                          y={cardY + 63}
                          textAnchor="middle"
                          fontSize={8}
                          fill="#64748B"
                        >
                          {toNode?.subscriberId || `OUT ${index} · ${cable.coreCount}F`}
                        </text>

                        {/* Outgoing Core Tubes — vividly showing TIA-598 color & name */}
                        {Array.from({length: cores}).map((_, idx) => {
                          const coreNum = idx + 1;
                          const py = y + 9 + (idx + 0.5) * diagramLayout.ROW_H;
                          const cColor = TIA_598_COLORS[idx % 12];
                          const matchedSplice = jointSplices.find(
                            (s) => s.toKind === 'cable' && s.toId === cable.id && s.toPort === coreNum
                          );
                          const statusColor = matchedSplice
                            ? GIS_SPLICE_STATUS_META[matchedSplice.status].hex
                            : '#CBD5E1';
                          const key = endpointKey('right', 'cable', cable.id, coreNum);
                          const isPending =
                            pendingStart?.side === 'right' &&
                            pendingStart.kind === 'cable' &&
                            pendingStart.id === cable.id &&
                            pendingStart.port === coreNum;
                          const pillFill = cColor.hex;
                          const pillText = cColor.textDark ? '#0F172A' : '#FFFFFF';
                          return (
                            <g
                              key={`rc-${cable.id}-${coreNum}`}
                              className="cursor-pointer"
                              onMouseEnter={() => matchedSplice && setHoverTraceKey(key)}
                              onMouseLeave={() => setHoverTraceKey(null)}
                              onClick={() =>
                                void handlePortClick({
                                  side: 'right',
                                  kind: 'cable',
                                  id: cable.id,
                                  port: coreNum,
                                  label: `OUT${index}:${cable.code}:C${coreNum}(${cColor.name})`,
                                })
                              }
                            >
                              {/* Fusion Anchor Dot */}
                              <circle
                                cx={diagramLayout.X_CENTER_RIGHT}
                                cy={py}
                                r={isPending ? 7.5 : 5.5}
                                fill={isPending ? '#0B5FFF' : matchedSplice ? (wireColorMode === 'fiber' ? cColor.hex : statusColor) : '#E2E8F0'}
                                stroke={isPending ? '#FFFFFF' : '#475569'}
                                strokeWidth={isPending ? 2 : 1}
                              />

                              {/* TIA-598 Colored Core Pill */}
                              <rect
                                x={diagramLayout.X_RIGHT_CORE - 114}
                                y={py - 9}
                                width={114}
                                height={18}
                                rx={9}
                                fill={pillFill}
                                stroke={isPending ? '#0B5FFF' : cColor.textDark ? '#64748B' : '#FFFFFF'}
                                strokeWidth={isPending ? 2.8 : 1}
                              />
                              <circle
                                cx={diagramLayout.X_RIGHT_CORE - 104}
                                cy={py}
                                r={3.6}
                                fill={matchedSplice ? statusColor : '#E2E8F0'}
                                stroke="#FFFFFF"
                                strokeWidth={1}
                              />
                              <text
                                x={diagramLayout.X_RIGHT_CORE - 52}
                                y={py + 3.2}
                                textAnchor="middle"
                                fontSize={9.5}
                                fontWeight="700"
                                fill={pillText}
                              >
                                C{coreNum} · {cColor.name}
                              </text>

                              <line
                                x1={diagramLayout.X_RIGHT_CORE}
                                y1={py}
                                x2={diagramLayout.X_RIGHT_SHEATH}
                                y2={py}
                                stroke={matchedSplice ? (wireColorMode === 'fiber' ? cColor.hex : statusColor) : '#CBD5E1'}
                                strokeWidth={matchedSplice ? 2.8 : 1.6}
                              />
                              <rect
                                x={diagramLayout.X_RIGHT_SHEATH + 40}
                                y={py - 7}
                                width={18}
                                height={14}
                                rx={3}
                                fill={matchedSplice ? statusColor : '#94A3B8'}
                              />
                              <text
                                x={diagramLayout.X_RIGHT_SHEATH + 49}
                                y={py + 2.8}
                                textAnchor="middle"
                                fontSize={7}
                                fontWeight="bold"
                                fill="#FFFFFF"
                              >
                                IN
                              </text>
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}

                  {/* Internal PLC Splitters inside JC Box Center Tray */}
                  {diagramLayout.splitterBlocks.map(({splitter, x, y, w, h}) => {
                    const ports = Math.min(16, Math.max(2, splitter.ports));
                    const inSplice = jointSplices.find(
                      (s) => s.toKind === 'splitter' && s.toId === splitter.id
                    );
                    const inColor = inSplice ? GIS_SPLICE_STATUS_META[inSplice.status].hex : '#94A3B8';
                    return (
                      <g key={splitter.id}>
                        <rect
                          x={x}
                          y={y}
                          width={w}
                          height={h}
                          rx={12}
                          fill="#FFFFFF"
                          stroke="#FB923C"
                          strokeWidth={1.8}
                        />
                        <rect x={x + w / 2 - 22} y={y + 10} width={44} height={28} rx={7} fill="#EA580C" />
                        <text x={x + w / 2} y={y + 28} textAnchor="middle" fontSize={10.5} fontWeight="bold" fill="#FFFFFF">
                          {splitter.ratio}
                        </text>
                        <text x={x + w / 2} y={y + h - 8} textAnchor="middle" fontSize={9} fontWeight="700" fill="#334155">
                          {splitter.label}
                        </text>

                        {/* Remove internal splitter button */}
                        <g
                          className="cursor-pointer"
                          onClick={() => void handleRemoveInternalSplitter(splitter.id)}
                        >
                          <circle cx={x + w - 8} cy={y + 8} r={7} fill="#FEE2E2" stroke="#DC2626" strokeWidth={1} />
                          <text x={x + w - 8} y={y + 11} textAnchor="middle" fontSize={9} fontWeight="bold" fill="#DC2626">
                            ×
                          </text>
                        </g>

                        {/* Input 1 dot (destination) */}
                        <g
                          className="cursor-pointer"
                          onMouseEnter={() => inSplice && setHoverTraceKey(endpointKey('right', 'splitter', splitter.id, 1))}
                          onMouseLeave={() => setHoverTraceKey(null)}
                          onClick={() =>
                            void handlePortClick({
                              side: 'right',
                              kind: 'splitter',
                              id: splitter.id,
                              port: 1,
                              label: `${splitter.label}:IN`,
                            })
                          }
                        >
                          <rect x={x - 34} y={y + h / 2 - 7} width={34} height={14} rx={3} fill={inColor} />
                          <text x={x - 17} y={y + h / 2 + 3} textAnchor="middle" fontSize={8} fontWeight="bold" fill="#FFFFFF">
                            IN 1
                          </text>
                          <circle cx={x} cy={y + h / 2} r={5.5} fill={inColor} stroke="#FFFFFF" strokeWidth={1.5} />
                        </g>

                        {/* Output Port dots (sources) */}
                        {Array.from({length: ports}).map((_, idx) => {
                          const pNum = idx + 1;
                          const py = y + 13 + (idx + 0.5) * ((h - 26) / ports);
                          const outSplice = jointSplices.find(
                            (s) => s.fromKind === 'splitter' && s.fromId === splitter.id && s.fromPort === pNum
                          );
                          const pColor = outSplice ? GIS_SPLICE_STATUS_META[outSplice.status].hex : '#2563EB';
                          return (
                            <g
                              key={`${splitter.id}-p${pNum}`}
                              className="cursor-pointer"
                              onMouseEnter={() => outSplice && setHoverTraceKey(endpointKey('left', 'splitter', splitter.id, pNum))}
                              onMouseLeave={() => setHoverTraceKey(null)}
                              onClick={() =>
                                void handlePortClick({
                                  side: 'left',
                                  kind: 'splitter',
                                  id: splitter.id,
                                  port: pNum,
                                  label: `${splitter.label}:P${pNum}`,
                                })
                              }
                            >
                              <rect x={x + w} y={py - 6} width={28} height={12} rx={3} fill={pColor} />
                              <text
                                x={x + w + 14}
                                y={py + 3}
                                textAnchor="middle"
                                fontSize={7.5}
                                fontWeight="bold"
                                fill="#FFFFFF"
                              >
                                P{pNum}
                              </text>
                              <circle cx={x + w} cy={py} r={5} fill={pColor} stroke="#FFFFFF" strokeWidth={1.5} />
                            </g>
                          );
                        })}
                      </g>
                    );
                  })}

                  {/* Empty state hint if no cables attached */}
                  {inCables.length === 0 && outCables.length === 0 && (
                    <text x={560} y={195} textAnchor="middle" fontSize={12} fill="#64748B">
                      Attach 1+ Incoming &amp; 1, 2, or 3 Outgoing fibers above to start visual core splicing.
                    </text>
                  )}
                </svg>
              </div>

              {/* Selected Splice Wire Action Bar */}
              {selectedSplice && (
                <div className="bg-surface border border-accent/40 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-semibold text-ink">
                      {selectedSplice.label || `Port ${selectedSplice.fromPort} → Port ${selectedSplice.toPort}`}
                    </span>
                    <div className="flex items-center gap-1">
                      {SPLICE_STATUS_ORDER.map((st) => (
                        <button
                          key={st}
                          type="button"
                          disabled={busy}
                          onClick={async () => {
                            await updateGisSplice(selectedSplice.id, {status: st});
                            onToast({tone: 'success', title: `Splice set to ${GIS_SPLICE_STATUS_META[st].label}`});
                          }}
                          className={`px-2 py-1 rounded text-[10px] font-semibold border ${
                            selectedSplice.status === st
                              ? 'text-white border-transparent'
                              : 'bg-surface-subtle text-ink-muted border-line'
                          }`}
                          style={
                            selectedSplice.status === st
                              ? {backgroundColor: GIS_SPLICE_STATUS_META[st].hex}
                              : undefined
                          }
                        >
                          {GIS_SPLICE_STATUS_META[st].label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      step="0.01"
                      defaultValue={selectedSplice.lossDb ?? 0.05}
                      onBlur={async (e) => {
                        const v = Number(e.target.value);
                        if (!Number.isNaN(v)) await updateGisSplice(selectedSplice.id, {lossDb: v});
                      }}
                      className="w-16 px-2 py-1 rounded border border-line bg-surface-subtle font-mono text-[11px]"
                      title="Fusion splice loss (dB)"
                    />
                    <span className="text-[10px] text-ink-subtle">dB loss</span>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        await deleteGisSplice(selectedSplice.id);
                        setSelectedSpliceId(null);
                        onToast({tone: 'info', title: 'Splice disconnected'});
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-alert/10 border border-alert/30 text-alert font-semibold"
                    >
                      <MinusCircle className="w-3.5 h-3.5" /> Disconnect
                    </button>
                  </div>
                </div>
              )}

              {/* Live Cross-Connection & Color Mapping Table */}
              <div className="bg-surface border border-line rounded-xl overflow-hidden">
                <div className="px-3.5 py-2 border-b border-line flex flex-wrap items-center justify-between gap-2 bg-surface-subtle">
                  <h3 className="text-xs font-bold text-ink">
                    Active Cross-Connection &amp; Core Routing Table ({routedWires.length})
                  </h3>
                  <div className="flex flex-wrap items-center gap-1">
                    {TIA_598_COLORS.map((c, idx) => (
                      <span
                        key={c.name}
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-mono border border-black/10"
                        style={{backgroundColor: c.hex, color: c.textDark ? '#0F172A' : '#FFFFFF'}}
                        title={`Core ${idx + 1}: ${c.name}`}
                      >
                        {idx + 1}:{c.name.slice(0, 3)}
                      </span>
                    ))}
                  </div>
                </div>
                {routedWires.length === 0 ? (
                  <p className="px-4 py-4 text-xs text-ink-muted text-center">
                    No core splices yet. Click any colored core on the left and connect it to any core on the right (or an internal Splitter).
                  </p>
                ) : (
                  <div className="overflow-x-auto max-h-56 overflow-y-auto">
                    <table className="w-full text-[11px] border-collapse">
                      <thead className="bg-surface-subtle/60 sticky top-0 text-ink-subtle text-[10px] uppercase tracking-wider">
                        <tr>
                          <th className="text-left px-3 py-1.5 font-semibold">From (IN / Splitter)</th>
                          <th className="text-left px-2 py-1.5 font-semibold">Route</th>
                          <th className="text-left px-3 py-1.5 font-semibold">To (OUT / Splitter)</th>
                          <th className="text-left px-2 py-1.5 font-semibold">Status</th>
                          <th className="text-right px-2 py-1.5 font-semibold">Loss</th>
                          <th className="text-right px-3 py-1.5 font-semibold">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line">
                        {routedWires.map((w) => {
                          const srcColor = TIA_598_COLORS[(Math.max(1, w.splice.fromPort) - 1) % 12];
                          const dstColor = TIA_598_COLORS[(Math.max(1, w.splice.toPort) - 1) % 12];
                          const stMeta = GIS_SPLICE_STATUS_META[w.splice.status];
                          const isSel = selectedSpliceId === w.splice.id;
                          return (
                            <tr
                              key={w.splice.id}
                              onMouseEnter={() => setHoverTraceKey(`splice:${w.splice.id}`)}
                              onMouseLeave={() => setHoverTraceKey(null)}
                              onClick={() => setSelectedSpliceId(isSel ? null : w.splice.id)}
                              className={`cursor-pointer transition-colors ${isSel ? 'bg-accent/10' : 'hover:bg-surface-subtle'}`}
                            >
                              <td className="px-3 py-1.5 font-mono">
                                <span className="inline-flex items-center gap-1.5">
                                  {w.splice.fromKind === 'cable' && (
                                    <span
                                      className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                                      style={{backgroundColor: srcColor.hex}}
                                      title={srcColor.name}
                                    />
                                  )}
                                  <span className="font-semibold text-ink">{w.fromLabel}</span>
                                  {w.splice.fromKind === 'cable' && (
                                    <span className="text-ink-subtle">({srcColor.name})</span>
                                  )}
                                </span>
                              </td>
                              <td className="px-2 py-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[9px] font-bold uppercase whitespace-nowrap ${
                                    w.routeKind === 'straight'
                                      ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                                      : w.routeKind === 'cross'
                                        ? 'bg-violet-50 text-violet-700 border border-violet-200'
                                        : 'bg-orange-50 text-orange-700 border border-orange-200'
                                  }`}
                                >
                                  {w.routeKind === 'straight'
                                    ? 'Straight'
                                    : w.routeKind === 'cross'
                                      ? 'Cross-Connect'
                                      : w.routeKind === 'to_splitter'
                                        ? '→ Splitter IN'
                                        : 'Splitter →'}
                                </span>
                              </td>
                              <td className="px-3 py-1.5 font-mono">
                                <span className="inline-flex items-center gap-1.5">
                                  {w.splice.toKind === 'cable' && (
                                    <span
                                      className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                                      style={{backgroundColor: dstColor.hex}}
                                      title={dstColor.name}
                                    />
                                  )}
                                  <span className="font-semibold text-ink">{w.toLabel}</span>
                                  {w.splice.toKind === 'cable' && (
                                    <span className="text-ink-subtle">({dstColor.name})</span>
                                  )}
                                </span>
                              </td>
                              <td className="px-2 py-1.5">
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold">
                                  <span className={`w-2 h-2 rounded-full ${stMeta.dotClass}`} />
                                  {stMeta.label}
                                </span>
                              </td>
                              <td className="px-2 py-1.5 text-right font-mono tabular-nums text-ink-muted">
                                {w.splice.lossDb ?? 0.05} dB
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <button
                                  type="button"
                                  onClick={async (e) => {
                                    e.stopPropagation();
                                    await deleteGisSplice(w.splice.id);
                                    if (isSel) setSelectedSpliceId(null);
                                    onToast({tone: 'info', title: 'Splice disconnected'});
                                  }}
                                  className="text-alert hover:underline font-semibold text-[10px]"
                                >
                                  Disconnect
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
            </div>
          )}

          {/* ========= TAB 2: FIBER OPTIC CABLE CORE MAP (Fiber-core-mapping style) ========= */}
          {tab === 'cable' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-surface border border-line rounded-xl p-3 text-xs">
                <label className="flex items-center gap-2">
                  <span className="text-ink-subtle font-medium">Cable:</span>
                  <select
                    value={activeMapCable?.id || ''}
                    onChange={(e) => setMapCableId(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg border border-line bg-surface-subtle font-mono text-ink"
                  >
                    {cables.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.code} — {c.coreCount}F ({formatDistance(c.lengthMeters)})
                      </option>
                    ))}
                  </select>
                </label>
                <div className="flex flex-wrap items-center gap-3 text-[11px]">
                  {(['used', 'spliced', 'unspliced', 'faulty'] as GisSpliceStatus[]).map((st) => (
                    <span key={st} className="inline-flex items-center gap-1 text-ink-muted">
                      <span className={`w-2.5 h-2.5 rounded-full ${GIS_SPLICE_STATUS_META[st].dotClass}`} />
                      {GIS_SPLICE_STATUS_META[st].label}
                    </span>
                  ))}
                </div>
              </div>

              {activeMapCable ? (
                <div className="bg-surface border border-line rounded-xl p-5 space-y-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-ink">
                    <span>
                      From:{' '}
                      <span className="font-mono text-accent">
                        {(activeMapCable.fromNodeId && nodesById[activeMapCable.fromNodeId]?.code) || 'Unlinked'}
                      </span>
                    </span>
                    <span className="font-mono text-ink-subtle">
                      Capacity: {activeMapCable.coreCount} Core · {formatDistance(activeMapCable.lengthMeters)}
                    </span>
                    <span>
                      To:{' '}
                      <span className="font-mono text-nominal">
                        {(activeMapCable.toNodeId && nodesById[activeMapCable.toNodeId]?.code) || 'Unlinked'}
                      </span>
                    </span>
                  </div>

                  {(() => {
                    const assigned = parseCoreAssignments(activeMapCable.coreAssignments);
                    const total = Math.min(24, Math.max(2, activeMapCable.coreCount));
                    return (
                      <div className="space-y-2.5">
                        {Array.from({length: total}).map((_, idx) => {
                          const coreNum = idx + 1;
                          const cColor = TIA_598_COLORS[idx % 12];
                          const linkedSplice = splices.find(
                            (s) =>
                              (s.fromKind === 'cable' && s.fromId === activeMapCable.id && s.fromPort === coreNum) ||
                              (s.toKind === 'cable' && s.toId === activeMapCable.id && s.toPort === coreNum)
                          );
                          const status: GisSpliceStatus = linkedSplice
                            ? linkedSplice.status
                            : assigned[coreNum]
                              ? 'used'
                              : 'unspliced';
                          const meta = GIS_SPLICE_STATUS_META[status];
                          return (
                            <div
                              key={coreNum}
                              className="flex items-center gap-3 cursor-pointer group"
                              onClick={() => {
                                setCoreDraftNum(coreNum);
                                setCoreDraftLabel(assigned[coreNum] || '');
                              }}
                            >
                              <span
                                className="px-2 py-1 rounded text-[10px] font-mono font-bold text-white min-w-[54px] text-center"
                                style={{backgroundColor: meta.hex}}
                              >
                                Port {coreNum}
                              </span>
                              <div className="flex-1 flex flex-col items-center">
                                <div
                                  className="w-full h-3 rounded-full relative flex items-center px-1.5 transition-transform group-hover:scale-y-110"
                                  style={{backgroundColor: meta.hex}}
                                >
                                  <span
                                    className="w-2.5 h-2.5 rounded-full border border-white/80 shrink-0"
                                    style={{backgroundColor: cColor.hex}}
                                    title={cColor.name}
                                  />
                                </div>
                                <span className="text-[10px] font-mono text-ink-muted mt-0.5">
                                  Core {coreNum} ({cColor.name})
                                  {assigned[coreNum] ? ` — ${assigned[coreNum]}` : ''}
                                  {linkedSplice ? ` · ${meta.label}` : ''}
                                </span>
                              </div>
                              <span
                                className="px-2 py-1 rounded text-[10px] font-mono font-bold text-white min-w-[54px] text-center"
                                style={{backgroundColor: status === 'unspliced' ? '#94A3B8' : meta.hex}}
                              >
                                In {coreNum}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}

                  {/* Quick inline core label editor */}
                  <div className="pt-3 border-t border-line flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-bold text-ink">Core #{coreDraftNum}</span>
                    <input
                      value={coreDraftLabel}
                      onChange={(e) => setCoreDraftLabel(e.target.value)}
                      placeholder="Assign to splitter / customer / DB box…"
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border border-line bg-surface-subtle text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy}
                      onClick={async () => {
                        const parsed = parseCoreAssignments(activeMapCable.coreAssignments);
                        if (coreDraftLabel.trim()) parsed[coreDraftNum] = coreDraftLabel.trim();
                        else delete parsed[coreDraftNum];
                        await updateGisCable(activeMapCable.id, {
                          coreAssignments: serializeCoreAssignments(parsed),
                        });
                        onToast({tone: 'success', title: `Updated Core #${coreDraftNum} on ${activeMapCable.code}`});
                      }}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-ink text-white font-semibold"
                    >
                      <Check className="w-3.5 h-3.5" /> Save Core
                    </button>
                  </div>
                </div>
              ) : (
                <div className="bg-surface border border-line rounded-xl p-8 text-center text-xs text-ink-muted">
                  Draw or connect a fiber cable first to inspect its visual core map.
                </div>
              )}
            </div>
          )}

          {/* ========= TAB 3: BUILDING / POP TOPOLOGY TREE (bh_c3e91875 style) ========= */}
          {tab === 'tree' && topologyTree && (
            <div className="space-y-4">
              <div className="bg-surface border border-line rounded-xl p-5 overflow-x-auto">
                <h3 className="text-center font-display text-sm font-bold text-accent mb-4">
                  {topologyTree.root.code} — {topologyTree.root.label}
                </h3>
                {(() => {
                  const W = 900;
                  const LEVEL_H = 112;
                  const H = Math.max(260, topologyTree.levels.length * LEVEL_H + 40);
                  const pos: Record<string, AnchorPos> = {};
                  topologyTree.levels.forEach((lvl, depth) => {
                    const gap = W / (lvl.length + 1);
                    lvl.forEach((n, idx) => {
                      pos[n.id] = {x: gap * (idx + 1), y: 40 + depth * LEVEL_H};
                    });
                  });

                  return (
                    <svg viewBox={`0 0 ${W} ${H}`} className="w-full min-w-[680px] h-auto block">
                      {/* Curved green SVG connectors between parent & children */}
                      {topologyTree.levels.flat().map((n) => {
                        const p = pos[n.id];
                        if (!p) return null;
                        const kids = topologyTree.childrenByParent[n.id] || [];
                        return kids.map((ch) => {
                          const cp = pos[ch.id];
                          if (!cp) return null;
                          const color = ch.status === 'los' ? '#DC2626' : '#16A34A';
                          const cy = (p.y + cp.y) / 2;
                          return (
                            <path
                              key={`${n.id}-${ch.id}`}
                              d={`M ${p.x} ${p.y + 22} C ${p.x} ${cy}, ${cp.x} ${cy}, ${cp.x} ${cp.y - 22}`}
                              fill="none"
                              stroke={color}
                              strokeWidth={2}
                            />
                          );
                        });
                      })}

                      {/* Equipment Nodes */}
                      {topologyTree.levels.flat().map((n) => {
                        const p = pos[n.id];
                        if (!p) return null;
                        const meta = GIS_NODE_META[n.nodeType];
                        const isFocus = activeJoint?.id === n.id;
                        return (
                          <g key={n.id}>
                            <rect
                              x={p.x - 24}
                              y={p.y - 22}
                              width={48}
                              height={42}
                              rx={10}
                              fill="#FFFFFF"
                              stroke={isFocus ? '#0B5FFF' : meta.color}
                              strokeWidth={isFocus ? 2.8 : 1.8}
                            />
                            <rect x={p.x - 16} y={p.y - 14} width={32} height={26} rx={6} fill={meta.color} />
                            <text
                              x={p.x}
                              y={p.y + 3}
                              textAnchor="middle"
                              fontSize={10}
                              fontWeight="bold"
                              fill="#FFFFFF"
                            >
                              {meta.short}
                            </text>
                            <text x={p.x} y={p.y + 34} textAnchor="middle" fontSize={10} fontWeight="700" fill="#0F172A">
                              {n.code}
                            </text>
                            <text x={p.x} y={p.y + 46} textAnchor="middle" fontSize={8.5} fill="#64748B">
                              {n.subscriberId || (n.splitterRatio && n.splitterRatio !== 'none' ? `PLC ${n.splitterRatio}` : meta.label.split(' ')[0])}
                            </text>
                          </g>
                        );
                      })}
                    </svg>
                  );
                })()}
              </div>

              {/* Bottom Strip: Connected Fiber Cables */}
              <div className="flex flex-wrap items-center justify-center gap-3">
                {topologyTree.treeCables.length === 0 ? (
                  <p className="text-xs text-ink-muted">No fiber cables linked to this hierarchy yet.</p>
                ) : (
                  topologyTree.treeCables.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => {
                        setMapCableId(c.id);
                        setTab('cable');
                      }}
                      className="flex flex-col items-center gap-1 px-4 py-3 bg-surface border border-line rounded-xl hover:border-accent transition-colors text-xs"
                    >
                      <div className="w-10 h-10 rounded-lg border border-accent/30 bg-accent/5 flex items-center justify-center text-accent">
                        <Cable className="w-5 h-5" />
                      </div>
                      <span className="font-mono font-bold text-ink">{c.code}</span>
                      <span className="text-[10px] text-ink-muted">
                        {c.coreCount}F · {formatDistance(c.lengthMeters)}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          )}

          {/* ========= TAB 4: CONNECT EQUIPMENT & PORTS (inventory-mapping style) ========= */}
          {tab === 'connect' && (
            <form
              onSubmit={(e) => void handleConnectEquipment(e)}
              className="max-w-lg mx-auto bg-surface border border-line rounded-xl p-5 space-y-4 text-xs"
            >
              <div>
                <label className="font-semibold text-ink block mb-1.5">From Equipment *</label>
                <select
                  value={connFromId}
                  onChange={(e) => setConnFromId(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface-subtle text-ink"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} — {GIS_NODE_META[n.nodeType].label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-ink-muted mt-2 mb-1">Output Port</p>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5, 6, 7, 8].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setConnFromPort(p)}
                      className={`w-9 h-9 rounded-lg border font-mono text-[11px] font-bold flex flex-col items-center justify-center transition-colors ${
                        connFromPort === p
                          ? 'bg-nominal text-white border-nominal'
                          : 'bg-surface-subtle text-ink-muted border-line hover:border-nominal'
                      }`}
                    >
                      <Router className="w-3 h-3 mb-0.5" />
                      {p}
                    </button>
                  ))}
                </div>
              </div>

              <div className="pt-3 border-t border-line">
                <label className="font-semibold text-ink block mb-1.5">To Equipment *</label>
                <select
                  value={connToId}
                  onChange={(e) => setConnToId(e.target.value)}
                  className="w-full px-3 py-2 border border-line rounded-lg bg-surface-subtle text-ink"
                >
                  {nodes.map((n) => (
                    <option key={n.id} value={n.id}>
                      {n.code} — {GIS_NODE_META[n.nodeType].label}
                    </option>
                  ))}
                </select>
                <p className="text-[11px] text-ink-muted mt-2 mb-1">Input Port (GE / IN)</p>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4].map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setConnToPort(p)}
                      className={`w-10 h-9 rounded-lg border font-mono text-[10px] font-bold flex flex-col items-center justify-center transition-colors ${
                        connToPort === p
                          ? 'bg-accent text-white border-accent'
                          : 'bg-surface-subtle text-ink-muted border-line hover:border-accent'
                      }`}
                    >
                      {p === 1 ? 'IN/GE' : `IN ${p}`}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2 pt-2 border-t border-line">
                <label className="block">
                  <span className="text-ink-muted block mb-1">Cable Tier</span>
                  <select
                    value={connTier}
                    onChange={(e) => setConnTier(e.target.value as GisCableTier)}
                    className="w-full px-2 py-2 border border-line rounded-lg bg-surface"
                  >
                    <option value="backbone">Backbone</option>
                    <option value="feeder">Feeder</option>
                    <option value="distribution">Distribution</option>
                    <option value="drop">Drop Cable</option>
                  </select>
                </label>
                <label className="block">
                  <span className="text-ink-muted block mb-1">Cable Capacity</span>
                  <select
                    value={connCores}
                    onChange={(e) => setConnCores(Number(e.target.value))}
                    className="w-full px-2 py-2 border border-line rounded-lg bg-surface font-mono"
                  >
                    {[2, 4, 6, 8, 12, 24, 48, 96].map((c) => (
                      <option key={c} value={c}>
                        {c} Core
                      </option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-ink-muted block mb-1">Loss (dB)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={connLossDb}
                    onChange={(e) => setConnLossDb(e.target.value)}
                    className="w-full px-2 py-2 border border-line rounded-lg font-mono"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between pt-2">
                <button
                  type="button"
                  onClick={() => setTab('jc')}
                  className="text-xs font-semibold text-accent hover:underline"
                >
                  Open Splice Core →
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-5 py-2 rounded-lg bg-accent hover:bg-accent-hover text-white font-semibold"
                >
                  <Link2 className="w-3.5 h-3.5" />
                  {busy ? 'Connecting…' : 'Connect'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
