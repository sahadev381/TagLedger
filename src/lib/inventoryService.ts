import {localDateIso} from './format';
import {
  deleteDoc,
  doc,
  getDoc,
  nextDocNumber,
  serverTimestamp,
  setDoc,
  updateDoc,
  writeBatch,
} from './localdb';
import {db, handleFirestoreError, OperationType} from './firebase';
import {
  createClientId,
  makeQrPayload,
  normalizeAssetTag,
  normalizeLocationCode,
  sanitizeText,
} from './format';
import {
  AdjustmentRequestPayload,
  AdjustmentRequestRecord,
  AssetCondition,
  AssetRecord,
  AssetStatus,
  AssetUnitType,
  BundleKitItem,
  BundleKitRecord,
  BundleKitType,
  CommercialDocStatus,
  CommercialDocType,
  CommercialOrderItem,
  CommercialOrderRecord,
  CourierClaimStatus,
  CpeStage,
  CreditLedgerEntryRecord,
  CreditPaymentItem,
  CurrencyCode,
  LayawayStatus,
  LocationRecord,
  LocationType,
  MaintenanceTaskType,
  MovementPayload,
  OfflineQueueItem,
  OutageSeverity,
  PaymentMethod,
  RegisterAssetPayload,
  RepairPartItem,
  RfqVendorQuote,
  RolePreset,
  SCHEMA_LIMITS,
  ServiceTicketRecord,
  ServiceTicketStatus,
  SignalReading,
  SplitterRatio,
  SubscriptionBillingCycle,
  SubscriptionType,
  TaxEntityRecord,
  UserProfile,
  UserRole,
  VendorRfqRecord,
  WORKSPACE_ID,
} from '../types';

import type {ActorInfo} from '../types';
export type {ActorInfo};

function buildOptionalIspFields(src: {
  secondarySerial?: string;
  macAddress?: string;
  gponSn?: string;
  ponPort?: string;
  subscriberId?: string;
  subscriberName?: string;
  subscriberPhone?: string;
  unitType?: AssetUnitType;
  cpeStage?: CpeStage;
  manufactureDate?: string;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (src.secondarySerial !== undefined && src.secondarySerial.trim()) {
    out.secondarySerial = sanitizeText(src.secondarySerial, SCHEMA_LIMITS.serialMax);
  }
  if (src.macAddress !== undefined && src.macAddress.trim()) {
    out.macAddress = sanitizeText(src.macAddress.toUpperCase(), SCHEMA_LIMITS.macMax);
  }
  if (src.gponSn !== undefined && src.gponSn.trim()) {
    out.gponSn = sanitizeText(src.gponSn.toUpperCase(), SCHEMA_LIMITS.gponMax);
  }
  if (src.ponPort !== undefined && src.ponPort.trim()) {
    out.ponPort = sanitizeText(src.ponPort, SCHEMA_LIMITS.ponPortMax);
  }
  if (src.subscriberId !== undefined && src.subscriberId.trim()) {
    out.subscriberId = sanitizeText(src.subscriberId, SCHEMA_LIMITS.subscriberIdMax);
  }
  if (src.subscriberName !== undefined && src.subscriberName.trim()) {
    out.subscriberName = sanitizeText(src.subscriberName, SCHEMA_LIMITS.subscriberNameMax);
  }
  if (src.subscriberPhone !== undefined && src.subscriberPhone.trim()) {
    out.subscriberPhone = sanitizeText(src.subscriberPhone, SCHEMA_LIMITS.subscriberPhoneMax);
  }
  if (src.unitType) out.unitType = src.unitType;
  if (src.cpeStage) out.cpeStage = src.cpeStage;
  if (src.manufactureDate !== undefined && src.manufactureDate.trim()) {
    out.manufactureDate = sanitizeText(src.manufactureDate, SCHEMA_LIMITS.warrantyMax);
  }
  return out;
}

function buildOptionalExtraAssetFields(src: {
  reservedFor?: string;
  reservedUntil?: string;
  isTradeIn?: boolean;
  buybackCostNote?: string;
  tradeInIdNote?: string;
  photoEvidenceUrl?: string;
  binAddress?: string;
  ipAddress?: string;
  vlanId?: string;
  isSubContractor?: boolean;
  subContractorName?: string;
}): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (src.reservedFor !== undefined && src.reservedFor.trim()) {
    out.reservedFor = sanitizeText(src.reservedFor, 80);
  }
  if (src.reservedUntil !== undefined && src.reservedUntil.trim()) {
    out.reservedUntil = sanitizeText(src.reservedUntil, 20);
  }
  if (src.isTradeIn) out.isTradeIn = true;
  if (src.buybackCostNote !== undefined && src.buybackCostNote.trim()) {
    out.buybackCostNote = sanitizeText(src.buybackCostNote, 48);
  }
  if (src.tradeInIdNote !== undefined && src.tradeInIdNote.trim()) {
    out.tradeInIdNote = sanitizeText(src.tradeInIdNote, 80);
  }
  if (src.photoEvidenceUrl && src.photoEvidenceUrl.length <= 140000) {
    out.photoEvidenceUrl = src.photoEvidenceUrl;
  }
  if (src.binAddress !== undefined && src.binAddress.trim()) {
    out.binAddress = sanitizeText(src.binAddress.toUpperCase(), 48);
  }
  if (src.ipAddress !== undefined && src.ipAddress.trim()) {
    out.ipAddress = sanitizeText(src.ipAddress, 48);
  }
  if (src.vlanId !== undefined && src.vlanId.trim()) {
    out.vlanId = sanitizeText(src.vlanId, 24);
  }
  if (src.isSubContractor) out.isSubContractor = true;
  if (src.subContractorName !== undefined && src.subContractorName.trim()) {
    out.subContractorName = sanitizeText(src.subContractorName, 80);
  }
  return out;
}

function clampQuantity(raw: unknown, fallback = 1): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(100000, n));
}

export async function registerNewAsset(
  payload: RegisterAssetPayload,
  actor: ActorInfo
): Promise<{assetId: string; assetTag: string; movementId: string}> {
  const assetId = createClientId();
  const movementId = createClientId();
  const assetTag = normalizeAssetTag(payload.assetTag);
  const qrPayload = sanitizeText(payload.qrPayload || makeQrPayload(assetTag), SCHEMA_LIMITS.qrPayloadMax);
  const name = sanitizeText(payload.name, SCHEMA_LIMITS.nameMax);
  const locationName = sanitizeText(payload.locationName, SCHEMA_LIMITS.locationNameMax);
  const serialNumber = sanitizeText(payload.serialNumber, SCHEMA_LIMITS.serialMax);
  const notes = sanitizeText(payload.notes, SCHEMA_LIMITS.notesMax);
  const safeQty = clampQuantity(payload.quantity);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'assets', assetId), {
      assetTag,
      qrPayload,
      name,
      category: payload.category,
      manufacturer: sanitizeText(payload.manufacturer, SCHEMA_LIMITS.manufacturerMax),
      model: sanitizeText(payload.model, SCHEMA_LIMITS.modelMax),
      serialNumber,
      isSerialized: Boolean(payload.isSerialized),
      quantity: safeQty,
      status: 'available' as AssetStatus,
      locationId: payload.locationId,
      locationName,
      assignedTo: '',
      condition: payload.condition,
      warrantyEnd: sanitizeText(payload.warrantyEnd, SCHEMA_LIMITS.warrantyMax),
      expectedReturnDate: '',
      ...(typeof payload.minStock === 'number' && payload.minStock >= 0
        ? {minStock: Math.min(100000, Math.round(payload.minStock))}
        : {}),
      ...buildOptionalIspFields(payload),
      ...buildOptionalExtraAssetFields(payload),
      notes,
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      lastMovementAt: serverTimestamp(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'movements', movementId), {
      assetId,
      assetTag,
      type: 'grn',
      quantityDelta: safeQty,
      fromLocationId: '',
      fromLocationName: 'External Receiving',
      toLocationId: payload.locationId,
      toLocationName: locationName,
      custodianName: '',
      referenceNo: sanitizeText(payload.referenceNo, 40),
      serialNumber,
      notes: sanitizeText(notes || 'Registered on arrival', SCHEMA_LIMITS.movementNotesMax),
      batchId: '',
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });

    if (actor.isAdmin && typeof payload.unitCost === 'number' && payload.unitCost >= 0) {
      batch.set(doc(db, 'asset_financials', assetId), {
        assetId,
        unitCost: Math.min(10000000, Math.max(0, Number(payload.unitCost))),
        ...(typeof payload.landedCostExtra === 'number' && payload.landedCostExtra >= 0
          ? {landedCostExtra: Math.min(10000000, payload.landedCostExtra)}
          : {}),
        ...(typeof payload.retailPrice === 'number' && payload.retailPrice >= 0
          ? {retailPrice: Math.min(10000000, payload.retailPrice)}
          : {}),
        ...(typeof payload.dealerPrice === 'number' && payload.dealerPrice >= 0
          ? {dealerPrice: Math.min(10000000, payload.dealerPrice)}
          : {}),
        ...(typeof payload.corporatePrice === 'number' && payload.corporatePrice >= 0
          ? {corporatePrice: Math.min(10000000, payload.corporatePrice)}
          : {}),
        currency: (payload.currency || 'NPR') as CurrencyCode,
        vendor: sanitizeText(payload.vendor || '', SCHEMA_LIMITS.vendorMax),
        poNumber: sanitizeText(payload.poNumber || '', SCHEMA_LIMITS.poMax),
        purchaseDate: localDateIso(),
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return {assetId, assetTag, movementId};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `assets/${assetId}`);
  }
}

export async function logAssetMovement(
  payload: MovementPayload,
  currentAsset: AssetRecord | undefined,
  actor: ActorInfo
): Promise<{movementId: string}> {
  const movementId = createClientId();
  try {
    // Quantity changes are applied atomically by the server transaction,
    // so concurrent movements can never overwrite each other. Returns add
    // stock back; GRNs add; issues only ever reduce.
    const stockDelta =
      payload.type === 'grn'
        ? Math.max(0, payload.quantityDelta)
        : payload.type === 'issue'
        ? Math.min(0, payload.quantityDelta)
        : payload.type === 'return'
        ? Math.max(0, payload.quantityDelta)
        : 0;

    const batch = writeBatch(db);
    const assetUpdate: Record<string, unknown> = {
      status: payload.newStatus,
      locationId: payload.toLocationId || currentAsset?.locationId || payload.fromLocationId,
      locationName: sanitizeText(
        payload.toLocationName || currentAsset?.locationName || payload.fromLocationName,
        SCHEMA_LIMITS.locationNameMax
      ),
      assignedTo: sanitizeText(
        payload.type === 'issue'
          ? payload.custodianName
          : payload.type === 'return' || payload.type === 'grn'
          ? ''
          : currentAsset?.assignedTo || payload.custodianName,
        SCHEMA_LIMITS.assignedToMax
      ),
      expectedReturnDate:
        payload.type === 'issue'
          ? sanitizeText(payload.expectedReturnDate || '', SCHEMA_LIMITS.warrantyMax)
          : payload.type === 'return' || payload.type === 'grn'
          ? ''
          : currentAsset?.expectedReturnDate || '',
      lastMovementAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (payload.condition) assetUpdate.condition = payload.condition;
    if (payload.type === 'audit') assetUpdate.lastAuditedAt = serverTimestamp();

    if (payload.subscriberId !== undefined) {
      assetUpdate.subscriberId = sanitizeText(payload.subscriberId, SCHEMA_LIMITS.subscriberIdMax);
    }
    if (payload.subscriberName !== undefined) {
      assetUpdate.subscriberName = sanitizeText(payload.subscriberName, SCHEMA_LIMITS.subscriberNameMax);
    }
    if (payload.subscriberPhone !== undefined) {
      assetUpdate.subscriberPhone = sanitizeText(payload.subscriberPhone, SCHEMA_LIMITS.subscriberPhoneMax);
    }
    if (payload.ponPort !== undefined) {
      assetUpdate.ponPort = sanitizeText(payload.ponPort, SCHEMA_LIMITS.ponPortMax);
    }
    if (payload.cpeStage) {
      assetUpdate.cpeStage = payload.cpeStage;
    } else if (payload.type === 'return' && currentAsset?.category === 'cpe') {
      assetUpdate.cpeStage = 'needs_testing';
    } else if (payload.type === 'issue' && payload.subscriberId) {
      assetUpdate.cpeStage = 'deployed';
    }
    if (payload.accessoriesChecked && payload.accessoriesChecked.length > 0) {
      assetUpdate.accessoriesChecked = payload.accessoriesChecked.slice(0, 10);
    }

    batch.update(doc(db, 'assets', payload.assetId), assetUpdate);
    if (stockDelta !== 0) {
      batch.stock(doc(db, 'assets', payload.assetId), stockDelta, {min: 0, max: 100000});
    }

    batch.set(doc(db, 'movements', movementId), {
      assetId: payload.assetId,
      assetTag: sanitizeText(payload.assetTag, SCHEMA_LIMITS.assetTagMax),
      type: payload.type,
      quantityDelta: payload.quantityDelta,
      fromLocationId: sanitizeText(payload.fromLocationId, 128),
      fromLocationName: sanitizeText(payload.fromLocationName, SCHEMA_LIMITS.locationNameMax),
      toLocationId: sanitizeText(payload.toLocationId, 128),
      toLocationName: sanitizeText(payload.toLocationName, SCHEMA_LIMITS.locationNameMax),
      custodianName: sanitizeText(payload.custodianName, SCHEMA_LIMITS.assignedToMax),
      referenceNo: sanitizeText(payload.referenceNo, 40),
      serialNumber: sanitizeText(payload.serialNumber, SCHEMA_LIMITS.serialMax),
      notes: sanitizeText(payload.notes, SCHEMA_LIMITS.movementNotesMax),
      batchId: sanitizeText(payload.batchId || '', 64),
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return {movementId};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `movements/${movementId}`);
  }
}

export async function commitBatchMovements(
  items: MovementPayload[],
  assetsMap: Map<string, AssetRecord>,
  actor: ActorInfo
): Promise<number> {
  if (items.length === 0) return 0;
  try {
    const batch = writeBatch(db);
    for (const payload of items) {
      const current = assetsMap.get(payload.assetId);
      const stockDelta =
        payload.type === 'grn'
          ? Math.max(0, payload.quantityDelta)
          : payload.type === 'issue'
          ? Math.min(0, payload.quantityDelta)
          : payload.type === 'return'
          ? Math.max(0, payload.quantityDelta)
          : 0;

      const updateObj: Record<string, unknown> = {
        status: payload.newStatus,
        locationId: payload.toLocationId || current?.locationId || payload.fromLocationId,
        locationName: sanitizeText(payload.toLocationName || current?.locationName || '', SCHEMA_LIMITS.locationNameMax),
        lastMovementAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (payload.type === 'audit') updateObj.lastAuditedAt = serverTimestamp();
      if (payload.type === 'return' || payload.type === 'grn') {
        updateObj.assignedTo = '';
        updateObj.expectedReturnDate = '';
      }
      batch.update(doc(db, 'assets', payload.assetId), updateObj);
      if (stockDelta !== 0) {
        batch.stock(doc(db, 'assets', payload.assetId), stockDelta, {min: 0, max: 100000});
      }

      batch.set(doc(db, 'movements', createClientId()), {
        assetId: payload.assetId,
        assetTag: sanitizeText(payload.assetTag, SCHEMA_LIMITS.assetTagMax),
        type: payload.type,
        quantityDelta: payload.quantityDelta,
        fromLocationId: sanitizeText(payload.fromLocationId, 128),
        fromLocationName: sanitizeText(payload.fromLocationName, SCHEMA_LIMITS.locationNameMax),
        toLocationId: sanitizeText(payload.toLocationId, 128),
        toLocationName: sanitizeText(payload.toLocationName, SCHEMA_LIMITS.locationNameMax),
        custodianName: sanitizeText(payload.custodianName, SCHEMA_LIMITS.assignedToMax),
        referenceNo: sanitizeText(payload.referenceNo, 40),
        serialNumber: sanitizeText(payload.serialNumber, SCHEMA_LIMITS.serialMax),
        notes: sanitizeText(payload.notes, SCHEMA_LIMITS.movementNotesMax),
        batchId: sanitizeText(payload.batchId || '', 64),
        workspaceId: WORKSPACE_ID,
        actorUid: actor.uid,
        actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
        createdAt: serverTimestamp(),
      });
    }
    await batch.commit();
    return items.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'movements/batch');
  }
}

export async function updateAssetAdmin(
  assetId: string,
  updates: {
    name: string;
    manufacturer: string;
    model: string;
    serialNumber: string;
    secondarySerial?: string;
    macAddress?: string;
    gponSn?: string;
    ponPort?: string;
    subscriberId?: string;
    subscriberName?: string;
    subscriberPhone?: string;
    unitType?: AssetUnitType;
    cpeStage?: CpeStage;
    manufactureDate?: string;
    condition: AssetCondition;
    warrantyEnd: string;
    expectedReturnDate?: string;
    minStock?: number;
    notes: string;
    status: AssetStatus;
    quantity: number;
    locationId: string;
    locationName: string;
    assignedTo: string;
  },
  actor: ActorInfo
): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'assets', assetId));
    const before = snap.exists() ? (snap.data() as AssetRecord) : undefined;
    const data: Record<string, unknown> = {
      name: sanitizeText(updates.name, SCHEMA_LIMITS.nameMax),
      manufacturer: sanitizeText(updates.manufacturer, SCHEMA_LIMITS.manufacturerMax),
      model: sanitizeText(updates.model, SCHEMA_LIMITS.modelMax),
      serialNumber: sanitizeText(updates.serialNumber, SCHEMA_LIMITS.serialMax),
      condition: updates.condition,
      warrantyEnd: sanitizeText(updates.warrantyEnd, SCHEMA_LIMITS.warrantyMax),
      expectedReturnDate: sanitizeText(updates.expectedReturnDate || '', SCHEMA_LIMITS.warrantyMax),
      notes: sanitizeText(updates.notes, SCHEMA_LIMITS.notesMax),
      status: updates.status,
      quantity: Math.max(0, Math.min(100000, Math.round(updates.quantity))),
      locationId: updates.locationId,
      locationName: sanitizeText(updates.locationName, SCHEMA_LIMITS.locationNameMax),
      assignedTo: sanitizeText(updates.assignedTo, SCHEMA_LIMITS.assignedToMax),
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.minStock === 'number' && !Number.isNaN(updates.minStock)) {
      data.minStock = Math.max(0, Math.min(100000, Math.round(updates.minStock)));
    }
    if (updates.secondarySerial !== undefined) data.secondarySerial = sanitizeText(updates.secondarySerial, SCHEMA_LIMITS.serialMax);
    if (updates.macAddress !== undefined) data.macAddress = sanitizeText(updates.macAddress.toUpperCase(), SCHEMA_LIMITS.macMax);
    if (updates.gponSn !== undefined) data.gponSn = sanitizeText(updates.gponSn.toUpperCase(), SCHEMA_LIMITS.gponMax);
    if (updates.ponPort !== undefined) data.ponPort = sanitizeText(updates.ponPort, SCHEMA_LIMITS.ponPortMax);
    if (updates.subscriberId !== undefined) data.subscriberId = sanitizeText(updates.subscriberId, SCHEMA_LIMITS.subscriberIdMax);
    if (updates.subscriberName !== undefined) data.subscriberName = sanitizeText(updates.subscriberName, SCHEMA_LIMITS.subscriberNameMax);
    if (updates.subscriberPhone !== undefined) data.subscriberPhone = sanitizeText(updates.subscriberPhone, SCHEMA_LIMITS.subscriberPhoneMax);
    if (updates.unitType) data.unitType = updates.unitType;
    if (updates.cpeStage) data.cpeStage = updates.cpeStage;
    if (updates.manufactureDate !== undefined) data.manufactureDate = sanitizeText(updates.manufactureDate, SCHEMA_LIMITS.warrantyMax);

    const batch = writeBatch(db);
    batch.update(doc(db, 'assets', assetId), data);

    // Admin edits that change stock or status must leave a ledger trail.
    if (before) {
      const qtyBefore = Number(before.quantity) || 0;
      const qtyAfter = Number(data.quantity) || 0;
      const delta = qtyAfter - qtyBefore;
      if (delta !== 0 || before.status !== updates.status) {
        batch.set(doc(db, 'movements', createClientId()), {
          assetId,
          assetTag: before.assetTag,
          type: 'adjustment',
          quantityDelta: delta,
          fromLocationId: before.locationId,
          fromLocationName: before.locationName,
          toLocationId: updates.locationId,
          toLocationName: sanitizeText(updates.locationName, SCHEMA_LIMITS.locationNameMax),
          custodianName: '',
          referenceNo: `ADJ-${createClientId().slice(0, 8).toUpperCase()}`,
          serialNumber: before.serialNumber,
          notes: sanitizeText(
            `Admin edit: qty ${qtyBefore} → ${qtyAfter}, status ${before.status} → ${updates.status}`,
            SCHEMA_LIMITS.movementNotesMax
          ),
          batchId: '',
          workspaceId: WORKSPACE_ID,
          actorUid: actor.uid,
          actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
          createdAt: serverTimestamp(),
        });
      }
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function bulkImportAssets(
  rows: RegisterAssetPayload[],
  actor: ActorInfo
): Promise<number> {
  if (rows.length === 0) return 0;
  const chunkSize = 80;
  let imported = 0;
  try {
    for (let i = 0; i < rows.length; i += chunkSize) {
      const slice = rows.slice(i, i + chunkSize);
      const batch = writeBatch(db);
      for (const payload of slice) {
        const assetId = createClientId();
        const assetTag = normalizeAssetTag(payload.assetTag);
        const safeQty = clampQuantity(payload.quantity);
        const locationName = sanitizeText(payload.locationName, SCHEMA_LIMITS.locationNameMax);
        const serialNumber = sanitizeText(payload.serialNumber, SCHEMA_LIMITS.serialMax);

        batch.set(doc(db, 'assets', assetId), {
          assetTag,
          qrPayload: sanitizeText(payload.qrPayload || makeQrPayload(assetTag), SCHEMA_LIMITS.qrPayloadMax),
          name: sanitizeText(payload.name, SCHEMA_LIMITS.nameMax),
          category: payload.category,
          manufacturer: sanitizeText(payload.manufacturer, SCHEMA_LIMITS.manufacturerMax),
          model: sanitizeText(payload.model, SCHEMA_LIMITS.modelMax),
          serialNumber,
          isSerialized: Boolean(payload.isSerialized),
          quantity: safeQty,
          status: 'available' as AssetStatus,
          locationId: payload.locationId,
          locationName,
          assignedTo: '',
          condition: payload.condition,
          warrantyEnd: sanitizeText(payload.warrantyEnd, SCHEMA_LIMITS.warrantyMax),
          expectedReturnDate: '',
          ...(typeof payload.minStock === 'number' && payload.minStock >= 0
            ? {minStock: Math.min(100000, Math.round(payload.minStock))}
            : {}),
          ...buildOptionalIspFields(payload),
          notes: sanitizeText(payload.notes, SCHEMA_LIMITS.notesMax),
          workspaceId: WORKSPACE_ID,
          createdBy: actor.uid,
          lastMovementAt: serverTimestamp(),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'movements', createClientId()), {
          assetId,
          assetTag,
          type: 'grn',
          quantityDelta: safeQty,
          fromLocationId: '',
          fromLocationName: 'CSV Bulk Import',
          toLocationId: payload.locationId,
          toLocationName: locationName,
          custodianName: '',
          referenceNo: sanitizeText(payload.referenceNo, 40),
          serialNumber,
          notes: 'Imported via CSV bulk intake',
          batchId: 'CSV-IMPORT',
          workspaceId: WORKSPACE_ID,
          actorUid: actor.uid,
          actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
          createdAt: serverTimestamp(),
        });

        if (actor.isAdmin && typeof payload.unitCost === 'number' && payload.unitCost >= 0) {
          batch.set(doc(db, 'asset_financials', assetId), {
            assetId,
            unitCost: Math.min(10000000, Math.max(0, Number(payload.unitCost))),
            currency: (payload.currency || 'NPR') as CurrencyCode,
            vendor: sanitizeText(payload.vendor || '', SCHEMA_LIMITS.vendorMax),
            poNumber: sanitizeText(payload.poNumber || '', SCHEMA_LIMITS.poMax),
            purchaseDate: localDateIso(),
            updatedBy: actor.uid,
            updatedAt: serverTimestamp(),
          });
        }
        imported += 1;
      }
      await batch.commit();
    }
    return imported;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'assets/csv_import');
  }
}

export async function deleteAssetAdmin(assetId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'assets', assetId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `assets/${assetId}`);
  }
}

export async function saveAssetFinancial(
  assetId: string,
  data: {
    unitCost: number;
    landedCostExtra?: number;
    retailPrice?: number;
    dealerPrice?: number;
    corporatePrice?: number;
    currency: CurrencyCode;
    vendor: string;
    poNumber: string;
    purchaseDate: string;
  },
  actorUid: string
): Promise<void> {
  try {
    await setDoc(doc(db, 'asset_financials', assetId), {
      assetId,
      unitCost: Math.max(0, Math.min(10000000, Number(data.unitCost) || 0)),
      ...(typeof data.landedCostExtra === 'number' && data.landedCostExtra >= 0
        ? {landedCostExtra: Math.min(10000000, data.landedCostExtra)}
        : {}),
      ...(typeof data.retailPrice === 'number' && data.retailPrice >= 0
        ? {retailPrice: Math.min(10000000, data.retailPrice)}
        : {}),
      ...(typeof data.dealerPrice === 'number' && data.dealerPrice >= 0
        ? {dealerPrice: Math.min(10000000, data.dealerPrice)}
        : {}),
      ...(typeof data.corporatePrice === 'number' && data.corporatePrice >= 0
        ? {corporatePrice: Math.min(10000000, data.corporatePrice)}
        : {}),
      currency: data.currency,
      vendor: sanitizeText(data.vendor, SCHEMA_LIMITS.vendorMax),
      poNumber: sanitizeText(data.poNumber, SCHEMA_LIMITS.poMax),
      purchaseDate: sanitizeText(data.purchaseDate, 20),
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `asset_financials/${assetId}`);
  }
}

// --- ISP Device Swap, CPE Refurb, RMA, BOM Kits & Quotes/POs ---

export async function swapCustomerDevice(
  faultyAsset: AssetRecord,
  spareAsset: AssetRecord,
  faultReason: string,
  returnLocation: LocationRecord,
  openRmaTicket: boolean,
  refNo: string,
  actor: ActorInfo
): Promise<{ticketNo?: string}> {
  const batchId = `SWP-${createClientId().slice(0, 6).toUpperCase()}`;
  const ticketNo = openRmaTicket ? await nextDocNumber('RMA') : undefined;
  try {
    const batch = writeBatch(db);
    // 1. Pull faulty CPE to repair/testing
    batch.update(doc(db, 'assets', faultyAsset.id), {
      status: 'maintenance',
      cpeStage: 'needs_testing',
      locationId: returnLocation.id,
      locationName: sanitizeText(returnLocation.name, SCHEMA_LIMITS.locationNameMax),
      assignedTo: '',
      subscriberId: '',
      subscriberName: '',
      subscriberPhone: '',
      ponPort: '',
      lastMovementAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'movements', createClientId()), {
      assetId: faultyAsset.id,
      assetTag: faultyAsset.assetTag,
      type: 'maintenance',
      quantityDelta: 0,
      fromLocationId: faultyAsset.locationId,
      fromLocationName: faultyAsset.locationName,
      toLocationId: returnLocation.id,
      toLocationName: sanitizeText(returnLocation.name, SCHEMA_LIMITS.locationNameMax),
      custodianName: faultyAsset.subscriberName || faultyAsset.assignedTo || '',
      referenceNo: sanitizeText(refNo, 40),
      serialNumber: faultyAsset.serialNumber,
      notes: sanitizeText(`Swapped out with ${spareAsset.assetTag}. Fault: ${faultReason}`, SCHEMA_LIMITS.movementNotesMax),
      batchId,
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });

    // 2. Deploy spare CPE to same subscriber
    batch.update(doc(db, 'assets', spareAsset.id), {
      status: 'assigned',
      cpeStage: 'deployed',
      assignedTo: faultyAsset.assignedTo || faultyAsset.subscriberName || '',
      subscriberId: faultyAsset.subscriberId || '',
      subscriberName: faultyAsset.subscriberName || '',
      subscriberPhone: faultyAsset.subscriberPhone || '',
      ponPort: faultyAsset.ponPort || '',
      lastMovementAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'movements', createClientId()), {
      assetId: spareAsset.id,
      assetTag: spareAsset.assetTag,
      type: 'issue',
      quantityDelta: 1,
      fromLocationId: spareAsset.locationId,
      fromLocationName: spareAsset.locationName,
      toLocationId: spareAsset.locationId,
      toLocationName: spareAsset.locationName,
      custodianName: faultyAsset.subscriberName || faultyAsset.assignedTo || '',
      referenceNo: sanitizeText(refNo, 40),
      serialNumber: spareAsset.serialNumber,
      notes: sanitizeText(`Replacement swap for ${faultyAsset.assetTag} (${faultyAsset.subscriberId || 'subscriber'})`, SCHEMA_LIMITS.movementNotesMax),
      batchId,
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });

    if (openRmaTicket && ticketNo) {
      batch.set(doc(db, 'service_tickets', createClientId()), {
        ticketNo,
        assetId: faultyAsset.id,
        assetTag: faultyAsset.assetTag,
        assetName: faultyAsset.name,
        customerName: faultyAsset.subscriberName || faultyAsset.assignedTo || '',
        customerPhone: faultyAsset.subscriberPhone || '',
        subscriberId: faultyAsset.subscriberId || '',
        faultDescription: sanitizeText(faultReason || 'Device swapped during field visit', 400),
        distributorName: '',
        replacementTag: spareAsset.assetTag,
        status: 'received',
        underWarranty: Boolean(faultyAsset.warrantyEnd && faultyAsset.warrantyEnd >= localDateIso()),
        workspaceId: WORKSPACE_ID,
        createdBy: actor.uid,
        createdByName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return {ticketNo};
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'assets/swap');
  }
}

export async function updateCpeStage(
  asset: AssetRecord,
  nextStage: CpeStage,
  actor: ActorInfo
): Promise<void> {
  try {
    const nextStatus: AssetStatus =
      nextStage === 'refurbished'
        ? 'available'
        : nextStage === 'scrap' && actor.isAdmin
        ? 'retired'
        : nextStage === 'needs_testing'
        ? 'maintenance'
        : asset.status;
    await updateDoc(doc(db, 'assets', asset.id), {
      cpeStage: nextStage,
      status: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function createServiceTicket(
  input: {
    asset: AssetRecord;
    customerName: string;
    customerPhone: string;
    subscriberId: string;
    faultDescription: string;
    distributorName: string;
    underWarranty: boolean;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const ticketNo = await nextDocNumber('RMA');
  try {
    await setDoc(doc(db, 'service_tickets', id), {
      ticketNo,
      assetId: input.asset.id,
      assetTag: input.asset.assetTag,
      assetName: input.asset.name,
      customerName: sanitizeText(input.customerName, 80),
      customerPhone: sanitizeText(input.customerPhone, 32),
      subscriberId: sanitizeText(input.subscriberId, 48),
      faultDescription: sanitizeText(input.faultDescription, 400),
      distributorName: sanitizeText(input.distributorName, 80),
      replacementTag: '',
      status: 'received' as ServiceTicketStatus,
      underWarranty: Boolean(input.underWarranty),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdByName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return ticketNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `service_tickets/${id}`);
  }
}

export async function updateServiceTicket(
  ticketId: string,
  updates: {
    status: ServiceTicketStatus;
    distributorName: string;
    replacementTag: string;
    faultDescription: string;
    laborCharge?: number;
    photoEvidenceUrl?: string;
  }
): Promise<void> {
  try {
    const patch: Record<string, unknown> = {
      status: updates.status,
      distributorName: sanitizeText(updates.distributorName, 80),
      replacementTag: sanitizeText(updates.replacementTag, 32),
      faultDescription: sanitizeText(updates.faultDescription, 400),
      updatedAt: serverTimestamp(),
    };
    if (typeof updates.laborCharge === 'number' && !Number.isNaN(updates.laborCharge)) {
      patch.laborCharge = Math.max(0, Math.min(1000000, updates.laborCharge));
    }
    if (updates.photoEvidenceUrl && updates.photoEvidenceUrl.length <= 140000) {
      patch.photoEvidenceUrl = updates.photoEvidenceUrl;
    }
    await updateDoc(doc(db, 'service_tickets', ticketId), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `service_tickets/${ticketId}`);
  }
}

export async function deductRepairPartOnTicket(
  ticket: ServiceTicketRecord,
  partAsset: AssetRecord,
  qty: number,
  refNo: string,
  actor: ActorInfo
): Promise<void> {
  const safeQty = Math.max(1, Math.round(qty));
  const existingParts: RepairPartItem[] = Array.isArray(ticket.partsUsed) ? [...ticket.partsUsed] : [];
  existingParts.push({
    assetId: partAsset.id,
    assetTag: partAsset.assetTag,
    name: partAsset.name,
    qty: safeQty,
  });
  try {
    const batch = writeBatch(db);
    batch.stock(doc(db, 'assets', partAsset.id), -safeQty, {min: 0, max: 100000});
    batch.update(doc(db, 'assets', partAsset.id), {
      lastMovementAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'movements', createClientId()), {
      assetId: partAsset.id,
      assetTag: partAsset.assetTag,
      type: 'maintenance',
      quantityDelta: -safeQty,
      fromLocationId: partAsset.locationId,
      fromLocationName: partAsset.locationName,
      toLocationId: partAsset.locationId,
      toLocationName: partAsset.locationName,
      custodianName: ticket.customerName || ticket.ticketNo,
      referenceNo: sanitizeText(refNo, 40),
      serialNumber: partAsset.serialNumber,
      notes: sanitizeText(`Spare part used on ${ticket.ticketNo} (${ticket.assetTag})`, SCHEMA_LIMITS.movementNotesMax),
      batchId: ticket.ticketNo,
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
    });
    batch.update(doc(db, 'service_tickets', ticket.id), {
      partsUsed: existingParts.slice(0, 20),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `service_tickets/${ticket.id}`);
  }
}

export async function deleteServiceTicket(ticketId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'service_tickets', ticketId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `service_tickets/${ticketId}`);
  }
}

export async function createBundleKit(
  input: {name: string; kitType: BundleKitType; description: string; items: BundleKitItem[]},
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'bundle_kits', id), {
      name: sanitizeText(input.name, 100),
      kitType: input.kitType,
      description: sanitizeText(input.description, 240),
      items: input.items.slice(0, 30),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bundle_kits/${id}`);
  }
}

export async function deleteBundleKit(kitId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bundle_kits', kitId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bundle_kits/${kitId}`);
  }
}

export async function executeBundleKit(
  kit: BundleKitRecord,
  assetsMap: Map<string, AssetRecord>,
  recipient: string,
  subscriberId: string,
  refNo: string,
  actor: ActorInfo
): Promise<MovementPayload[]> {
  const batchId = `KIT-${createClientId().slice(0, 6).toUpperCase()}`;
  const payloads: MovementPayload[] = [];
  for (const item of kit.items) {
    const asset = assetsMap.get(item.assetId);
    if (!asset) continue;
    payloads.push({
      assetId: asset.id,
      assetTag: asset.assetTag,
      assetName: asset.name,
      serialNumber: asset.serialNumber,
      type: 'issue',
      quantityDelta: -Math.max(1, item.qty),
      newStatus: asset.isSerialized ? 'assigned' : asset.status,
      fromLocationId: asset.locationId,
      fromLocationName: asset.locationName,
      toLocationId: asset.locationId,
      toLocationName: asset.locationName,
      custodianName: recipient || subscriberId || kit.name,
      subscriberId: subscriberId || asset.subscriberId || '',
      notes: `BOM Kit "${kit.name}"${subscriberId ? ` · PPPoE ${subscriberId}` : ''}`,
      referenceNo: refNo,
      batchId,
    });
  }
  await commitBatchMovements(payloads, assetsMap, actor);
  return payloads;
}

export async function createCommercialOrder(
  input: {
    docType: CommercialDocType;
    partyName: string;
    partyPhone: string;
    currency: CurrencyCode;
    vatRate: number;
    paymentMethod?: PaymentMethod;
    paidAmount?: number;
    freightCostTotal?: number;
    customsDocRef?: string;
    batchGroup?: string;
    notes: string;
    items: CommercialOrderItem[];
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const docNo = await nextDocNumber(input.docType === 'quote' ? 'QTN' : 'PO');
  const subtotal = input.items.reduce((sum, i) => sum + i.qty * i.unitRate, 0);
  const totalAmount = subtotal * (1 + Math.max(0, input.vatRate) / 100);
  try {
    const payload: Record<string, unknown> = {
      docNo,
      docType: input.docType,
      partyName: sanitizeText(input.partyName, 100),
      partyPhone: sanitizeText(input.partyPhone, 32),
      currency: input.currency,
      vatRate: Math.max(0, Math.min(50, input.vatRate)),
      subtotal: Number(subtotal.toFixed(2)),
      totalAmount: Number(totalAmount.toFixed(2)),
      status: 'draft' as CommercialDocStatus,
      notes: sanitizeText(input.notes, 400),
      items: input.items.slice(0, 40),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.paymentMethod) payload.paymentMethod = input.paymentMethod;
    if (typeof input.paidAmount === 'number' && input.paidAmount >= 0) {
      payload.paidAmount = Math.min(100000000, input.paidAmount);
    }
    if (typeof input.freightCostTotal === 'number' && input.freightCostTotal >= 0) {
      payload.freightCostTotal = Math.min(10000000, input.freightCostTotal);
    }
    if (input.customsDocRef?.trim()) {
      payload.customsDocRef = sanitizeText(input.customsDocRef, 120);
    }
    if (input.batchGroup?.trim()) {
      payload.batchGroup = sanitizeText(input.batchGroup, 64);
    }
    await setDoc(doc(db, 'quotes', id), payload);
    return docNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `quotes/${id}`);
  }
}

export async function updateCommercialOrderStatus(
  orderId: string,
  status: CommercialDocStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'quotes', orderId), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `quotes/${orderId}`);
  }
}

export async function deleteCommercialOrder(orderId: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'quotes', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `quotes/${orderId}`);
  }
}

export async function fulfillCommercialOrder(
  order: CommercialOrderRecord,
  assetsMap: Map<string, AssetRecord>,
  refNo: string,
  actor: ActorInfo
): Promise<MovementPayload[]> {
  const isPo = order.docType === 'po';
  const batchId = `${isPo ? 'PO' : 'QTN'}-${order.docNo}`;
  const payloads: MovementPayload[] = [];
  for (const item of order.items) {
    const asset = assetsMap.get(item.assetId);
    if (!asset) continue;
    payloads.push({
      assetId: asset.id,
      assetTag: asset.assetTag,
      assetName: asset.name,
      serialNumber: asset.serialNumber,
      type: isPo ? 'grn' : 'issue',
      quantityDelta: isPo ? Math.max(1, item.qty) : -Math.max(1, item.qty),
      newStatus: isPo ? 'available' : asset.isSerialized ? 'assigned' : asset.status,
      fromLocationId: asset.locationId,
      fromLocationName: isPo ? order.partyName : asset.locationName,
      toLocationId: asset.locationId,
      toLocationName: isPo ? asset.locationName : order.partyName,
      custodianName: isPo ? '' : order.partyName,
      notes: `${isPo ? 'PO Received' : 'Quote Dispatched'} (${order.docNo})`,
      referenceNo: refNo,
      batchId,
    });
  }
  if (payloads.length > 0) {
    await commitBatchMovements(payloads, assetsMap, actor);
  }
  await updateCommercialOrderStatus(order.id, isPo ? 'received' : 'dispatched');
  return payloads;
}

export async function submitAdjustmentRequest(
  payload: AdjustmentRequestPayload,
  actor: ActorInfo
): Promise<string> {
  const reqId = createClientId();
  try {
    await setDoc(doc(db, 'adjustment_requests', reqId), {
      assetId: payload.assetId,
      assetTag: sanitizeText(payload.assetTag, SCHEMA_LIMITS.assetTagMax),
      requestType: payload.requestType,
      reason: sanitizeText(payload.reason, SCHEMA_LIMITS.reasonMax),
      proposedQtyDelta: Math.max(-100000, Math.min(100000, Math.round(payload.proposedQtyDelta))),
      proposedStatus: payload.proposedStatus,
      status: 'pending',
      requestedBy: actor.uid,
      requestedByName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      reviewNote: '',
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reqId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `adjustment_requests/${reqId}`);
  }
}

export async function reviewAdjustmentRequest(
  req: AdjustmentRequestRecord,
  asset: AssetRecord | undefined,
  decision: 'approved' | 'rejected',
  reviewNote: string,
  referenceNo: string,
  actor: ActorInfo
): Promise<void> {
  try {
    if (req.status !== 'pending') {
      throw new Error(`Request ${req.assetTag} was already ${req.status}.`);
    }
    const batch = writeBatch(db);
    batch.update(doc(db, 'adjustment_requests', req.id), {
      status: decision,
      reviewedBy: actor.uid,
      reviewedAt: serverTimestamp(),
      reviewNote: sanitizeText(reviewNote, SCHEMA_LIMITS.reviewNoteMax),
      updatedAt: serverTimestamp(),
    });

    if (decision === 'approved' && asset) {
      const nextStatus: AssetStatus =
        req.requestType === 'retire_asset'
          ? 'retired'
          : req.proposedStatus !== 'unchanged'
          ? (req.proposedStatus as AssetStatus)
          : asset.status;
      batch.update(doc(db, 'assets', asset.id), {
        status: nextStatus,
        assignedTo: nextStatus === 'retired' ? '' : asset.assignedTo,
        lastMovementAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (req.proposedQtyDelta !== 0) {
        batch.stock(doc(db, 'assets', asset.id), req.proposedQtyDelta, {min: 0, max: 100000});
      }

      batch.set(doc(db, 'movements', createClientId()), {
        assetId: asset.id,
        assetTag: asset.assetTag,
        type: req.requestType === 'retire_asset' ? 'retire' : 'adjustment',
        quantityDelta: req.proposedQtyDelta,
        fromLocationId: asset.locationId,
        fromLocationName: asset.locationName,
        toLocationId: asset.locationId,
        toLocationName: asset.locationName,
        custodianName: '',
        referenceNo: sanitizeText(referenceNo, 40),
        serialNumber: asset.serialNumber,
        notes: sanitizeText(`Approved: ${req.reason}${reviewNote ? ` — ${reviewNote}` : ''}`, SCHEMA_LIMITS.movementNotesMax),
        batchId: '',
        workspaceId: WORKSPACE_ID,
        actorUid: actor.uid,
        actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
        createdAt: serverTimestamp(),
      });
    }

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `adjustment_requests/${req.id}`);
  }
}

export async function createLocation(input: {
  name: string;
  code: string;
  type: LocationType;
  address: string;
  lat?: number;
  lng?: number;
  minStockDefault?: number;
}): Promise<string> {
  const id = createClientId();
  try {
    const payload: Record<string, unknown> = {
      name: sanitizeText(input.name, SCHEMA_LIMITS.locationNameMax),
      code: normalizeLocationCode(input.code),
      type: input.type,
      address: sanitizeText(input.address, SCHEMA_LIMITS.addressMax),
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof input.lat === 'number' && !Number.isNaN(input.lat)) payload.lat = input.lat;
    if (typeof input.lng === 'number' && !Number.isNaN(input.lng)) payload.lng = input.lng;
    if (typeof input.minStockDefault === 'number' && !Number.isNaN(input.minStockDefault)) {
      payload.minStockDefault = Math.max(0, Math.round(input.minStockDefault));
    }
    await setDoc(doc(db, 'locations', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `locations/${id}`);
  }
}

export async function updateLocation(
  id: string,
  input: {
    name: string;
    code: string;
    type: LocationType;
    address: string;
    lat?: number;
    lng?: number;
    minStockDefault?: number;
  }
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      name: sanitizeText(input.name, SCHEMA_LIMITS.locationNameMax),
      code: normalizeLocationCode(input.code),
      type: input.type,
      address: sanitizeText(input.address, SCHEMA_LIMITS.addressMax),
      updatedAt: serverTimestamp(),
    };
    if (typeof input.lat === 'number' && !Number.isNaN(input.lat)) payload.lat = input.lat;
    if (typeof input.lng === 'number' && !Number.isNaN(input.lng)) payload.lng = input.lng;
    if (typeof input.minStockDefault === 'number' && !Number.isNaN(input.minStockDefault)) {
      payload.minStockDefault = Math.max(0, Math.round(input.minStockDefault));
    }
    await updateDoc(doc(db, 'locations', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `locations/${id}`);
  }
}

export async function deleteLocation(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'locations', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `locations/${id}`);
  }
}

export async function updateUserRole(
  targetUser: UserProfile,
  nextRole: UserRole,
  actorUid: string,
  nextPreset?: RolePreset
): Promise<void> {
  try {
    const batch = writeBatch(db);
    const userPatch: Record<string, unknown> = {
      role: nextRole,
      updatedAt: serverTimestamp(),
    };
    if (nextPreset) userPatch.rolePreset = nextPreset;
    batch.update(doc(db, 'users', targetUser.uid), userPatch);
    if (nextRole === 'admin') {
      batch.set(doc(db, 'admins', targetUser.uid), {
        uid: targetUser.uid,
        email: targetUser.email,
        grantedBy: actorUid,
        grantedAt: serverTimestamp(),
      });
    } else {
      batch.delete(doc(db, 'admins', targetUser.uid));
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${targetUser.uid}`);
  }
}

export async function createAuditSession(input: {
  name: string;
  locationId: string;
  locationName: string;
  expectedCount: number;
  scannedCount: number;
  discrepancyCount: number;
  actor: ActorInfo;
  completed?: boolean;
}): Promise<string> {
  const id = createClientId();
  try {
    const docData: Record<string, unknown> = {
      name: sanitizeText(input.name, 100),
      locationId: input.locationId,
      locationName: sanitizeText(input.locationName, SCHEMA_LIMITS.locationNameMax),
      status: input.completed ? 'completed' : 'in_progress',
      expectedCount: Math.max(0, input.expectedCount),
      scannedCount: Math.max(0, input.scannedCount),
      discrepancyCount: Math.max(0, input.discrepancyCount),
      workspaceId: WORKSPACE_ID,
      startedBy: input.actor.uid,
      startedByName: sanitizeText(input.actor.displayName || input.actor.email, SCHEMA_LIMITS.displayNameMax),
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.completed) docData.completedAt = serverTimestamp();
    await setDoc(doc(db, 'audit_sessions', id), docData);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `audit_sessions/${id}`);
  }
}

// --- Batch 2 Services: Reservations, Evidence, Splices, Maintenance, Settlements, Udharo/EMI, Cashbook, AMC, Thresholds ---

export async function reserveAsset(
  assetId: string,
  reservedFor: string,
  reservedUntil: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      reservedFor: sanitizeText(reservedFor, 80),
      reservedUntil: sanitizeText(reservedUntil, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function attachAssetPhotoEvidence(
  assetId: string,
  photoDataUrl: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      photoEvidenceUrl: photoDataUrl.slice(0, 140000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function createSpliceLog(
  input: {
    closureCode: string;
    locationName: string;
    splitterRatio: SplitterRatio;
    coreColors: string;
    ponPort: string;
    lossDbm: number;
    lat?: number;
    lng?: number;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    const data: Record<string, unknown> = {
      closureCode: sanitizeText(input.closureCode.toUpperCase(), 40),
      locationName: sanitizeText(input.locationName, 100),
      splitterRatio: input.splitterRatio,
      coreColors: sanitizeText(input.coreColors, 160),
      ponPort: sanitizeText(input.ponPort, 48),
      lossDbm: Math.max(-60, Math.min(40, Number(input.lossDbm) || 0)),
      notes: sanitizeText(input.notes, 400),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdByName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof input.lat === 'number' && !Number.isNaN(input.lat)) data.lat = input.lat;
    if (typeof input.lng === 'number' && !Number.isNaN(input.lng)) data.lng = input.lng;
    await setDoc(doc(db, 'splice_logs', id), data);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `splice_logs/${id}`);
  }
}

export async function deleteSpliceLog(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'splice_logs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `splice_logs/${id}`);
  }
}

export async function createMaintenanceTask(
  input: {
    title: string;
    siteName: string;
    taskType: MaintenanceTaskType;
    intervalDays: number;
    nextDueDate: string;
    assignee: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'maintenance_tasks', id), {
      title: sanitizeText(input.title, 100),
      siteName: sanitizeText(input.siteName, 80),
      taskType: input.taskType,
      intervalDays: Math.max(1, Math.min(730, Math.round(input.intervalDays || 30))),
      nextDueDate: sanitizeText(input.nextDueDate, 20),
      lastDoneDate: '',
      assignee: sanitizeText(input.assignee, 80),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `maintenance_tasks/${id}`);
  }
}

export async function completeMaintenanceTask(
  id: string,
  intervalDays: number
): Promise<void> {
  const today = localDateIso();
  const next = new Date();
  next.setDate(next.getDate() + Math.max(1, Math.round(intervalDays || 30)));
  try {
    await updateDoc(doc(db, 'maintenance_tasks', id), {
      lastDoneDate: today,
      nextDueDate: localDateIso(next),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `maintenance_tasks/${id}`);
  }
}

export async function deleteMaintenanceTask(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'maintenance_tasks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `maintenance_tasks/${id}`);
  }
}

export async function createTechSettlement(
  input: {
    techName: string;
    shiftDate: string;
    ontsIssued: number;
    ontsReturned: number;
    fiberMetersUsed: number;
    cashCollected: number;
    currency: CurrencyCode;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'tech_settlements', id), {
      techName: sanitizeText(input.techName, 80),
      shiftDate: sanitizeText(input.shiftDate, 20),
      ontsIssued: Math.max(0, Math.round(input.ontsIssued || 0)),
      ontsReturned: Math.max(0, Math.round(input.ontsReturned || 0)),
      fiberMetersUsed: Math.max(0, Math.round(input.fiberMetersUsed || 0)),
      cashCollected: Math.max(0, Number(input.cashCollected || 0)),
      currency: input.currency,
      status: 'open',
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tech_settlements/${id}`);
  }
}

export async function settleTechShift(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'tech_settlements', id), {
      status: 'settled',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `tech_settlements/${id}`);
  }
}

export async function deleteTechSettlement(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tech_settlements', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tech_settlements/${id}`);
  }
}

export async function createCreditEntry(
  input: {
    partyName: string;
    partyPhone: string;
    kind: 'udharo' | 'emi';
    referenceNo: string;
    totalAmount: number;
    paidAmount: number;
    currency: CurrencyCode;
    dueDate: string;
    monthsTotal?: number;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const total = Math.max(0, Number(input.totalAmount) || 0);
  const paid = Math.max(0, Math.min(total, Number(input.paidAmount) || 0));
  const status: CreditLedgerEntryRecord['status'] =
    paid >= total && total > 0 ? 'paid' : paid > 0 ? 'partial' : 'open';
  const payments: CreditPaymentItem[] =
    paid > 0
      ? [{date: localDateIso(), amount: paid, method: 'cash', note: 'Initial payment'}]
      : [];
  try {
    const data: Record<string, unknown> = {
      partyName: sanitizeText(input.partyName, 100),
      partyPhone: sanitizeText(input.partyPhone, 32),
      kind: input.kind,
      referenceNo: sanitizeText(input.referenceNo, 48),
      totalAmount: Number(total.toFixed(2)),
      paidAmount: Number(paid.toFixed(2)),
      currency: input.currency,
      dueDate: sanitizeText(input.dueDate, 20),
      status,
      payments,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.kind === 'emi' && input.monthsTotal && input.monthsTotal > 0) {
      data.monthsTotal = Math.round(input.monthsTotal);
      data.monthsPaid = paid > 0 ? 1 : 0;
    }
    await setDoc(doc(db, 'credit_ledger', id), data);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `credit_ledger/${id}`);
  }
}

export async function recordCreditPayment(
  entry: CreditLedgerEntryRecord,
  amount: number,
  method: PaymentMethod,
  note: string
): Promise<void> {
  const safeAmt = Math.max(0, Number(amount) || 0);
  if (safeAmt <= 0) return;
  const nextPaid = Math.min(entry.totalAmount, Number((entry.paidAmount + safeAmt).toFixed(2)));
  const nextStatus: CreditLedgerEntryRecord['status'] =
    nextPaid >= entry.totalAmount ? 'paid' : 'partial';
  const nextPayments: CreditPaymentItem[] = [
    ...entry.payments,
    {date: localDateIso(), amount: safeAmt, method, note: sanitizeText(note, 80)},
  ].slice(-40);
  try {
    const patch: Record<string, unknown> = {
      paidAmount: nextPaid,
      status: nextStatus,
      payments: nextPayments,
      updatedAt: serverTimestamp(),
    };
    if (entry.kind === 'emi' && entry.monthsTotal) {
      patch.monthsPaid = Math.min(entry.monthsTotal, (entry.monthsPaid || 0) + 1);
    }
    await updateDoc(doc(db, 'credit_ledger', entry.id), patch);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `credit_ledger/${entry.id}`);
  }
}

export async function deleteCreditEntry(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'credit_ledger', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `credit_ledger/${id}`);
  }
}

export async function createCashbookEntry(
  input: {
    entryDate: string;
    direction: 'in' | 'out';
    method: PaymentMethod;
    amount: number;
    currency: CurrencyCode;
    category: string;
    referenceNo: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'cashbook_entries', id), {
      entryDate: sanitizeText(input.entryDate, 20),
      direction: input.direction,
      method: input.method,
      amount: Math.max(0, Number(input.amount) || 0),
      currency: input.currency,
      category: sanitizeText(input.category || 'Counter Sale', 64),
      referenceNo: sanitizeText(input.referenceNo, 48),
      notes: sanitizeText(input.notes, 240),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cashbook_entries/${id}`);
  }
}

export async function deleteCashbookEntry(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cashbook_entries', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `cashbook_entries/${id}`);
  }
}

export async function createAmcContract(
  input: {
    clientName: string;
    clientPhone: string;
    coveredSerials: string[];
    startDate: string;
    renewalDate: string;
    visitsIncluded: number;
    contractValue?: number;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const today = localDateIso();
  const status = input.renewalDate && input.renewalDate < today ? 'expired' : 'active';
  try {
    const data: Record<string, unknown> = {
      clientName: sanitizeText(input.clientName, 100),
      clientPhone: sanitizeText(input.clientPhone, 32),
      coveredSerials: input.coveredSerials.slice(0, 40),
      startDate: sanitizeText(input.startDate, 20),
      renewalDate: sanitizeText(input.renewalDate, 20),
      visitsIncluded: Math.max(0, Math.round(input.visitsIncluded || 4)),
      visitsUsed: 0,
      status,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (typeof input.contractValue === 'number' && input.contractValue >= 0) {
      data.contractValue = input.contractValue;
    }
    await setDoc(doc(db, 'amc_contracts', id), data);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `amc_contracts/${id}`);
  }
}

export async function logAmcVisit(id: string, nextVisitsUsed: number): Promise<void> {
  try {
    await updateDoc(doc(db, 'amc_contracts', id), {
      visitsUsed: Math.max(0, Math.min(100, Math.round(nextVisitsUsed))),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `amc_contracts/${id}`);
  }
}

export async function deleteAmcContract(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'amc_contracts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `amc_contracts/${id}`);
  }
}

export async function upsertLocationThreshold(
  input: {
    assetId: string;
    assetTag: string;
    locationId: string;
    locationName: string;
    minQty: number;
    maxQty: number;
  },
  actorUid: string
): Promise<void> {
  const id = `${input.locationId}_${input.assetId}`.slice(0, 120);
  try {
    await setDoc(doc(db, 'location_thresholds', id), {
      assetId: input.assetId,
      assetTag: sanitizeText(input.assetTag, 32),
      locationId: input.locationId,
      locationName: sanitizeText(input.locationName, 80),
      minQty: Math.max(0, Math.round(input.minQty || 0)),
      maxQty: Math.max(0, Math.round(input.maxQty || 0)),
      workspaceId: WORKSPACE_ID,
      updatedBy: actorUid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `location_thresholds/${id}`);
  }
}

export async function allocateOrderFreightToAssets(
  order: CommercialOrderRecord,
  financialsMap: Map<string, {unitCost: number; landedCostExtra?: number; currency: CurrencyCode; vendor: string; poNumber: string; purchaseDate: string}>,
  actorUid: string
): Promise<number> {
  const freight = Number(order.freightCostTotal || 0);
  if (freight <= 0 || order.items.length === 0) return 0;
  const totalQty = order.items.reduce((s, i) => s + Math.max(1, i.qty), 0);
  const perUnitExtra = freight / Math.max(1, totalQty);
  let updated = 0;
  try {
    const batch = writeBatch(db);
    for (const item of order.items) {
      const existing = financialsMap.get(item.assetId);
      const baseCost = existing?.unitCost ?? item.unitRate;
      batch.set(doc(db, 'asset_financials', item.assetId), {
        assetId: item.assetId,
        unitCost: Math.max(0, baseCost),
        landedCostExtra: Number(perUnitExtra.toFixed(2)),
        currency: existing?.currency || order.currency,
        vendor: existing?.vendor || order.partyName,
        poNumber: order.docNo,
        purchaseDate: existing?.purchaseDate || localDateIso(),
        updatedBy: actorUid,
        updatedAt: serverTimestamp(),
      });
      updated += 1;
    }
    await batch.commit();
    return updated;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'asset_financials/freight');
  }
}

// --- Batch 3 Services ---

export async function logChangeDiff(
  input: {
    entityType: string;
    entityId: string;
    entityLabel: string;
    summary: string;
    before: Record<string, unknown>;
    after: Record<string, unknown>;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'change_diffs', id), {
      entityType: sanitizeText(input.entityType, 48),
      entityId: sanitizeText(input.entityId, 128),
      entityLabel: sanitizeText(input.entityLabel, 80),
      summary: sanitizeText(input.summary, 200),
      beforeJson: JSON.stringify(input.before).slice(0, 2000),
      afterJson: JSON.stringify(input.after).slice(0, 2000),
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName || actor.email, SCHEMA_LIMITS.displayNameMax),
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Non-blocking audit diff log failure should not disrupt main action
  }
}

export async function publishPublicWarranty(
  asset: AssetRecord,
  entityName: string
): Promise<string> {
  const code = normalizeAssetTag(asset.assetTag) || asset.id.slice(0, 20);
  const rawSerial = asset.serialNumber || '';
  const serialMasked = rawSerial.length > 4 ? `••••${rawSerial.slice(-4)}` : rawSerial;
  try {
    await setDoc(doc(db, 'public_warranty', code), {
      code,
      assetTag: sanitizeText(asset.assetTag, 32),
      name: sanitizeText(asset.name, 120),
      serialMasked: sanitizeText(serialMasked, 40),
      warrantyEnd: sanitizeText(asset.warrantyEnd || '', 20),
      status: asset.status,
      entityName: sanitizeText(entityName || 'TagLedger', 100),
      updatedAt: serverTimestamp(),
    });
    return code;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `public_warranty/${code}`);
  }
}

export async function recordOntSignalReading(
  asset: AssetRecord,
  rxDbm: number,
  txDbm: number | undefined,
  note: string,
  actor: ActorInfo
): Promise<void> {
  const rxNum = Number(rxDbm);
  if (!Number.isFinite(rxNum)) return;
  const safeRx = Math.max(-60, Math.min(20, rxNum));
  const safeTx = typeof txDbm === 'number' && !Number.isNaN(txDbm) ? Math.max(-40, Math.min(20, txDbm)) : undefined;
  const reading: SignalReading = {
    date: localDateIso(),
    rxDbm: Number(safeRx.toFixed(2)),
    ...(safeTx !== undefined ? {txDbm: Number(safeTx.toFixed(2))} : {}),
    ...(note.trim() ? {note: sanitizeText(note, 80)} : {}),
  };
  const nextHistory = [...(asset.signalHistory || []), reading].slice(-20);
  try {
    const patch: Record<string, unknown> = {
      signalRxDbm: reading.rxDbm,
      signalHistory: nextHistory,
      updatedAt: serverTimestamp(),
    };
    if (safeTx !== undefined) patch.signalTxDbm = reading.txDbm;
    await updateDoc(doc(db, 'assets', asset.id), patch);
    await logChangeDiff(
      {
        entityType: 'asset_signal',
        entityId: asset.id,
        entityLabel: asset.assetTag,
        summary: `Signal reading RX ${reading.rxDbm} dBm`,
        before: {rxDbm: asset.signalRxDbm ?? null},
        after: {rxDbm: reading.rxDbm, txDbm: reading.txDbm ?? null},
      },
      actor
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function updateAssetNetworkFields(
  asset: AssetRecord,
  ipAddress: string,
  vlanId: string,
  actor: ActorInfo
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', asset.id), {
      ipAddress: sanitizeText(ipAddress, 48),
      vlanId: sanitizeText(vlanId, 24),
      updatedAt: serverTimestamp(),
    });
    await logChangeDiff(
      {
        entityType: 'asset_network',
        entityId: asset.id,
        entityLabel: asset.assetTag,
        summary: `Updated IP/VLAN (${ipAddress || 'none'} / ${vlanId || 'none'})`,
        before: {ipAddress: asset.ipAddress || '', vlanId: asset.vlanId || ''},
        after: {ipAddress, vlanId},
      },
      actor
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function updateAssetBinAddress(
  asset: AssetRecord,
  binAddress: string,
  actor: ActorInfo
): Promise<void> {
  const normalized = sanitizeText(binAddress.toUpperCase(), 48);
  try {
    await updateDoc(doc(db, 'assets', asset.id), {
      binAddress: normalized,
      updatedAt: serverTimestamp(),
    });
    await logChangeDiff(
      {
        entityType: 'asset_bin',
        entityId: asset.id,
        entityLabel: asset.assetTag,
        summary: `Bin address set to ${normalized || 'cleared'}`,
        before: {binAddress: asset.binAddress || ''},
        after: {binAddress: normalized},
      },
      actor
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function updateAssetSubContractor(
  asset: AssetRecord,
  isSubContractor: boolean,
  subContractorName: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', asset.id), {
      isSubContractor,
      subContractorName: sanitizeText(isSubContractor ? subContractorName : '', 80),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${asset.id}`);
  }
}

export async function assignTicketLoaner(
  ticketId: string,
  loanerAssetId: string,
  loanerAssetTag: string,
  loanerReturned: boolean
): Promise<void> {
  try {
    const snap = await getDoc(doc(db, 'service_tickets', ticketId));
    const prevLoanerId = snap.exists() ? String(snap.data()?.loanerAssetId || '') : '';

    const batch = writeBatch(db);
    batch.update(doc(db, 'service_tickets', ticketId), {
      loanerAssetId: sanitizeText(loanerAssetId, 128),
      loanerAssetTag: sanitizeText(loanerAssetTag, 32),
      loanerReturned,
      updatedAt: serverTimestamp(),
    });
    // Keep the loaner's stock status in sync: the unit is out while loaned,
    // back when returned or when cleared/replaced.
    if (prevLoanerId && (prevLoanerId !== loanerAssetId || loanerReturned)) {
      batch.update(doc(db, 'assets', prevLoanerId), {
        status: 'available',
        updatedAt: serverTimestamp(),
      });
    }
    if (loanerAssetId) {
      batch.update(doc(db, 'assets', loanerAssetId), {
        status: loanerReturned ? 'available' : 'assigned',
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `service_tickets/${ticketId}`);
  }
}

// Fiber Core Continuity / Patch-Panel Map
export async function createFiberPatch(
  input: {
    odfRack: string;
    portLabel: string;
    feederCore: string;
    coreColor: string;
    dbBox: string;
    ponPort: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'fiber_patches', id), {
      odfRack: sanitizeText(input.odfRack.toUpperCase(), 48),
      portLabel: sanitizeText(input.portLabel.toUpperCase(), 32),
      feederCore: sanitizeText(input.feederCore, 48),
      coreColor: sanitizeText(input.coreColor, 32),
      dbBox: sanitizeText(input.dbBox.toUpperCase(), 64),
      ponPort: sanitizeText(input.ponPort, 48),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `fiber_patches/${id}`);
  }
}

export async function deleteFiberPatch(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'fiber_patches', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `fiber_patches/${id}`);
  }
}

// Pole & Route Cut Sheets
export async function createRouteCutSheet(
  input: {
    subscriberId: string;
    subscriberName: string;
    techName: string;
    splitterBox: string;
    estMeters: number;
    poleIds: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const sheetNo = await nextDocNumber('CUT');
  try {
    await setDoc(doc(db, 'route_cut_sheets', id), {
      sheetNo,
      subscriberId: sanitizeText(input.subscriberId, 48),
      subscriberName: sanitizeText(input.subscriberName, 80),
      techName: sanitizeText(input.techName, 80),
      splitterBox: sanitizeText(input.splitterBox, 64),
      estMeters: Math.max(0, Math.min(100000, Math.round(input.estMeters || 0))),
      poleIds: sanitizeText(input.poleIds, 240),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return sheetNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `route_cut_sheets/${id}`);
  }
}

export async function deleteRouteCutSheet(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'route_cut_sheets', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `route_cut_sheets/${id}`);
  }
}

// SLA Outage Timer & Downtime Log
export async function createOutageIncident(
  input: {
    title: string;
    siteName: string;
    slaTargetMinutes: number;
    severity: OutageSeverity;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'outage_incidents', id), {
      title: sanitizeText(input.title, 120),
      siteName: sanitizeText(input.siteName, 80),
      slaTargetMinutes: Math.max(1, Math.min(10080, Math.round(input.slaTargetMinutes || 60))),
      startedAtIso: new Date().toISOString(),
      restoredAtIso: '',
      downtimeMinutes: 0,
      breached: false,
      severity: input.severity,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `outage_incidents/${id}`);
  }
}

export async function restoreOutageIncident(
  id: string,
  startedAtIso: string,
  slaTargetMinutes: number
): Promise<number> {
  const nowIso = new Date().toISOString();
  const mins = Math.max(1, Math.round((new Date(nowIso).getTime() - new Date(startedAtIso).getTime()) / 60000));
  const breached = mins > slaTargetMinutes;
  try {
    await updateDoc(doc(db, 'outage_incidents', id), {
      restoredAtIso: nowIso,
      downtimeMinutes: mins,
      breached,
      updatedAt: serverTimestamp(),
    });
    return mins;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `outage_incidents/${id}`);
  }
}

export async function deleteOutageIncident(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'outage_incidents', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `outage_incidents/${id}`);
  }
}

// Promo Coupons (Admin write)
export async function createPromoCoupon(
  input: {
    code: string;
    label: string;
    discountPct: number;
    flatAmount: number;
    marginFloorPct: number;
    categoryScope: string;
    boundSerial: string;
    expiresAt: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'promo_coupons', id), {
      code: sanitizeText(input.code.toUpperCase(), 32),
      label: sanitizeText(input.label, 100),
      discountPct: Math.max(0, Math.min(90, Number(input.discountPct) || 0)),
      flatAmount: Math.max(0, Math.min(1000000, Number(input.flatAmount) || 0)),
      marginFloorPct: Math.max(0, Math.min(95, Number(input.marginFloorPct) || 0)),
      categoryScope: sanitizeText(input.categoryScope, 32),
      boundSerial: sanitizeText(input.boundSerial, 64),
      expiresAt: sanitizeText(input.expiresAt, 20),
      active: true,
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `promo_coupons/${id}`);
  }
}

export async function togglePromoCoupon(id: string, active: boolean): Promise<void> {
  try {
    await updateDoc(doc(db, 'promo_coupons', id), {
      active,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `promo_coupons/${id}`);
  }
}

export async function deletePromoCoupon(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'promo_coupons', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `promo_coupons/${id}`);
  }
}

// Layaway / Booking Advance Deposits
export async function createLayawayBooking(
  input: {
    customerName: string;
    customerPhone: string;
    assetId: string;
    assetTag: string;
    assetName: string;
    totalAmount: number;
    advancePaid: number;
    currency: CurrencyCode;
    expiresAt: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const bookingNo = await nextDocNumber('BK');
  try {
    await setDoc(doc(db, 'layaway_bookings', id), {
      bookingNo,
      customerName: sanitizeText(input.customerName, 100),
      customerPhone: sanitizeText(input.customerPhone, 32),
      assetId: sanitizeText(input.assetId, 128),
      assetTag: sanitizeText(input.assetTag, 32),
      assetName: sanitizeText(input.assetName, 120),
      totalAmount: Math.max(0, Number(input.totalAmount) || 0),
      advancePaid: Math.max(0, Number(input.advancePaid) || 0),
      currency: input.currency,
      expiresAt: sanitizeText(input.expiresAt, 20),
      status: 'active' as LayawayStatus,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return bookingNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `layaway_bookings/${id}`);
  }
}

export async function updateLayawayBooking(
  id: string,
  patch: {status?: LayawayStatus; advancePaid?: number}
): Promise<void> {
  try {
    const out: Record<string, unknown> = {updatedAt: serverTimestamp()};
    if (patch.status) out.status = patch.status;
    if (typeof patch.advancePaid === 'number' && patch.advancePaid >= 0) out.advancePaid = patch.advancePaid;
    await updateDoc(doc(db, 'layaway_bookings', id), out);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `layaway_bookings/${id}`);
  }
}

export async function deleteLayawayBooking(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'layaway_bookings', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `layaway_bookings/${id}`);
  }
}

// Courier Damage Claims
export async function createCourierClaim(
  input: {
    courierName: string;
    lrAwbNumber: string;
    assetTag: string;
    description: string;
    claimAmount: number;
    currency: CurrencyCode;
    photoEvidenceUrl?: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const claimNo = await nextDocNumber('CLM');
  try {
    const data: Record<string, unknown> = {
      claimNo,
      courierName: sanitizeText(input.courierName, 80),
      lrAwbNumber: sanitizeText(input.lrAwbNumber.toUpperCase(), 64),
      assetTag: sanitizeText(input.assetTag, 32),
      description: sanitizeText(input.description, 400),
      claimAmount: Math.max(0, Number(input.claimAmount) || 0),
      currency: input.currency,
      status: 'filed' as CourierClaimStatus,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (input.photoEvidenceUrl && input.photoEvidenceUrl.length <= 140000) {
      data.photoEvidenceUrl = input.photoEvidenceUrl;
    }
    await setDoc(doc(db, 'courier_claims', id), data);
    return claimNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `courier_claims/${id}`);
  }
}

export async function updateCourierClaimStatus(id: string, status: CourierClaimStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'courier_claims', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `courier_claims/${id}`);
  }
}

export async function deleteCourierClaim(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'courier_claims', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `courier_claims/${id}`);
  }
}

// Vendor RFQ Comparison (Admin-only)
export async function createVendorRfq(
  input: {
    itemName: string;
    assetId: string;
    assetTag: string;
    qty: number;
    currency: CurrencyCode;
    quotes: RfqVendorQuote[];
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const rfqNo = await nextDocNumber('RFQ');
  try {
    await setDoc(doc(db, 'vendor_rfqs', id), {
      rfqNo,
      itemName: sanitizeText(input.itemName, 120),
      assetId: sanitizeText(input.assetId, 128),
      assetTag: sanitizeText(input.assetTag, 32),
      qty: Math.max(1, Math.min(100000, Math.round(input.qty || 1))),
      currency: input.currency,
      quotes: input.quotes.slice(0, 12),
      winnerVendor: '',
      status: 'open',
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return rfqNo;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `vendor_rfqs/${id}`);
  }
}

export async function convertRfqToPo(
  rfq: VendorRfqRecord,
  winner: RfqVendorQuote,
  actor: ActorInfo
): Promise<string> {
  const poNo = await createCommercialOrder(
    {
      docType: 'po',
      partyName: winner.vendorName,
      partyPhone: '',
      currency: rfq.currency,
      vatRate: 13,
      notes: `Awarded from ${rfq.rfqNo} (Lead ${winner.leadDays}d)${winner.note ? ` · ${winner.note}` : ''}`,
      items: [
        {
          assetId: rfq.assetId || createClientId(),
          assetTag: rfq.assetTag || 'RFQ-ITEM',
          name: rfq.itemName,
          qty: rfq.qty,
          unitRate: winner.unitRate,
        },
      ],
    },
    actor
  );
  try {
    await updateDoc(doc(db, 'vendor_rfqs', rfq.id), {
      winnerVendor: sanitizeText(winner.vendorName, 100),
      status: 'converted_po',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `vendor_rfqs/${rfq.id}`);
  }
  return poNo;
}

export async function deleteVendorRfq(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'vendor_rfqs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `vendor_rfqs/${id}`);
  }
}

// Recurring Subscriptions & Licenses
export async function createSubscription(
  input: {
    name: string;
    vendor: string;
    subType: SubscriptionType;
    assignedTo: string;
    renewalDate: string;
    costAmount: number;
    currency: CurrencyCode;
    billingCycle: SubscriptionBillingCycle;
    notes: string;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  const today = localDateIso();
  const status = input.renewalDate && input.renewalDate < today ? 'expired' : 'active';
  try {
    await setDoc(doc(db, 'subscriptions', id), {
      name: sanitizeText(input.name, 100),
      vendor: sanitizeText(input.vendor, 80),
      subType: input.subType,
      assignedTo: sanitizeText(input.assignedTo, 80),
      renewalDate: sanitizeText(input.renewalDate, 20),
      costAmount: Math.max(0, Number(input.costAmount) || 0),
      currency: input.currency,
      billingCycle: input.billingCycle,
      status,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `subscriptions/${id}`);
  }
}

export async function renewSubscription(id: string, billingCycle: SubscriptionBillingCycle): Promise<void> {
  const d = new Date();
  d.setMonth(d.getMonth() + (billingCycle === 'monthly' ? 1 : billingCycle === 'quarterly' ? 3 : 12));
  try {
    await updateDoc(doc(db, 'subscriptions', id), {
      renewalDate: localDateIso(d),
      status: 'active',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `subscriptions/${id}`);
  }
}

export async function deleteSubscription(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'subscriptions', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `subscriptions/${id}`);
  }
}

// Multi-Company Tax Entities
export async function createTaxEntity(
  input: {
    name: string;
    shortCode: string;
    vatPanNo: string;
    invoicePrefix: string;
    address: string;
    phone: string;
    isDefault: boolean;
  },
  actor: ActorInfo
): Promise<string> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'tax_entities', id), {
      name: sanitizeText(input.name, 100),
      shortCode: sanitizeText(input.shortCode.toUpperCase(), 16),
      vatPanNo: sanitizeText(input.vatPanNo, 32),
      invoicePrefix: sanitizeText(input.invoicePrefix.toUpperCase(), 16),
      address: sanitizeText(input.address, 160),
      phone: sanitizeText(input.phone, 32),
      isDefault: Boolean(input.isDefault),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tax_entities/${id}`);
  }
}

export async function setDefaultTaxEntity(
  targetId: string,
  allEntities: TaxEntityRecord[]
): Promise<void> {
  try {
    const batch = writeBatch(db);
    for (const ent of allEntities) {
      batch.update(doc(db, 'tax_entities', ent.id), {
        isDefault: ent.id === targetId,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tax_entities/${targetId}`);
  }
}

export async function deleteTaxEntity(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tax_entities', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tax_entities/${id}`);
  }
}

export async function replayOfflineQueueItem(
  item: OfflineQueueItem,
  assetsMap: Map<string, AssetRecord>,
  actor: ActorInfo
): Promise<void> {
  if (item.kind === 'movement') {
    const p = item.payload as MovementPayload;
    await logAssetMovement(p, assetsMap.get(p.assetId), actor);
  } else if (item.kind === 'register_asset') {
    const p = item.payload as RegisterAssetPayload;
    await registerNewAsset(p, actor);
  } else if (item.kind === 'batch_movement') {
    const p = item.payload as {items: MovementPayload[]; referenceNo: string; batchId: string};
    await commitBatchMovements(p.items, assetsMap, actor);
  } else if (item.kind === 'adjustment_request') {
    const p = item.payload as AdjustmentRequestPayload;
    await submitAdjustmentRequest(p, actor);
  }
}
