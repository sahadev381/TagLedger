import {deleteDoc, doc, serverTimestamp, setDoc, updateDoc} from './localdb';
import {db, handleFirestoreError, OperationType} from './firebase';
import {createClientId, sanitizeText} from './format';
import {
  ActorInfo,
  GisCableInstallType,
  GisCableStatus,
  GisCableTier,
  GisLatLng,
  GisNodeStatus,
  GisNodeType,
  GisSpliceEndpointKind,
  GisSpliceStatus,
  GisSplitterRatio,
  WORKSPACE_ID,
} from '../types';

export interface CreateGisNodeInput {
  code: string;
  label: string;
  nodeType: GisNodeType;
  lat: number;
  lng: number;
  status: GisNodeStatus;
  parentNodeId?: string;
  ponPort?: string;
  splitterRatio?: GisSplitterRatio;
  portsTotal?: number;
  portsUsed?: number;
  opticalDbm?: number;
  subscriberId?: string;
  subscriberPhone?: string;
  assetTag?: string;
  coverageRadiusM?: number;
  internalSplitters?: string;
  serialNo?: string;
  macAddress?: string;
  rackName?: string;
  rackItems?: string;
  switchPorts?: string;
  portAssignments?: string;
  notes?: string;
}

export async function createGisNode(input: CreateGisNodeInput, actor: ActorInfo): Promise<string> {
  const id = `gisn_${createClientId().slice(0, 12)}`;
  const payload: Record<string, unknown> = {
    code: sanitizeText(input.code, 40),
    label: sanitizeText(input.label, 80),
    nodeType: input.nodeType,
    lat: Math.max(-90, Math.min(90, Number(input.lat.toFixed(6)))),
    lng: Math.max(-180, Math.min(180, Number(input.lng.toFixed(6)))),
    status: input.status,
    notes: sanitizeText(input.notes || '', 400),
    workspaceId: WORKSPACE_ID,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.parentNodeId) payload.parentNodeId = sanitizeText(input.parentNodeId, 128);
  if (input.ponPort) payload.ponPort = sanitizeText(input.ponPort, 40);
  if (input.splitterRatio) payload.splitterRatio = input.splitterRatio;
  if (typeof input.portsTotal === 'number' && !Number.isNaN(input.portsTotal)) {
    payload.portsTotal = Math.max(0, Math.min(512, Math.round(input.portsTotal)));
  }
  if (typeof input.portsUsed === 'number' && !Number.isNaN(input.portsUsed)) {
    payload.portsUsed = Math.max(0, Math.min(512, Math.round(input.portsUsed)));
  }
  if (typeof input.opticalDbm === 'number' && !Number.isNaN(input.opticalDbm)) {
    payload.opticalDbm = Math.max(-60, Math.min(20, Number(input.opticalDbm.toFixed(2))));
  }
  if (input.subscriberId) payload.subscriberId = sanitizeText(input.subscriberId, 64);
  if (input.subscriberPhone) payload.subscriberPhone = sanitizeText(input.subscriberPhone, 32);
  if (input.assetTag) payload.assetTag = sanitizeText(input.assetTag, 40);
  if (typeof input.coverageRadiusM === 'number' && !Number.isNaN(input.coverageRadiusM)) {
    payload.coverageRadiusM = Math.max(0, Math.min(5000, Math.round(input.coverageRadiusM)));
  }
  if (input.serialNo) payload.serialNo = sanitizeText(input.serialNo, 64);
  if (input.macAddress) payload.macAddress = sanitizeText(input.macAddress.toUpperCase(), 32);
  if (input.rackName) payload.rackName = sanitizeText(input.rackName, 80);
  if (input.rackItems) payload.rackItems = sanitizeText(input.rackItems, 4000);
  if (input.switchPorts) payload.switchPorts = sanitizeText(input.switchPorts, 4000);
  if (input.portAssignments) payload.portAssignments = sanitizeText(input.portAssignments, 4000);
  try {
    await setDoc(doc(db, 'gis_nodes', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `gis_nodes/${id}`);
    throw error;
  }
}

export async function updateGisNode(
  nodeId: string,
  updates: Partial<Omit<CreateGisNodeInput, 'code'>>
): Promise<void> {
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof updates.label === 'string') payload.label = sanitizeText(updates.label, 80);
  if (updates.nodeType) payload.nodeType = updates.nodeType;
  if (typeof updates.lat === 'number' && !Number.isNaN(updates.lat)) {
    payload.lat = Math.max(-90, Math.min(90, Number(updates.lat.toFixed(6))));
  }
  if (typeof updates.lng === 'number' && !Number.isNaN(updates.lng)) {
    payload.lng = Math.max(-180, Math.min(180, Number(updates.lng.toFixed(6))));
  }
  if (updates.status) payload.status = updates.status;
  if (typeof updates.parentNodeId === 'string') payload.parentNodeId = sanitizeText(updates.parentNodeId, 128);
  if (typeof updates.ponPort === 'string') payload.ponPort = sanitizeText(updates.ponPort, 40);
  if (updates.splitterRatio) payload.splitterRatio = updates.splitterRatio;
  if (typeof updates.portsTotal === 'number' && !Number.isNaN(updates.portsTotal)) {
    payload.portsTotal = Math.max(0, Math.min(512, Math.round(updates.portsTotal)));
  }
  if (typeof updates.portsUsed === 'number' && !Number.isNaN(updates.portsUsed)) {
    payload.portsUsed = Math.max(0, Math.min(512, Math.round(updates.portsUsed)));
  }
  if (typeof updates.opticalDbm === 'number' && !Number.isNaN(updates.opticalDbm)) {
    payload.opticalDbm = Math.max(-60, Math.min(20, Number(updates.opticalDbm.toFixed(2))));
  }
  if (typeof updates.subscriberId === 'string') payload.subscriberId = sanitizeText(updates.subscriberId, 64);
  if (typeof updates.subscriberPhone === 'string') payload.subscriberPhone = sanitizeText(updates.subscriberPhone, 32);
  if (typeof updates.assetTag === 'string') payload.assetTag = sanitizeText(updates.assetTag, 40);
  if (typeof updates.coverageRadiusM === 'number' && !Number.isNaN(updates.coverageRadiusM)) {
    payload.coverageRadiusM = Math.max(0, Math.min(5000, Math.round(updates.coverageRadiusM)));
  }
  if (typeof updates.serialNo === 'string') payload.serialNo = sanitizeText(updates.serialNo, 64);
  if (typeof updates.macAddress === 'string') payload.macAddress = sanitizeText(updates.macAddress.toUpperCase(), 32);
  if (typeof updates.rackName === 'string') payload.rackName = sanitizeText(updates.rackName, 80);
  if (typeof updates.rackItems === 'string') payload.rackItems = sanitizeText(updates.rackItems, 4000);
  if (typeof updates.switchPorts === 'string') payload.switchPorts = sanitizeText(updates.switchPorts, 4000);
  if (typeof updates.portAssignments === 'string') payload.portAssignments = sanitizeText(updates.portAssignments, 4000);
  if (typeof updates.internalSplitters === 'string') {
    payload.internalSplitters = updates.internalSplitters.slice(0, 2000);
  }
  if (typeof updates.notes === 'string') payload.notes = sanitizeText(updates.notes, 400);
  try {
    await updateDoc(doc(db, 'gis_nodes', nodeId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `gis_nodes/${nodeId}`);
    throw error;
  }
}

export async function deleteGisNode(nodeId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'gis_nodes', nodeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `gis_nodes/${nodeId}`);
    throw error;
  }
}

export interface CreateGisCableInput {
  code: string;
  label: string;
  tier: GisCableTier;
  installType: GisCableInstallType;
  coreCount: number;
  lengthMeters: number;
  status: GisCableStatus;
  path: GisLatLng[];
  fromNodeId?: string;
  toNodeId?: string;
  fromPort?: number;
  toPort?: number;
  drumTag?: string;
  faultDistanceM?: number;
  coreAssignments?: string;
  notes?: string;
}

export async function createGisCable(input: CreateGisCableInput, actor: ActorInfo): Promise<string> {
  const id = `gisc_${createClientId().slice(0, 12)}`;
  const cleanPath = input.path.slice(0, 200).map((p) => ({
    lat: Math.max(-90, Math.min(90, Number(p.lat.toFixed(6)))),
    lng: Math.max(-180, Math.min(180, Number(p.lng.toFixed(6)))),
  }));
  const payload: Record<string, unknown> = {
    code: sanitizeText(input.code, 40),
    label: sanitizeText(input.label, 80),
    tier: input.tier,
    installType: input.installType,
    coreCount: Math.max(1, Math.min(288, Math.round(input.coreCount))),
    lengthMeters: Math.max(0, Math.min(500000, Math.round(input.lengthMeters))),
    status: input.status,
    path: cleanPath,
    notes: sanitizeText(input.notes || '', 400),
    workspaceId: WORKSPACE_ID,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (input.fromNodeId) payload.fromNodeId = sanitizeText(input.fromNodeId, 128);
  if (input.toNodeId) payload.toNodeId = sanitizeText(input.toNodeId, 128);
  if (typeof input.fromPort === 'number' && input.fromPort >= 1) {
    payload.fromPort = Math.max(1, Math.min(512, Math.round(input.fromPort)));
  }
  if (typeof input.toPort === 'number' && input.toPort >= 1) {
    payload.toPort = Math.max(1, Math.min(512, Math.round(input.toPort)));
  }
  if (input.drumTag) payload.drumTag = sanitizeText(input.drumTag, 40);
  if (typeof input.faultDistanceM === 'number' && !Number.isNaN(input.faultDistanceM)) {
    payload.faultDistanceM = Math.max(0, Math.min(500000, Math.round(input.faultDistanceM)));
  }
  if (input.coreAssignments) payload.coreAssignments = sanitizeText(input.coreAssignments, 600);
  try {
    await setDoc(doc(db, 'gis_cables', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `gis_cables/${id}`);
    throw error;
  }
}

export async function updateGisCable(
  cableId: string,
  updates: Partial<Omit<CreateGisCableInput, 'code'>>
): Promise<void> {
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (typeof updates.label === 'string') payload.label = sanitizeText(updates.label, 80);
  if (updates.tier) payload.tier = updates.tier;
  if (updates.installType) payload.installType = updates.installType;
  if (typeof updates.coreCount === 'number' && !Number.isNaN(updates.coreCount)) {
    payload.coreCount = Math.max(1, Math.min(288, Math.round(updates.coreCount)));
  }
  if (typeof updates.lengthMeters === 'number' && !Number.isNaN(updates.lengthMeters)) {
    payload.lengthMeters = Math.max(0, Math.min(500000, Math.round(updates.lengthMeters)));
  }
  if (updates.status) payload.status = updates.status;
  if (Array.isArray(updates.path) && updates.path.length >= 2) {
    payload.path = updates.path.slice(0, 200).map((p) => ({
      lat: Math.max(-90, Math.min(90, Number(p.lat.toFixed(6)))),
      lng: Math.max(-180, Math.min(180, Number(p.lng.toFixed(6)))),
    }));
  }
  if (typeof updates.fromNodeId === 'string') payload.fromNodeId = sanitizeText(updates.fromNodeId, 128);
  if (typeof updates.toNodeId === 'string') payload.toNodeId = sanitizeText(updates.toNodeId, 128);
  if (typeof updates.fromPort === 'number' && updates.fromPort >= 1) {
    payload.fromPort = Math.max(1, Math.min(512, Math.round(updates.fromPort)));
  }
  if (typeof updates.toPort === 'number' && updates.toPort >= 1) {
    payload.toPort = Math.max(1, Math.min(512, Math.round(updates.toPort)));
  }
  if (typeof updates.drumTag === 'string') payload.drumTag = sanitizeText(updates.drumTag, 40);
  if (typeof updates.faultDistanceM === 'number' && !Number.isNaN(updates.faultDistanceM)) {
    payload.faultDistanceM = Math.max(0, Math.min(500000, Math.round(updates.faultDistanceM)));
  }
  if (typeof updates.coreAssignments === 'string') {
    payload.coreAssignments = sanitizeText(updates.coreAssignments, 600);
  }
  if (typeof updates.notes === 'string') payload.notes = sanitizeText(updates.notes, 400);
  try {
    await updateDoc(doc(db, 'gis_cables', cableId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `gis_cables/${cableId}`);
    throw error;
  }
}

export async function deleteGisCable(cableId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'gis_cables', cableId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `gis_cables/${cableId}`);
    throw error;
  }
}

// --- JC Box Visual Core-to-Core Splice CRUD ---

export interface CreateGisSpliceInput {
  jointNodeId: string;
  fromKind: GisSpliceEndpointKind;
  fromId: string;
  fromPort: number;
  toKind: GisSpliceEndpointKind;
  toId: string;
  toPort: number;
  status: GisSpliceStatus;
  lossDb?: number;
  label?: string;
}

export async function createGisSplice(input: CreateGisSpliceInput, actor: ActorInfo): Promise<string> {
  const id = `giss_${createClientId().slice(0, 12)}`;
  const payload: Record<string, unknown> = {
    jointNodeId: sanitizeText(input.jointNodeId, 128),
    fromKind: input.fromKind,
    fromId: sanitizeText(input.fromId, 128),
    fromPort: Math.max(1, Math.min(512, Math.round(input.fromPort))),
    toKind: input.toKind,
    toId: sanitizeText(input.toId, 128),
    toPort: Math.max(1, Math.min(512, Math.round(input.toPort))),
    status: input.status,
    workspaceId: WORKSPACE_ID,
    createdBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (typeof input.lossDb === 'number' && !Number.isNaN(input.lossDb)) {
    payload.lossDb = Math.max(0, Math.min(30, Number(input.lossDb.toFixed(2))));
  }
  if (input.label) payload.label = sanitizeText(input.label, 120);
  try {
    await setDoc(doc(db, 'gis_splices', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `gis_splices/${id}`);
    throw error;
  }
}

export async function updateGisSplice(
  spliceId: string,
  updates: {status?: GisSpliceStatus; lossDb?: number; label?: string}
): Promise<void> {
  const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
  if (updates.status) payload.status = updates.status;
  if (typeof updates.lossDb === 'number' && !Number.isNaN(updates.lossDb)) {
    payload.lossDb = Math.max(0, Math.min(30, Number(updates.lossDb.toFixed(2))));
  }
  if (typeof updates.label === 'string') payload.label = sanitizeText(updates.label, 120);
  try {
    await updateDoc(doc(db, 'gis_splices', spliceId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `gis_splices/${spliceId}`);
    throw error;
  }
}

export async function deleteGisSplice(spliceId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'gis_splices', spliceId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `gis_splices/${spliceId}`);
    throw error;
  }
}
