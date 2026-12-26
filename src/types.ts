export type UserRole = 'staff' | 'admin';

export type RolePreset = 'owner' | 'storekeeper' | 'tech' | 'sales' | 'accountant';

export type PaymentMethod = 'cash' | 'esewa_khalti' | 'bank' | 'credit';

export type SplitterRatio = '1:4' | '1:8' | '1:16' | '1:32' | 'none';

export type MaintenanceTaskType =
  | 'generator_fuel'
  | 'battery_load'
  | 'tower_tightening'
  | 'ac_filter'
  | 'ups_check'
  | 'other';

export type AssetCategory =
  | 'laptop'
  | 'monitor'
  | 'network'
  | 'cpe'
  | 'fiber'
  | 'ups'
  | 'peripheral'
  | 'accessory'
  | 'tool'
  | 'other';

export type AssetStatus =
  | 'available'
  | 'assigned'
  | 'in_transit'
  | 'maintenance'
  | 'retired'
  | 'missing';

export type AssetCondition = 'new' | 'good' | 'fair' | 'damaged';

export type AssetUnitType = 'pcs' | 'meters' | 'box' | 'roll';

export type CpeStage = 'new' | 'deployed' | 'needs_testing' | 'refurbished' | 'scrap';

export type LocationType = 'warehouse' | 'office' | 'lab' | 'closet' | 'remote' | 'van' | 'pop';

export type MovementType =
  | 'grn'
  | 'issue'
  | 'return'
  | 'transfer'
  | 'maintenance'
  | 'audit'
  | 'adjustment'
  | 'retire';

export type CurrencyCode = 'NPR' | 'USD' | 'EUR' | 'GBP' | 'SGD' | 'INR';

export type AdjustmentRequestType =
  | 'quantity_adjustment'
  | 'discrepancy'
  | 'retire_asset';

export type AdjustmentProposedStatus =
  | 'unchanged'
  | 'available'
  | 'missing'
  | 'maintenance'
  | 'retired';

export type AdjustmentStatus = 'pending' | 'approved' | 'rejected';

export type ServiceTicketStatus =
  | 'received'
  | 'sent_to_distributor'
  | 'repaired'
  | 'replaced'
  | 'returned';

export type BundleKitType = 'ftth_install' | 'pc_build' | 'cctv_pack' | 'other';

export type CommercialDocType = 'quote' | 'po';
export type CommercialDocStatus = 'draft' | 'approved' | 'dispatched' | 'received' | 'cancelled';

export type AppView = 'scan' | 'isp' | 'counter' | 'assets' | 'movements' | 'labels' | 'admin';

export const BOOTSTRAPPED_ADMIN_EMAIL = 'nirsana3854@gmail.com';
export const WORKSPACE_ID = 'default';

// Validation constants mirrored verbatim from firebase-blueprint.json
export const SCHEMA_LIMITS = {
  idPattern: /^[a-zA-Z0-9_-]+$/,
  assetTagPattern: /^[A-Z0-9-]+$/,
  locationCodePattern: /^[A-Z0-9-]+$/,
  assetTagMax: 32,
  qrPayloadMax: 128,
  nameMax: 120,
  locationNameMax: 80,
  locationCodeMax: 16,
  addressMax: 160,
  manufacturerMax: 64,
  modelMax: 80,
  serialMax: 64,
  macMax: 32,
  gponMax: 40,
  ponPortMax: 48,
  subscriberIdMax: 48,
  subscriberNameMax: 80,
  subscriberPhoneMax: 32,
  assignedToMax: 80,
  warrantyMax: 20,
  notesMax: 500,
  movementNotesMax: 400,
  reasonMax: 400,
  reviewNoteMax: 300,
  vendorMax: 80,
  poMax: 48,
  displayNameMax: 100,
  departmentMax: 64,
} as const;

export interface FirestoreTimestampLike {
  toDate: () => Date;
  seconds: number;
  nanoseconds: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  displayName: string;
  photoURL?: string;
  department?: string;
  role: UserRole;
  rolePreset?: RolePreset;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface AdminRole {
  uid: string;
  email: string;
  grantedBy: string;
  grantedAt?: FirestoreTimestampLike | null;
}

export interface LocationRecord {
  id: string;
  name: string;
  code: string;
  type: LocationType;
  address: string;
  lat?: number;
  lng?: number;
  minStockDefault?: number;
  workspaceId: 'default';
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface AssetRecord {
  id: string;
  assetTag: string;
  qrPayload: string;
  name: string;
  category: AssetCategory;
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
  binAddress?: string;
  ipAddress?: string;
  vlanId?: string;
  signalRxDbm?: number;
  signalTxDbm?: number;
  signalHistory?: SignalReading[];
  isSubContractor?: boolean;
  subContractorName?: string;
  accessoriesChecked?: string[];
  firmwareVersion?: string;
  hwRevision?: string;
  quarantined?: boolean;
  quarantineReason?: string;
  leadTimeDays?: number;
  hsCode?: string;
  dutyPct?: number;
  disconnectedAtIso?: string;
  unitsPerCarton?: number;
  arcCount?: number;
  calibrationDueDate?: string;
  isSerialized: boolean;
  quantity: number;
  status: AssetStatus;
  locationId: string;
  locationName: string;
  assignedTo: string;
  condition: AssetCondition;
  warrantyEnd: string;
  expectedReturnDate?: string;
  minStock?: number;
  reservedFor?: string;
  reservedUntil?: string;
  isTradeIn?: boolean;
  buybackCostNote?: string;
  tradeInIdNote?: string;
  photoEvidenceUrl?: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  lastAuditedAt?: FirestoreTimestampLike | null;
  lastMovementAt?: FirestoreTimestampLike | null;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface AssetFinancialRecord {
  id: string;
  assetId: string;
  unitCost: number;
  landedCostExtra?: number;
  retailPrice?: number;
  dealerPrice?: number;
  corporatePrice?: number;
  currency: CurrencyCode;
  vendor: string;
  poNumber: string;
  purchaseDate: string;
  updatedBy: string;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface MovementRecord {
  id: string;
  assetId: string;
  assetTag: string;
  type: MovementType;
  quantityDelta: number;
  fromLocationId: string;
  fromLocationName: string;
  toLocationId: string;
  toLocationName: string;
  custodianName: string;
  referenceNo: string;
  serialNumber: string;
  notes: string;
  batchId: string;
  workspaceId: 'default';
  actorUid: string;
  actorName: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface AdjustmentRequestRecord {
  id: string;
  assetId: string;
  assetTag: string;
  requestType: AdjustmentRequestType;
  reason: string;
  proposedQtyDelta: number;
  proposedStatus: AdjustmentProposedStatus;
  status: AdjustmentStatus;
  requestedBy: string;
  requestedByName: string;
  reviewedBy?: string;
  reviewedAt?: FirestoreTimestampLike | null;
  reviewNote: string;
  workspaceId: 'default';
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface AuditSessionRecord {
  id: string;
  name: string;
  locationId: string;
  locationName: string;
  status: 'in_progress' | 'completed';
  expectedCount: number;
  scannedCount: number;
  discrepancyCount: number;
  workspaceId: 'default';
  startedBy: string;
  startedByName: string;
  startedAt?: FirestoreTimestampLike | null;
  completedAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface RepairPartItem {
  assetId: string;
  assetTag: string;
  name: string;
  qty: number;
}

export interface ServiceTicketRecord {
  id: string;
  ticketNo: string;
  assetId: string;
  assetTag: string;
  assetName: string;
  customerName: string;
  customerPhone: string;
  subscriberId: string;
  faultDescription: string;
  distributorName: string;
  replacementTag: string;
  status: ServiceTicketStatus;
  underWarranty: boolean;
  partsUsed?: RepairPartItem[];
  laborCharge?: number;
  photoEvidenceUrl?: string;
  loanerAssetId?: string;
  loanerAssetTag?: string;
  loanerReturned?: boolean;
  tokenNo?: string;
  workspaceId: 'default';
  createdBy: string;
  createdByName: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface BundleKitItem {
  assetId: string;
  assetTag: string;
  assetName: string;
  qty: number;
  unitType?: AssetUnitType;
}

export interface BundleKitRecord {
  id: string;
  name: string;
  kitType: BundleKitType;
  description: string;
  items: BundleKitItem[];
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface CommercialOrderItem {
  assetId: string;
  assetTag: string;
  name: string;
  qty: number;
  unitRate: number;
}

export interface CommercialOrderRecord {
  id: string;
  docNo: string;
  docType: CommercialDocType;
  partyName: string;
  partyPhone: string;
  currency: CurrencyCode;
  vatRate: number;
  subtotal: number;
  totalAmount: number;
  status: CommercialDocStatus;
  paymentMethod?: PaymentMethod;
  paidAmount?: number;
  freightCostTotal?: number;
  customsDocRef?: string;
  batchGroup?: string;
  notes: string;
  items: CommercialOrderItem[];
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface SpliceLogRecord {
  id: string;
  closureCode: string;
  locationName: string;
  splitterRatio: SplitterRatio;
  coreColors: string;
  ponPort: string;
  lossDbm: number;
  lat?: number;
  lng?: number;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdByName: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface MaintenanceTaskRecord {
  id: string;
  title: string;
  siteName: string;
  taskType: MaintenanceTaskType;
  intervalDays: number;
  nextDueDate: string;
  lastDoneDate: string;
  assignee: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface TechSettlementRecord {
  id: string;
  techName: string;
  shiftDate: string;
  ontsIssued: number;
  ontsReturned: number;
  fiberMetersUsed: number;
  cashCollected: number;
  currency: CurrencyCode;
  status: 'open' | 'settled';
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface CreditPaymentItem {
  date: string;
  amount: number;
  method: PaymentMethod;
  note?: string;
}

export interface CreditLedgerEntryRecord {
  id: string;
  partyName: string;
  partyPhone: string;
  kind: 'udharo' | 'emi';
  referenceNo: string;
  totalAmount: number;
  paidAmount: number;
  currency: CurrencyCode;
  dueDate: string;
  monthsTotal?: number;
  monthsPaid?: number;
  status: 'open' | 'partial' | 'paid';
  payments: CreditPaymentItem[];
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface CashbookEntryRecord {
  id: string;
  entryDate: string;
  direction: 'in' | 'out';
  method: PaymentMethod;
  amount: number;
  currency: CurrencyCode;
  category: string;
  referenceNo: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface AmcContractRecord {
  id: string;
  clientName: string;
  clientPhone: string;
  coveredSerials: string[];
  startDate: string;
  renewalDate: string;
  visitsIncluded: number;
  visitsUsed: number;
  contractValue?: number;
  status: 'active' | 'expiring' | 'expired';
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface LocationThresholdRecord {
  id: string;
  assetId: string;
  assetTag: string;
  locationId: string;
  locationName: string;
  minQty: number;
  maxQty: number;
  workspaceId: 'default';
  updatedBy: string;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface SlipData {
  referenceNo: string;
  type: MovementType;
  assetId?: string;
  createdAtIso: string;
  actorName: string;
  fromLocationName: string;
  toLocationName: string;
  custodianName: string;
  expectedReturnDate?: string;
  subscriberId?: string;
  subscriberPhone?: string;
  warrantyEnd?: string;
  macAddress?: string;
  gponSn?: string;
  currency?: CurrencyCode;
  vatRate?: number;
  subtotal?: number;
  totalAmount?: number;
  photoEvidenceUrl?: string;
  isDuplicate?: boolean;
  entityName?: string;
  entityVatPan?: string;
  entityAddress?: string;
  entityPhone?: string;
  paymentSplits?: PaymentSplitItem[];
  warrantyLookupUrl?: string;
  signatureDataUrl?: string;
  printLang?: 'en' | 'ne';
  notes: string;
  items: {
    assetTag: string;
    name: string;
    serialNumber: string;
    quantityDelta: number;
    unitRate?: number;
  }[];
}

// --- Batch 3 Types ---

export interface SignalReading {
  date: string;
  rxDbm: number;
  txDbm?: number;
  note?: string;
}

export interface PaymentSplitItem {
  method: PaymentMethod;
  amount: number;
}

export interface PublicWarrantyRecord {
  code: string;
  assetTag: string;
  name: string;
  serialMasked: string;
  warrantyEnd: string;
  status: AssetStatus;
  entityName: string;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface FiberPatchRecord {
  id: string;
  odfRack: string;
  portLabel: string;
  feederCore: string;
  coreColor: string;
  dbBox: string;
  ponPort: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface RouteCutSheetRecord {
  id: string;
  sheetNo: string;
  subscriberId: string;
  subscriberName: string;
  techName: string;
  splitterBox: string;
  estMeters: number;
  poleIds: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type OutageSeverity = 'minor' | 'major' | 'critical';

export interface OutageIncidentRecord {
  id: string;
  title: string;
  siteName: string;
  slaTargetMinutes: number;
  startedAtIso: string;
  restoredAtIso: string;
  downtimeMinutes: number;
  breached: boolean;
  severity: OutageSeverity;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface PromoCouponRecord {
  id: string;
  code: string;
  label: string;
  discountPct: number;
  flatAmount: number;
  marginFloorPct: number;
  categoryScope: string;
  boundSerial: string;
  expiresAt: string;
  active: boolean;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type LayawayStatus = 'active' | 'completed' | 'expired' | 'cancelled';

export interface LayawayBookingRecord {
  id: string;
  bookingNo: string;
  customerName: string;
  customerPhone: string;
  assetId: string;
  assetTag: string;
  assetName: string;
  totalAmount: number;
  advancePaid: number;
  currency: CurrencyCode;
  expiresAt: string;
  status: LayawayStatus;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type CourierClaimStatus = 'filed' | 'under_review' | 'approved' | 'recovered' | 'rejected';

export interface CourierClaimRecord {
  id: string;
  claimNo: string;
  courierName: string;
  lrAwbNumber: string;
  assetTag: string;
  description: string;
  claimAmount: number;
  currency: CurrencyCode;
  status: CourierClaimStatus;
  photoEvidenceUrl?: string;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface RfqVendorQuote {
  vendorName: string;
  unitRate: number;
  leadDays: number;
  note?: string;
}

export type RfqStatus = 'open' | 'awarded' | 'converted_po';

export interface VendorRfqRecord {
  id: string;
  rfqNo: string;
  itemName: string;
  assetId: string;
  assetTag: string;
  qty: number;
  currency: CurrencyCode;
  quotes: RfqVendorQuote[];
  winnerVendor: string;
  status: RfqStatus;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type SubscriptionType = 'license' | 'domain_ssl' | 'cloud_backup' | 'firewall' | 'isp_upstream' | 'other';
export type SubscriptionBillingCycle = 'monthly' | 'quarterly' | 'annual';
export type SubscriptionStatus = 'active' | 'expiring' | 'expired' | 'cancelled';

export interface SubscriptionRecord {
  id: string;
  name: string;
  vendor: string;
  subType: SubscriptionType;
  assignedTo: string;
  renewalDate: string;
  costAmount: number;
  currency: CurrencyCode;
  billingCycle: SubscriptionBillingCycle;
  status: SubscriptionStatus;
  notes: string;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface TaxEntityRecord {
  id: string;
  name: string;
  shortCode: string;
  vatPanNo: string;
  invoicePrefix: string;
  address: string;
  phone: string;
  isDefault: boolean;
  workspaceId: 'default';
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface ChangeDiffRecord {
  id: string;
  entityType: string;
  entityId: string;
  entityLabel: string;
  summary: string;
  beforeJson: string;
  afterJson: string;
  actorUid: string;
  actorName: string;
  workspaceId: 'default';
  createdAt?: FirestoreTimestampLike | null;
}

export const CHECK_IN_ACCESSORIES = [
  'Power Adapter',
  'Fiber Patch Cord',
  'LAN Cable',
  'Remote / Antenna',
  'Original Box',
] as const;

export const FIBER_CORE_COLORS = [
  'Blue',
  'Orange',
  'Green',
  'Brown',
  'Slate',
  'White',
  'Red',
  'Black',
  'Yellow',
  'Violet',
  'Rose',
  'Aqua',
] as const;

export type OfflineOpKind = 'movement' | 'register_asset' | 'batch_movement' | 'adjustment_request';

export interface MovementPayload {
  assetId: string;
  assetTag: string;
  assetName: string;
  serialNumber: string;
  type: Exclude<MovementType, 'adjustment' | 'retire'>;
  quantityDelta: number;
  newStatus: AssetStatus;
  fromLocationId: string;
  fromLocationName: string;
  toLocationId: string;
  toLocationName: string;
  custodianName: string;
  expectedReturnDate?: string;
  ponPort?: string;
  subscriberId?: string;
  subscriberName?: string;
  subscriberPhone?: string;
  cpeStage?: CpeStage;
  accessoriesChecked?: string[];
  notes: string;
  condition?: AssetCondition;
  referenceNo: string;
  batchId?: string;
}

export interface RegisterAssetPayload {
  assetTag: string;
  qrPayload: string;
  name: string;
  category: AssetCategory;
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
  binAddress?: string;
  ipAddress?: string;
  vlanId?: string;
  isSubContractor?: boolean;
  subContractorName?: string;
  isSerialized: boolean;
  quantity: number;
  locationId: string;
  locationName: string;
  condition: AssetCondition;
  warrantyEnd: string;
  minStock?: number;
  reservedFor?: string;
  reservedUntil?: string;
  isTradeIn?: boolean;
  buybackCostNote?: string;
  tradeInIdNote?: string;
  photoEvidenceUrl?: string;
  notes: string;
  referenceNo: string;
  unitCost?: number;
  landedCostExtra?: number;
  retailPrice?: number;
  dealerPrice?: number;
  corporatePrice?: number;
  currency?: CurrencyCode;
  vendor?: string;
  poNumber?: string;
}

export interface AdjustmentRequestPayload {
  assetId: string;
  assetTag: string;
  requestType: AdjustmentRequestType;
  reason: string;
  proposedQtyDelta: number;
  proposedStatus: AdjustmentProposedStatus;
}

export interface OfflineQueueItem {
  id: string;
  kind: OfflineOpKind;
  summary: string;
  queuedAtIso: string;
  attempts: number;
  lastError?: string;
  payload:
    | MovementPayload
    | RegisterAssetPayload
    | {items: MovementPayload[]; referenceNo: string; batchId: string}
    | AdjustmentRequestPayload;
}

export const STATUS_META: Record<
  AssetStatus,
  {label: string; textClass: string; dotClass: string; bgSoftClass: string}
> = {
  available: {
    label: 'Available',
    textClass: 'text-[#15803D]',
    dotClass: 'bg-[#15803D]',
    bgSoftClass: 'bg-[#15803D]/10',
  },
  assigned: {
    label: 'Assigned',
    textClass: 'text-[#0B5FFF]',
    dotClass: 'bg-[#0B5FFF]',
    bgSoftClass: 'bg-[#0B5FFF]/10',
  },
  in_transit: {
    label: 'In Transit',
    textClass: 'text-[#0B5FFF]',
    dotClass: 'bg-[#0B5FFF]',
    bgSoftClass: 'bg-[#0B5FFF]/10',
  },
  maintenance: {
    label: 'Maintenance',
    textClass: 'text-[#B45309]',
    dotClass: 'bg-[#B45309]',
    bgSoftClass: 'bg-[#B45309]/10',
  },
  retired: {
    label: 'Retired',
    textClass: 'text-[#475569]',
    dotClass: 'bg-[#64748B]',
    bgSoftClass: 'bg-[#64748B]/10',
  },
  missing: {
    label: 'Missing',
    textClass: 'text-[#B91C1C]',
    dotClass: 'bg-[#B91C1C]',
    bgSoftClass: 'bg-[#B91C1C]/10',
  },
};

export const CATEGORY_LABELS: Record<AssetCategory, string> = {
  laptop: 'Laptop / PC',
  cpe: 'Router / ONT (CPE)',
  fiber: 'Fiber Cable / Drum',
  network: 'OLT / Switch / Net',
  ups: 'UPS / Battery',
  monitor: 'Monitor / CCTV',
  peripheral: 'Peripheral',
  accessory: 'Patch / Accessory',
  tool: 'Field Tool',
  other: 'Other',
};

export const UNIT_TYPE_LABELS: Record<AssetUnitType, string> = {
  pcs: 'pcs',
  meters: 'm',
  box: 'box',
  roll: 'roll',
};

export const CPE_STAGE_META: Record<CpeStage, {label: string; colorClass: string}> = {
  new: {label: 'New', colorClass: 'text-nominal'},
  deployed: {label: 'Deployed', colorClass: 'text-accent'},
  needs_testing: {label: 'Needs Testing', colorClass: 'text-caution'},
  refurbished: {label: 'Refurbished', colorClass: 'text-nominal'},
  scrap: {label: 'Scrap', colorClass: 'text-alert'},
};

export const SERVICE_STATUS_META: Record<ServiceTicketStatus, {label: string; colorClass: string}> = {
  received: {label: 'Received', colorClass: 'text-ink'},
  sent_to_distributor: {label: 'At Distributor', colorClass: 'text-accent'},
  repaired: {label: 'Repaired', colorClass: 'text-nominal'},
  replaced: {label: 'Replaced', colorClass: 'text-nominal'},
  returned: {label: 'Returned', colorClass: 'text-ink-subtle'},
};

export const KIT_TYPE_LABELS: Record<BundleKitType, string> = {
  ftth_install: 'FTTH Install Kit',
  pc_build: 'PC Build Combo',
  cctv_pack: 'CCTV Package',
  other: 'Custom Bundle',
};

export const MOVEMENT_LABELS: Record<MovementType, {label: string; short: string; prefix: string; colorClass: string}> = {
  grn: {label: 'Receive (GRN)', short: 'GRN', prefix: 'GRN', colorClass: 'text-[#15803D]'},
  issue: {label: 'Issue / Assign', short: 'Issue', prefix: 'ISS', colorClass: 'text-[#0B5FFF]'},
  return: {label: 'Return Check-In', short: 'Return', prefix: 'RTN', colorClass: 'text-[#15803D]'},
  transfer: {label: 'Transfer', short: 'Transfer', prefix: 'TRF', colorClass: 'text-[#0B5FFF]'},
  maintenance: {label: 'Maintenance', short: 'Maint.', prefix: 'MNT', colorClass: 'text-[#B45309]'},
  audit: {label: 'Audit Verified', short: 'Audit', prefix: 'AUD', colorClass: 'text-[#0F172A]'},
  adjustment: {label: 'Adjustment', short: 'Adjust', prefix: 'ADJ', colorClass: 'text-[#B45309]'},
  retire: {label: 'Retired', short: 'Retire', prefix: 'RET', colorClass: 'text-[#B91C1C]'},
};

export const CONDITION_LABELS: Record<AssetCondition, string> = {
  new: 'New',
  good: 'Good',
  fair: 'Fair',
  damaged: 'Damaged',
};

export const LOCATION_TYPE_LABELS: Record<LocationType, string> = {
  warehouse: 'Warehouse',
  office: 'ICT Shop / Office',
  lab: 'Repair Lab',
  closet: 'IT Closet',
  van: 'Tech Van / Bike Kit',
  pop: 'POP / Tower / DB',
  remote: 'Customer / Remote',
};

export const ROLE_PRESET_LABELS: Record<RolePreset, {label: string; scope: string}> = {
  owner: {label: 'Owner / Admin', scope: 'Full access, financials, roles, reports'},
  storekeeper: {label: 'Storekeeper', scope: 'GRN, transfers, BOM kits, audits'},
  tech: {label: 'Field Tech', scope: 'Van kit, splices, CPE swaps, settlements'},
  sales: {label: 'Counter Sales', scope: 'Warranty lookup, issue slips, quotes'},
  accountant: {label: 'Accountant', scope: 'VAT exports, cashbook, Udharo, profit'},
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Cash',
  esewa_khalti: 'QR / eSewa / Khalti',
  bank: 'Bank Transfer',
  credit: 'Credit / Udharo',
};

export const MAINTENANCE_TASK_LABELS: Record<MaintenanceTaskType, string> = {
  generator_fuel: 'Generator Fuel Check',
  battery_load: 'Battery Load Test',
  tower_tightening: 'Tower Tightening',
  ac_filter: 'AC Filter Cleaning',
  ups_check: 'UPS Health Check',
  other: 'Other Preventive Task',
};

export interface ToastMessage {
  id: string;
  tone: 'success' | 'info' | 'warning' | 'error';
  title: string;
  detail?: string;
}

export interface ActorInfo {
  uid: string;
  displayName: string;
  email: string;
  isAdmin: boolean;
}

// --- Batch 4 Types (All 25 Final Features) ---

export type PoleLeaseStatus = 'active' | 'due_soon' | 'overdue' | 'paid';

export interface PoleLeaseRecord {
  id: string;
  zoneName: string;
  authority: string;
  poleCount: number;
  annualRent: number;
  currency: CurrencyCode;
  dueDate: string;
  status: PoleLeaseStatus;
  feederRoute: string;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface TowerInspectionRecord {
  id: string;
  towerName: string;
  inspectedDate: string;
  inspector: string;
  mastTiltOk: boolean;
  guyWireOk: boolean;
  earthResistanceOhm: number;
  lightningArrestorOk: boolean;
  nextDueDate: string;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface UpsRuntimeLogRecord {
  id: string;
  popName: string;
  batteryBankLabel: string;
  logDate: string;
  outageMinutes: number;
  actualBackupMinutes: number;
  voltageEnd: number;
  needsSwap: boolean;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface FiberRemnantRecord {
  id: string;
  coilCode: string;
  sourceDrumTag: string;
  cableType: string;
  metersLeft: number;
  locationName: string;
  status: 'available' | 'used';
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type CustomerSpecType = 'pc_build' | 'cctv' | 'network' | 'server' | 'other';

export interface CustomerSpecRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  systemType: CustomerSpecType;
  specSummary: string;
  upgradeHint: string;
  assetTags: string;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface CashierShiftRecord {
  id: string;
  shiftDate: string;
  cashierName: string;
  openingFloat: number;
  cashDropsToSafe: number;
  expectedCloseCash: number;
  countedCloseCash: number;
  variance: number;
  currency: CurrencyCode;
  status: 'open' | 'closed';
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export interface LoyaltyAccountRecord {
  id: string;
  customerName: string;
  customerPhone: string;
  subscriberId: string;
  pointsBalance: number;
  referralCount: number;
  creditValue: number;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type DistributorClaimType = 'doa' | 'rma_swap' | 'price_drop' | 'shortage';
export type DistributorCreditStatus = 'pending' | 'approved' | 'credited' | 'rejected';

export interface DistributorCreditRecord {
  id: string;
  creditNo: string;
  vendorName: string;
  claimType: DistributorClaimType;
  assetTag: string;
  amount: number;
  currency: CurrencyCode;
  filedDate: string;
  status: DistributorCreditStatus;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type PettyCashCategory = 'fuel' | 'lunch' | 'site_misc' | 'courier' | 'hardware' | 'other';

export interface PettyCashRecord {
  id: string;
  voucherNo: string;
  voucherDate: string;
  staffName: string;
  category: PettyCashCategory;
  amount: number;
  currency: CurrencyCode;
  photoEvidenceUrl?: string;
  approved: boolean;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface BandwidthCostRecord {
  id: string;
  billingMonth: string;
  providerName: string;
  capacityMbps: number;
  monthlyCost: number;
  currency: CurrencyCode;
  popName: string;
  subscriberCount: number;
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type AttendanceStatus = 'on_duty' | 'field' | 'off_duty';

export interface StaffAttendanceRecord {
  id: string;
  staffName: string;
  shiftDate: string;
  checkInTime: string;
  vanLocationName: string;
  routeZone: string;
  status: AttendanceStatus;
  notes: string;
  workspaceId: string;
  actorUid: string;
  createdAt?: FirestoreTimestampLike | null;
}

export interface FiscalSnapshotRecord {
  id: string;
  fiscalLabel: string;
  periodStart: string;
  periodEnd: string;
  totalSkus: number;
  totalUnits: number;
  totalValuation: number;
  currency: CurrencyCode;
  notes: string;
  actorUid: string;
  actorName: string;
  workspaceId: string;
  createdAt?: FirestoreTimestampLike | null;
}



// --- FTTH GIS Mapping Types (OctaNet-style Optical Topology) ---

export interface GisLatLng {
  lat: number;
  lng: number;
}

export type GisNodeType = 'pop' | 'olt' | 'fdc' | 'fat' | 'joint' | 'pole' | 'onu' | 'switch';
export type GisNodeStatus = 'active' | 'degraded' | 'los' | 'maintenance';
export type GisSplitterRatio = 'none' | '1:4' | '1:8' | '1:16' | '1:32' | '1:64';

export interface GisNodeRecord {
  id: string;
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
  internalSplitters?: string; // JSON array of GisInternalSplitter
  serialNo?: string;
  macAddress?: string;
  rackName?: string;
  rackItems?: string; // JSON [{name, qty}]
  switchPorts?: string; // JSON [{port, vlan, mode, connectedTo}]
  portAssignments?: string; // JSON [{port, onuCode}]
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export type GisCableTier = 'backbone' | 'feeder' | 'distribution' | 'drop';
export type GisCableInstallType = 'aerial' | 'underground' | 'duct';
export type GisCableStatus = 'active' | 'degraded' | 'cut' | 'planned';

export interface GisCableRecord {
  id: string;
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
  notes: string;
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export const GIS_NODE_META: Record<
  GisNodeType,
  {label: string; short: string; color: string; bgClass: string}
> = {
  pop: {label: 'POP / Core Site', short: 'POP', color: '#0B5FFF', bgClass: 'bg-[#0B5FFF]'},
  olt: {label: 'OLT Chassis', short: 'OLT', color: '#4F46E5', bgClass: 'bg-[#4F46E5]'},
  fdc: {label: 'FDC Cabinet', short: 'FDC', color: '#D97706', bgClass: 'bg-[#D97706]'},
  fat: {label: 'FAT / NAP / DB Box', short: 'FAT', color: '#15803D', bgClass: 'bg-[#15803D]'},
  joint: {label: 'Joint / Splice Closure', short: 'JC', color: '#7C3AED', bgClass: 'bg-[#7C3AED]'},
  pole: {label: 'Fiber / Utility Pole', short: 'PL', color: '#475569', bgClass: 'bg-[#475569]'},
  onu: {label: 'Customer ONU / ONT', short: 'ONU', color: '#0D9488', bgClass: 'bg-[#0D9488]'},
  switch: {label: 'Switch / Router', short: 'SW', color: '#0891B2', bgClass: 'bg-[#0891B2]'},
};

export const GIS_CABLE_META: Record<
  GisCableTier,
  {label: string; color: string; weight: number; defaultCores: number}
> = {
  backbone: {label: 'Backbone Trunk', color: '#DC2626', weight: 5, defaultCores: 48},
  feeder: {label: 'Feeder Fiber', color: '#2563EB', weight: 4, defaultCores: 12},
  distribution: {label: 'Distribution', color: '#16A34A', weight: 3, defaultCores: 4},
  drop: {label: 'Drop Cable', color: '#EA580C', weight: 2, defaultCores: 2},
};

export const GIS_NODE_STATUS_META: Record<GisNodeStatus, {label: string; textClass: string; color: string}> = {
  active: {label: 'Online', textClass: 'text-nominal', color: '#15803D'},
  degraded: {label: 'Weak Signal', textClass: 'text-caution', color: '#B45309'},
  los: {label: 'LOS / Down', textClass: 'text-alert', color: '#B91C1C'},
  maintenance: {label: 'Maintenance', textClass: 'text-accent', color: '#0B5FFF'},
};

// JC Box Core-to-Core Fusion Splice Types (Jaze/OctaNet visual diagram model)
export type GisSpliceStatus = 'used' | 'unused' | 'spliced' | 'unspliced' | 'faulty';
export type GisSpliceEndpointKind = 'cable' | 'splitter' | 'equipment';

export interface GisInternalSplitter {
  id: string;
  label: string;
  ratio: '1:2' | '1:4' | '1:8' | '1:16';
  ports: number;
}

export interface GisSpliceRecord {
  id: string;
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
  workspaceId: string;
  createdBy: string;
  createdAt?: FirestoreTimestampLike | null;
  updatedAt?: FirestoreTimestampLike | null;
}

export const GIS_SPLICE_STATUS_META: Record<
  GisSpliceStatus,
  {label: string; hex: string; dotClass: string; textClass: string}
> = {
  used: {label: 'Used', hex: '#16A34A', dotClass: 'bg-[#16A34A]', textClass: 'text-[#15803D]'},
  unused: {label: 'Unused', hex: '#9333EA', dotClass: 'bg-[#9333EA]', textClass: 'text-[#7E22CE]'},
  spliced: {label: 'Spliced', hex: '#2563EB', dotClass: 'bg-[#2563EB]', textClass: 'text-[#1D4ED8]'},
  unspliced: {label: 'Unspliced', hex: '#CBD5E1', dotClass: 'bg-[#CBD5E1]', textClass: 'text-[#64748B]'},
  faulty: {label: 'Faulty', hex: '#DC2626', dotClass: 'bg-[#DC2626]', textClass: 'text-[#B91C1C]'},
};

