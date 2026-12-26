import {localDateIso} from '../lib/format';
import React, {useEffect, useMemo, useState} from 'react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpDown,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  Copy,
  Download,
  FileWarning,
  Minus,
  Package,
  Pencil,
  Plus,
  Printer,
  QrCode,
  Search,
  Trash2,
  Upload,
  Users,
} from 'lucide-react';
import {compressPhotoEvidence} from '../lib/comms';
import {
  downloadCsv,
  formatCurrency,
  formatQtyWithUnit,
  formatTimestamp,
  generateReferenceNo,
  getBatteryAgeLabel,
  getDueState,
  getWarrantyState,
  isLowStock,
  makeQrPayload,
  normalizeAssetTag,
  normalizeMac,
} from '../lib/format';
import {
  ActorInfo,
  AdjustmentRequestPayload,
  AssetCategory,
  AssetCondition,
  AssetFinancialRecord,
  AssetRecord,
  AssetStatus,
  AssetUnitType,
  CATEGORY_LABELS,
  CONDITION_LABELS,
  CourierClaimRecord,
  CPE_STAGE_META,
  CpeStage,
  CurrencyCode,
  DistributorCreditRecord,
  LocationRecord,
  LocationThresholdRecord,
  MOVEMENT_LABELS,
  MovementRecord,
  RegisterAssetPayload,
  SlipData,
  STATUS_META,
  ToastMessage,
  VendorRfqRecord,
} from '../types';
import {CsvImportModal} from './CsvImportModal';
import {WarehouseControlPanel} from './WarehouseControlPanel';
import {WarehouseOpsPanel} from './WarehouseOpsPanel';
import {EmptyState, ModalShell, QRCodeCanvas, StatusLabel} from './UI';

export type AssetsAlertFilter = 'none' | 'in_transit' | 'low_stock' | 'overdue' | 'warranty';
type SortField = 'assetTag' | 'name' | 'status' | 'locationName' | 'quantity' | 'unitCost';

interface AssetsViewProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  movements: MovementRecord[];
  financials: Map<string, AssetFinancialRecord>;
  isAdmin: boolean;
  loading: boolean;
  externalFilter?: {key: number; search?: string; alert?: AssetsAlertFilter; locationId?: string} | null;
  onRegisterAsset: (payload: RegisterAssetPayload) => Promise<unknown>;
  onBulkImport: (rows: RegisterAssetPayload[]) => Promise<void>;
  onBulkTransfer: (assetsToTransfer: AssetRecord[], targetLocation: LocationRecord, note: string) => Promise<SlipData | null>;
  onConfirmTransferReceipt: (asset: AssetRecord) => Promise<SlipData | null>;
  onQuickAdjustStock: (asset: AssetRecord, delta: number) => Promise<void>;
  onOpenCustodians: () => void;
  onNotify: (title: string, detail?: string) => void;
  onUpdateAssetAdmin: (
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
    finUpdates?: {
      unitCost: number;
      landedCostExtra?: number;
      retailPrice?: number;
      dealerPrice?: number;
      corporatePrice?: number;
      currency: CurrencyCode;
      vendor: string;
      poNumber: string;
      purchaseDate: string;
    }
  ) => Promise<void>;
  onDeleteAssetAdmin: (assetId: string) => Promise<void>;
  onSubmitAdjustment: (payload: AdjustmentRequestPayload) => Promise<void>;
  onOpenBulkLabels: (assetIds: string[]) => void;
  onOpenSlip: (slip: SlipData) => void;
  onJumpToScan: () => void;
  onReserveAsset?: (assetId: string, reservedFor: string, reservedUntil: string) => Promise<void>;
  onAttachPhoto?: (assetId: string, dataUrl: string) => Promise<void>;
  thresholds?: LocationThresholdRecord[];
  courierClaims?: CourierClaimRecord[];
  vendorRfqs?: VendorRfqRecord[];
  distributorCredits?: DistributorCreditRecord[];
  actor?: ActorInfo;
  onToast?: (t: Omit<ToastMessage, 'id'>) => void;
}

export const AssetsView: React.FC<AssetsViewProps> = ({
  assets,
  locations,
  movements,
  financials,
  isAdmin,
  loading,
  externalFilter,
  onRegisterAsset,
  onBulkImport,
  onBulkTransfer,
  onConfirmTransferReceipt,
  onQuickAdjustStock,
  onOpenCustodians,
  onNotify,
  onUpdateAssetAdmin,
  onDeleteAssetAdmin,
  onSubmitAdjustment,
  onOpenBulkLabels,
  onOpenSlip,
  onJumpToScan,
  onReserveAsset,
  onAttachPhoto,
  thresholds = [],
  courierClaims = [],
  vendorRfqs = [],
  distributorCredits = [],
  actor,
  onToast,
}) => {
  const [section, setSection] = useState<'ledger' | 'warehouse' | 'control'>('ledger');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | AssetStatus>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AssetCategory>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [alertFilter, setAlertFilter] = useState<AssetsAlertFilter>('none');
  const [sortField, setSortField] = useState<SortField>('assetTag');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [density, setDensity] = useState<'comfortable' | 'compact'>(() => {
    try {
      return localStorage.getItem('tagledger_assets_density') === 'compact' ? 'compact' : 'comfortable';
    } catch {
      return 'comfortable';
    }
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [adjustingId, setAdjustingId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [detailAssetId, setDetailAssetId] = useState<string | null>(null);
  const [reserveName, setReserveName] = useState('');
  const [reserveUntil, setReserveUntil] = useState('');

  useEffect(() => {
    if (!externalFilter) return;
    if (externalFilter.search !== undefined) setSearch(externalFilter.search);
    if (externalFilter.alert !== undefined) setAlertFilter(externalFilter.alert);
    if (externalFilter.locationId !== undefined) setLocationFilter(externalFilter.locationId);
  }, [externalFilter]);

  useEffect(() => {
    try {
      localStorage.setItem('tagledger_assets_density', density);
    } catch {
      // ignore storage errors
    }
  }, [density]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const [showBulkTransferModal, setShowBulkTransferModal] = useState(false);
  const [bulkDestId, setBulkDestId] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [editingAsset, setEditingAsset] = useState<AssetRecord | null>(null);
  const [adjAsset, setAdjAsset] = useState<AssetRecord | null>(null);

  // Add / Clone form state
  const [newTag, setNewTag] = useState('');
  const [newName, setNewName] = useState('');
  const [newCategory, setNewCategory] = useState<AssetCategory>('cpe');
  const [newMfg, setNewMfg] = useState('');
  const [newModel, setNewModel] = useState('');
  const [newSerial, setNewSerial] = useState('');
  const [newSecondarySerial, setNewSecondarySerial] = useState('');
  const [newMac, setNewMac] = useState('');
  const [newGpon, setNewGpon] = useState('');
  const [newPonPort, setNewPonPort] = useState('');
  const [newUnitType, setNewUnitType] = useState<AssetUnitType>('pcs');
  const [newMfgDate, setNewMfgDate] = useState('');
  const [newSerialized, setNewSerialized] = useState(true);
  const [newQty, setNewQty] = useState(1);
  const [newMinStock, setNewMinStock] = useState('');
  const [newLocId, setNewLocId] = useState('');
  const [newCond, setNewCond] = useState<AssetCondition>('new');
  const [newWarranty, setNewWarranty] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newCost, setNewCost] = useState('');
  const [newLandedExtra, setNewLandedExtra] = useState('');
  const [newRetailPrice, setNewRetailPrice] = useState('');
  const [newDealerPrice, setNewDealerPrice] = useState('');
  const [newCorporatePrice, setNewCorporatePrice] = useState('');
  const [newCurrency, setNewCurrency] = useState<CurrencyCode>('NPR');
  const [newVendor, setNewVendor] = useState('');
  const [newPo, setNewPo] = useState('');

  // Edit state
  const [editForm, setEditForm] = useState({
    name: '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    secondarySerial: '',
    macAddress: '',
    gponSn: '',
    ponPort: '',
    subscriberId: '',
    subscriberName: '',
    subscriberPhone: '',
    unitType: 'pcs' as AssetUnitType,
    cpeStage: 'new' as CpeStage,
    manufactureDate: '',
    condition: 'good' as AssetCondition,
    warrantyEnd: '',
    expectedReturnDate: '',
    minStock: '',
    notes: '',
    status: 'available' as AssetStatus,
    quantity: 1,
    locationId: '',
    assignedTo: '',
    unitCost: '',
    landedCostExtra: '',
    retailPrice: '',
    dealerPrice: '',
    corporatePrice: '',
    currency: 'NPR' as CurrencyCode,
    vendor: '',
    poNumber: '',
    purchaseDate: '',
  });

  // Adjustment modal state
  const [adjType, setAdjType] = useState<'quantity_adjustment' | 'discrepancy' | 'retire_asset'>('discrepancy');
  const [adjDelta, setAdjDelta] = useState(0);
  const [adjStatus, setAdjStatus] = useState<'unchanged' | 'available' | 'missing' | 'maintenance' | 'retired'>('missing');
  const [adjReason, setAdjReason] = useState('');
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    let inTransit = 0;
    let lowStock = 0;
    let overdue = 0;
    let warrantyRisk = 0;
    for (const a of assets) {
      if (a.status === 'in_transit') inTransit += 1;
      if (isLowStock(a)) lowStock += 1;
      if (getDueState(a.expectedReturnDate, a.status).isOverdue) overdue += 1;
      if (a.status !== 'retired') {
        const w = getWarrantyState(a.warrantyEnd).tone;
        if (w === 'alert' || w === 'caution') warrantyRisk += 1;
      }
    }
    return {inTransit, lowStock, overdue, warrantyRisk};
  }, [assets]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const handleCopyText = async (key: string, text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(key);
      onNotify(`Copied ${label}`, text);
      setTimeout(() => setCopiedId((prev) => (prev === key ? null : prev)), 1600);
    } catch {
      onNotify('Copy unavailable', text);
    }
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = assets.filter((a) => {
      if (alertFilter === 'in_transit' && a.status !== 'in_transit') return false;
      if (alertFilter === 'low_stock' && !isLowStock(a)) return false;
      if (alertFilter === 'overdue' && !getDueState(a.expectedReturnDate, a.status).isOverdue) return false;
      if (alertFilter === 'warranty') {
        const w = getWarrantyState(a.warrantyEnd).tone;
        if (a.status === 'retired' || (w !== 'alert' && w !== 'caution')) return false;
      }
      if (statusFilter !== 'all' && a.status !== statusFilter) return false;
      if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
      if (locationFilter !== 'all' && a.locationId !== locationFilter) return false;
      if (!q) return true;
      return (
        a.assetTag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.serialNumber.toLowerCase().includes(q) ||
        (a.secondarySerial || '').toLowerCase().includes(q) ||
        (a.macAddress || '').toLowerCase().includes(q) ||
        (a.gponSn || '').toLowerCase().includes(q) ||
        (a.ponPort || '').toLowerCase().includes(q) ||
        (a.subscriberId || '').toLowerCase().includes(q) ||
        (a.subscriberName || '').toLowerCase().includes(q) ||
        a.model.toLowerCase().includes(q) ||
        a.locationName.toLowerCase().includes(q) ||
        a.assignedTo.toLowerCase().includes(q)
      );
    });
    const dir = sortDir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      switch (sortField) {
        case 'quantity':
          return (a.quantity - b.quantity) * dir;
        case 'unitCost':
          return ((financials.get(a.id)?.unitCost || 0) - (financials.get(b.id)?.unitCost || 0)) * dir;
        case 'name':
          return a.name.localeCompare(b.name) * dir;
        case 'status':
          return a.status.localeCompare(b.status) * dir;
        case 'locationName':
          return a.locationName.localeCompare(b.locationName) * dir;
        case 'assetTag':
        default:
          return a.assetTag.localeCompare(b.assetTag) * dir;
      }
    });
  }, [assets, search, statusFilter, categoryFilter, locationFilter, alertFilter, sortField, sortDir, financials]);

  const detailAsset = useMemo(
    () => assets.find((a) => a.id === detailAssetId) || null,
    [assets, detailAssetId]
  );

  const detailMovements = useMemo(() => {
    if (!detailAsset) return [];
    return movements.filter((m) => m.assetId === detailAsset.id).slice(0, 20);
  }, [movements, detailAsset]);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const toggleSelectAll = () => {
    if (selectedIds.length === filtered.length) {
      setSelectedIds([]);
    } else {
      setSelectedIds(filtered.map((a) => a.id));
    }
  };

  const openAddFresh = () => {
    setNewTag(`IT-AST-${Math.floor(1000 + Math.random() * 8999)}`);
    setNewName('');
    setNewCategory('cpe');
    setNewMfg('');
    setNewModel('');
    setNewSerial('');
    setNewSecondarySerial('');
    setNewMac('');
    setNewGpon('');
    setNewPonPort('');
    setNewUnitType('pcs');
    setNewMfgDate('');
    setNewSerialized(true);
    setNewQty(1);
    setNewMinStock('');
    setNewLocId(locations[0]?.id || '');
    setNewCond('new');
    setNewWarranty('');
    setNewNotes('');
    setNewCost('');
    setNewLandedExtra('');
    setNewRetailPrice('');
    setNewDealerPrice('');
    setNewCorporatePrice('');
    setNewCurrency('NPR');
    setNewVendor('');
    setNewPo('');
    setShowAddModal(true);
  };

  const openCloneAsset = (asset: AssetRecord) => {
    const fin = financials.get(asset.id);
    const prefix = asset.assetTag.split('-').slice(0, 2).join('-') || 'IT-AST';
    setNewTag(`${prefix}-${Math.floor(1000 + Math.random() * 8999)}`);
    setNewName(asset.name);
    setNewCategory(asset.category);
    setNewMfg(asset.manufacturer);
    setNewModel(asset.model);
    setNewSerial('');
    setNewSecondarySerial('');
    setNewMac('');
    setNewGpon('');
    setNewPonPort(asset.ponPort || '');
    setNewUnitType(asset.unitType || 'pcs');
    setNewMfgDate(asset.manufactureDate || '');
    setNewSerialized(asset.isSerialized);
    setNewQty(asset.isSerialized ? 1 : asset.quantity);
    setNewMinStock(typeof asset.minStock === 'number' ? String(asset.minStock) : '');
    setNewLocId(asset.locationId || locations[0]?.id || '');
    setNewCond(asset.condition);
    setNewWarranty(asset.warrantyEnd);
    setNewNotes(asset.notes);
    setNewCost(fin ? String(fin.unitCost) : '');
    setNewLandedExtra(fin?.landedCostExtra !== undefined ? String(fin.landedCostExtra) : '');
    setNewRetailPrice(fin?.retailPrice !== undefined ? String(fin.retailPrice) : '');
    setNewDealerPrice(fin?.dealerPrice !== undefined ? String(fin.dealerPrice) : '');
    setNewCorporatePrice(fin?.corporatePrice !== undefined ? String(fin.corporatePrice) : '');
    setNewCurrency(fin?.currency || 'NPR');
    setNewVendor(fin?.vendor || '');
    setNewPo(fin?.poNumber || '');
    setShowAddModal(true);
  };

  const openEditModal = (asset: AssetRecord) => {
    const fin = financials.get(asset.id);
    setEditingAsset(asset);
    setEditForm({
      name: asset.name,
      manufacturer: asset.manufacturer,
      model: asset.model,
      serialNumber: asset.serialNumber,
      secondarySerial: asset.secondarySerial || '',
      macAddress: asset.macAddress || '',
      gponSn: asset.gponSn || '',
      ponPort: asset.ponPort || '',
      subscriberId: asset.subscriberId || '',
      subscriberName: asset.subscriberName || '',
      subscriberPhone: asset.subscriberPhone || '',
      unitType: asset.unitType || 'pcs',
      cpeStage: asset.cpeStage || 'new',
      manufactureDate: asset.manufactureDate || '',
      condition: asset.condition,
      warrantyEnd: asset.warrantyEnd,
      expectedReturnDate: asset.expectedReturnDate || '',
      minStock: typeof asset.minStock === 'number' ? String(asset.minStock) : '',
      notes: asset.notes,
      status: asset.status,
      quantity: asset.quantity,
      locationId: asset.locationId,
      assignedTo: asset.assignedTo,
      unitCost: fin ? String(fin.unitCost) : '',
      landedCostExtra: fin?.landedCostExtra !== undefined ? String(fin.landedCostExtra) : '',
      retailPrice: fin?.retailPrice !== undefined ? String(fin.retailPrice) : '',
      dealerPrice: fin?.dealerPrice !== undefined ? String(fin.dealerPrice) : '',
      corporatePrice: fin?.corporatePrice !== undefined ? String(fin.corporatePrice) : '',
      currency: fin?.currency || 'NPR',
      vendor: fin?.vendor || '',
      poNumber: fin?.poNumber || '',
      purchaseDate: fin?.purchaseDate || localDateIso(),
    });
  };

  const exportAssetsCsv = (rowsToExport: AssetRecord[]) => {
    downloadCsv(
      `tagledger-assets-${localDateIso()}.csv`,
      [
        'assetTag',
        'name',
        'category',
        'manufacturer',
        'model',
        'serialNumber',
        'isSerialized',
        'quantity',
        'minStock',
        'status',
        'locationCode',
        'locationName',
        'assignedTo',
        'expectedReturnDate',
        'condition',
        'warrantyEnd',
        'notes',
        ...(isAdmin ? ['unitCost', 'currency', 'vendor', 'poNumber'] : []),
      ],
      rowsToExport.map((a) => {
        const fin = financials.get(a.id);
        const loc = locations.find((l) => l.id === a.locationId);
        return [
          a.assetTag,
          a.name,
          a.category,
          a.manufacturer,
          a.model,
          a.serialNumber,
          a.isSerialized ? 'true' : 'false',
          a.quantity,
          a.minStock ?? '',
          a.status,
          loc?.code || '',
          a.locationName,
          a.assignedTo,
          a.expectedReturnDate || '',
          a.condition,
          a.warrantyEnd,
          a.notes,
          ...(isAdmin ? [fin?.unitCost ?? '', fin?.currency || '', fin?.vendor || '', fin?.poNumber || ''] : []),
        ];
      })
    );
  };

  const handleSaveNew = async (e: React.FormEvent) => {
    e.preventDefault();
    const locId = newLocId || locations[0]?.id;
    const loc = locations.find((l) => l.id === locId);
    if (!loc || !newTag.trim() || !newName.trim()) return;
    setBusy(true);
    try {
      await onRegisterAsset({
        assetTag: normalizeAssetTag(newTag),
        qrPayload: makeQrPayload(newTag),
        name: newName.trim(),
        category: newCategory,
        manufacturer: newMfg.trim(),
        model: newModel.trim(),
        serialNumber: newSerial.trim(),
        secondarySerial: newSecondarySerial.trim() || undefined,
        macAddress: newMac.trim() ? normalizeMac(newMac) : undefined,
        gponSn: newGpon.trim() || undefined,
        ponPort: newPonPort.trim() || undefined,
        unitType: newUnitType,
        manufactureDate: newMfgDate || undefined,
        isSerialized: newSerialized,
        quantity: newSerialized ? 1 : Math.max(1, newQty),
        ...(!newSerialized && newMinStock !== '' ? {minStock: Math.max(0, Number(newMinStock) || 0)} : {}),
        locationId: loc.id,
        locationName: loc.name,
        condition: newCond,
        warrantyEnd: newWarranty,
        notes: newNotes.trim(),
        referenceNo: generateReferenceNo('grn'),
        unitCost: isAdmin && newCost !== '' ? Number(newCost) : undefined,
        landedCostExtra: isAdmin && newLandedExtra !== '' ? Number(newLandedExtra) : undefined,
        retailPrice: isAdmin && newRetailPrice !== '' ? Number(newRetailPrice) : undefined,
        dealerPrice: isAdmin && newDealerPrice !== '' ? Number(newDealerPrice) : undefined,
        corporatePrice: isAdmin && newCorporatePrice !== '' ? Number(newCorporatePrice) : undefined,
        currency: isAdmin ? newCurrency : undefined,
        vendor: isAdmin ? newVendor.trim() : undefined,
        poNumber: isAdmin ? newPo.trim() : undefined,
      });
      setShowAddModal(false);
    } finally {
      setBusy(false);
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingAsset) return;
    const loc = locations.find((l) => l.id === editForm.locationId) || {
      id: editingAsset.locationId,
      name: editingAsset.locationName,
    };
    setBusy(true);
    try {
      const finUpdates =
        isAdmin &&
        (editForm.unitCost !== '' ||
          editForm.landedCostExtra !== '' ||
          editForm.retailPrice !== '' ||
          editForm.dealerPrice !== '' ||
          editForm.corporatePrice !== '' ||
          editForm.vendor.trim() !== '' ||
          editForm.poNumber.trim() !== '' ||
          financials.has(editingAsset.id))
          ? {
              unitCost: Number(editForm.unitCost) || 0,
              ...(editForm.landedCostExtra !== '' ? {landedCostExtra: Number(editForm.landedCostExtra) || 0} : {}),
              ...(editForm.retailPrice !== '' ? {retailPrice: Number(editForm.retailPrice) || 0} : {}),
              ...(editForm.dealerPrice !== '' ? {dealerPrice: Number(editForm.dealerPrice) || 0} : {}),
              ...(editForm.corporatePrice !== '' ? {corporatePrice: Number(editForm.corporatePrice) || 0} : {}),
              currency: editForm.currency,
              vendor: editForm.vendor.trim(),
              poNumber: editForm.poNumber.trim(),
              purchaseDate: editForm.purchaseDate,
            }
          : undefined;
      await onUpdateAssetAdmin(
        editingAsset.id,
        {
          name: editForm.name.trim(),
          manufacturer: editForm.manufacturer.trim(),
          model: editForm.model.trim(),
          serialNumber: editForm.serialNumber.trim(),
          secondarySerial: editForm.secondarySerial.trim(),
          macAddress: editForm.macAddress.trim() ? normalizeMac(editForm.macAddress) : '',
          gponSn: editForm.gponSn.trim(),
          ponPort: editForm.ponPort.trim(),
          subscriberId: editForm.subscriberId.trim(),
          subscriberName: editForm.subscriberName.trim(),
          subscriberPhone: editForm.subscriberPhone.trim(),
          unitType: editForm.unitType,
          cpeStage: editForm.cpeStage,
          manufactureDate: editForm.manufactureDate,
          condition: editForm.condition,
          warrantyEnd: editForm.warrantyEnd,
          expectedReturnDate: editForm.expectedReturnDate,
          minStock: Math.max(0, Number(editForm.minStock) || 0),
          notes: editForm.notes.trim(),
          status: editForm.status,
          quantity: editForm.quantity,
          locationId: loc.id,
          locationName: loc.name,
          assignedTo: editForm.assignedTo.trim(),
        },
        finUpdates
      );
      setEditingAsset(null);
    } finally {
      setBusy(false);
    }
  };

  const handleBulkTransferSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const target = locations.find((l) => l.id === bulkDestId);
    if (!target || selectedIds.length === 0) return;
    setBusy(true);
    try {
      const rows = assets.filter((a) => selectedIds.includes(a.id) && a.status !== 'retired');
      const slip = await onBulkTransfer(rows, target, bulkNote.trim());
      setShowBulkTransferModal(false);
      setBulkNote('');
      setSelectedIds([]);
      if (slip) onOpenSlip(slip);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitAdj = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjAsset || !adjReason.trim()) return;
    setBusy(true);
    try {
      await onSubmitAdjustment({
        assetId: adjAsset.id,
        assetTag: adjAsset.assetTag,
        requestType: adjType,
        reason: adjReason.trim(),
        proposedQtyDelta: adjType === 'quantity_adjustment' ? adjDelta : 0,
        proposedStatus: adjType === 'retire_asset' ? 'retired' : adjStatus,
      });
      setAdjAsset(null);
      setAdjReason('');
      setAdjDelta(0);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">Asset Ledger</h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            {assets.length} tracked {assets.length === 1 ? 'record' : 'records'} ·{' '}
            {assets.filter((a) => a.status === 'available').length} available ·{' '}
            {assets.filter((a) => a.status === 'assigned').length} assigned
            {counts.lowStock > 0 && (
              <>
                {' '}·{' '}
                <span className="font-semibold text-caution">
                  {counts.lowStock} low stock
                </span>
              </>
            )}
            {counts.warrantyRisk > 0 && (
              <>
                {' '}·{' '}
                <span className="font-medium text-ink-muted">
                  {counts.warrantyRisk} warranty alerts
                </span>
              </>
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg mr-1">
            <button
              type="button"
              onClick={() => setSection('ledger')}
              className={`px-2.5 py-1 min-h-[32px] text-xs font-medium rounded-md transition-colors ${
                section === 'ledger' ? 'bg-surface text-ink border border-line shadow-xs' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Ledger
            </button>
            <button
              type="button"
              onClick={() => setSection('warehouse')}
              className={`px-2.5 py-1 min-h-[32px] text-xs font-medium rounded-md transition-colors ${
                section === 'warehouse' ? 'bg-surface text-ink border border-line shadow-xs' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Bins, FIFO &amp; RFQ
            </button>
            <button
              type="button"
              onClick={() => setSection('control')}
              className={`px-2.5 py-1 min-h-[32px] text-xs font-medium rounded-md transition-colors ${
                section === 'control' ? 'bg-surface text-ink border border-line shadow-xs' : 'text-ink-muted hover:text-ink'
              }`}
            >
              Control &amp; Audits
            </button>
          </div>
          <button
            onClick={onOpenCustodians}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium bg-surface border border-line text-ink rounded-lg hover:bg-surface-subtle transition-colors whitespace-nowrap"
          >
            <Users className="w-3.5 h-3.5" />
            Custodians
          </button>
          {assets.length > 0 && (
            <button
              onClick={() => exportAssetsCsv(filtered)}
              className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium bg-surface border border-line text-ink rounded-lg hover:bg-surface-subtle transition-colors whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
          )}
          <button
            disabled={locations.length === 0}
            onClick={() => setShowImportModal(true)}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium bg-surface border border-line text-ink rounded-lg hover:bg-surface-subtle disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Upload className="w-3.5 h-3.5" />
            Import CSV
          </button>
          <button
            disabled={locations.length === 0}
            onClick={openAddFresh}
            className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45 transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Add Asset
          </button>
        </div>
      </div>

      {section === 'warehouse' && actor && onToast ? (
        <WarehouseOpsPanel
          assets={assets}
          locations={locations}
          thresholds={thresholds}
          courierClaims={courierClaims}
          vendorRfqs={vendorRfqs}
          actor={actor}
          onToast={onToast}
        />
      ) : section === 'control' && actor && onToast ? (
        <WarehouseControlPanel
          assets={assets}
          distributorCredits={distributorCredits}
          actor={actor}
          onToast={onToast}
        />
      ) : (
        <>
      {/* Operational Alert Quick Filters */}
      {(counts.inTransit > 0 || counts.lowStock > 0 || counts.overdue > 0 || counts.warrantyRisk > 0) && (
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => setAlertFilter(alertFilter === 'in_transit' ? 'none' : 'in_transit')}
            className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors tabular-nums ${
              alertFilter === 'in_transit'
                ? 'bg-accent text-white border-accent'
                : 'bg-surface border-line text-accent hover:bg-accent/5'
            }`}
          >
            In Transit Receipts ({counts.inTransit})
          </button>
          <button
            onClick={() => setAlertFilter(alertFilter === 'low_stock' ? 'none' : 'low_stock')}
            aria-pressed={alertFilter === 'low_stock'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors tabular-nums ${
              alertFilter === 'low_stock'
                ? 'bg-caution text-white border-caution'
                : 'bg-caution/10 border-caution/30 text-caution hover:bg-caution/15'
            }`}
          >
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            Low Stock Alerts ({counts.lowStock})
          </button>
          <button
            onClick={() => setAlertFilter(alertFilter === 'overdue' ? 'none' : 'overdue')}
            className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors tabular-nums ${
              alertFilter === 'overdue'
                ? 'bg-alert text-white border-alert'
                : 'bg-surface border-line text-alert hover:bg-alert/5'
            }`}
          >
            Overdue Loaners ({counts.overdue})
          </button>
          <button
            onClick={() => setAlertFilter(alertFilter === 'warranty' ? 'none' : 'warranty')}
            className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors tabular-nums ${
              alertFilter === 'warranty'
                ? 'bg-ink text-white border-ink'
                : 'bg-surface border-line text-ink-muted hover:text-ink hover:bg-surface-subtle'
            }`}
          >
            Warranty Alerts ({counts.warrantyRisk})
          </button>
          {alertFilter !== 'none' && (
            <button
              onClick={() => setAlertFilter('none')}
              className="px-2 py-1 text-xs text-ink-muted hover:text-ink"
            >
              Clear filter
            </button>
          )}
        </div>
      )}

      {/* Bulk Action Bar */}
      {selectedIds.length > 0 && (
        <div className="bg-ink text-white rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs font-medium tabular-nums">
            {selectedIds.length} {selectedIds.length === 1 ? 'asset' : 'assets'} selected
          </span>
          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => onOpenBulkLabels(selectedIds)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              Print Labels
            </button>
            <button
              onClick={() => {
                setBulkDestId(locations[0]?.id || '');
                setShowBulkTransferModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-accent hover:bg-accent-hover rounded-lg transition-colors"
            >
              <ArrowLeftRight className="w-3.5 h-3.5" />
              Transfer Selected
            </button>
            <button
              onClick={() => exportAssetsCsv(assets.filter((a) => selectedIds.includes(a.id)))}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/10 hover:bg-white/20 rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              CSV
            </button>
            <button
              onClick={() => setSelectedIds([])}
              className="px-2.5 py-1.5 text-xs text-white/75 hover:text-white"
            >
              Clear
            </button>
          </div>
        </div>
      )}

      {/* Filters Toolbar */}
      <div className="flex flex-col md:flex-row md:items-center gap-3 bg-surface border border-line rounded-xl p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tag, name, serial, MAC, GPON, PPPoE, location…"
            className="w-full min-h-[40px] pl-9 pr-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/30"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as 'all' | AssetStatus)}
            aria-label="Filter by status"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Statuses</option>
            {Object.entries(STATUS_META).map(([key, meta]) => (
              <option key={key} value={key}>
                {meta.label}
              </option>
            ))}
          </select>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'all' | AssetCategory)}
            aria-label="Filter by category"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Categories</option>
            {Object.entries(CATEGORY_LABELS).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>

          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
            aria-label="Filter by location"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Locations</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>

          <select
            value={alertFilter === 'low_stock' || alertFilter === 'warranty' ? alertFilter : 'all'}
            onChange={(e) => {
              const v = e.target.value;
              setAlertFilter(v === 'low_stock' || v === 'warranty' ? v : 'none');
            }}
            aria-label="Filter by stock or warranty"
            className={`min-h-[40px] px-3 text-xs font-medium border rounded-lg transition-colors ${
              alertFilter === 'low_stock'
                ? 'bg-caution/10 border-caution/40 text-caution font-semibold'
                : alertFilter === 'warranty'
                ? 'bg-ink text-white border-ink font-semibold'
                : 'bg-surface-subtle border-line text-ink'
            }`}
          >
            <option value="all">All Stock & Warranty</option>
            <option value="low_stock">Low Stock Only ({counts.lowStock})</option>
            <option value="warranty">Warranty Alerts ({counts.warrantyRisk})</option>
          </select>

          <button
            onClick={() => setDensity((d) => (d === 'comfortable' ? 'compact' : 'comfortable'))}
            title="Toggle row density"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink-muted hover:text-ink transition-colors whitespace-nowrap"
          >
            {density === 'compact' ? 'Compact' : 'Standard'}
          </button>
        </div>
      </div>

      {/* Table / Empty / Loading */}
      {loading ? (
        <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
          {[1, 2, 3, 4, 5].map((i) => (
            <div key={i} className="h-10 bg-surface-subtle rounded animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={alertFilter === 'low_stock' ? <CheckCircle2 className="w-5 h-5 text-nominal" /> : <Package className="w-5 h-5" />}
          title={
            assets.length === 0
              ? 'No assets registered yet'
              : alertFilter === 'low_stock'
              ? 'No low-stock items'
              : 'No matching assets'
          }
          description={
            assets.length === 0
              ? 'Scan a QR label to register hardware on arrival, import a CSV sheet, or load sample IT inventory from the Admin Portal.'
              : alertFilter === 'low_stock'
              ? 'All tracked non-serialized items are currently above their minimum stock threshold.'
              : 'Adjust your search query or filters to view more records.'
          }
          action={
            assets.length === 0 ? (
              <button
                onClick={onJumpToScan}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium bg-ink text-white rounded-lg hover:bg-ink/90"
              >
                <QrCode className="w-4 h-4" />
                Open QR Scanner
              </button>
            ) : alertFilter !== 'none' || statusFilter !== 'all' || categoryFilter !== 'all' || locationFilter !== 'all' || search.trim() ? (
              <button
                onClick={() => {
                  setAlertFilter('none');
                  setStatusFilter('all');
                  setCategoryFilter('all');
                  setLocationFilter('all');
                  setSearch('');
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium border border-line text-ink rounded-lg hover:bg-surface-subtle"
              >
                Reset Filters
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="bg-surface border border-line rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-line bg-surface-subtle/60 text-xs text-ink-subtle">
                  <th className="py-2.5 pl-4 pr-2 w-10">
                    <input
                      type="checkbox"
                      checked={selectedIds.length > 0 && selectedIds.length === filtered.length}
                      onChange={toggleSelectAll}
                      aria-label="Select all assets"
                      className="w-4 h-4 accent-accent rounded"
                    />
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                    <button onClick={() => handleSort('assetTag')} className="inline-flex items-center gap-1 hover:text-ink">
                      Asset Tag
                      <ArrowUpDown className={`w-3 h-3 ${sortField === 'assetTag' ? 'text-accent' : 'opacity-45'}`} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium">
                    <button onClick={() => handleSort('name')} className="inline-flex items-center gap-1 hover:text-ink">
                      Equipment
                      <ArrowUpDown className={`w-3 h-3 ${sortField === 'name' ? 'text-accent' : 'opacity-45'}`} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                    <button onClick={() => handleSort('status')} className="inline-flex items-center gap-1 hover:text-ink">
                      Status
                      <ArrowUpDown className={`w-3 h-3 ${sortField === 'status' ? 'text-accent' : 'opacity-45'}`} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">
                    <button onClick={() => handleSort('locationName')} className="inline-flex items-center gap-1 hover:text-ink">
                      Location
                      <ArrowUpDown className={`w-3 h-3 ${sortField === 'locationName' ? 'text-accent' : 'opacity-45'}`} />
                    </button>
                  </th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Custodian / Return</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                    <button onClick={() => handleSort('quantity')} className="inline-flex items-center gap-1 ml-auto hover:text-ink">
                      Qty
                      <ArrowUpDown className={`w-3 h-3 ${sortField === 'quantity' ? 'text-accent' : 'opacity-45'}`} />
                    </button>
                  </th>
                  {isAdmin && (
                    <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">
                      <button onClick={() => handleSort('unitCost')} className="inline-flex items-center gap-1 ml-auto hover:text-ink">
                        Unit Cost
                        <ArrowUpDown className={`w-3 h-3 ${sortField === 'unitCost' ? 'text-accent' : 'opacity-45'}`} />
                      </button>
                    </th>
                  )}
                  <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-sm">
                {filtered.map((asset) => {
                  const fin = financials.get(asset.id);
                  const low = isLowStock(asset);
                  const outOfStock = low && asset.quantity <= 0;
                  const deficit =
                    low && typeof asset.minStock === 'number' ? Math.max(0, asset.minStock - asset.quantity) : 0;
                  const due = getDueState(asset.expectedReturnDate, asset.status);
                  const warranty = asset.status !== 'retired' ? getWarrantyState(asset.warrantyEnd) : null;
                  const cellPad = density === 'compact' ? 'py-1.5' : 'py-2.5';
                  return (
                    <tr
                      key={asset.id}
                      onClick={() => setDetailAssetId(asset.id)}
                      className={`transition-colors cursor-pointer ${
                        outOfStock
                          ? 'bg-alert/[0.04] hover:bg-alert/[0.08]'
                          : low
                          ? 'bg-caution/[0.04] hover:bg-caution/[0.08]'
                          : 'hover:bg-surface-subtle/50'
                      }`}
                    >
                      <td
                        className={`${cellPad} pl-4 pr-2 border-l-[3px] ${
                          outOfStock
                            ? 'border-l-alert'
                            : low
                            ? 'border-l-caution'
                            : 'border-l-transparent'
                        }`}
                        onClick={(e) => {
                          e.stopPropagation();
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(asset.id)}
                          onChange={() => toggleSelect(asset.id)}
                          aria-label={`Select ${asset.assetTag}`}
                          className="w-4 h-4 accent-accent rounded"
                        />
                      </td>
                      <td className={`${cellPad} px-3 font-mono text-xs font-semibold text-ink whitespace-nowrap`}>
                        <div className="inline-flex items-center gap-1.5 group">
                          <span>{asset.assetTag}</span>
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleCopyText(asset.id, asset.assetTag, 'asset tag');
                            }}
                            title="Copy asset tag"
                            className="opacity-0 group-hover:opacity-100 text-ink-subtle hover:text-accent transition-opacity"
                          >
                            {copiedId === asset.id ? <Check className="w-3 h-3 text-nominal" /> : <Copy className="w-3 h-3" />}
                          </button>
                        </div>
                      </td>
                      <td className={`${cellPad} px-3 min-w-[200px]`}>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <p className="font-medium text-ink leading-tight">{asset.name}</p>
                          {low && (
                            <span
                              title={`Stock (${asset.quantity}) is at or below minimum threshold (${asset.minStock})`}
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-md border whitespace-nowrap ${
                                outOfStock
                                  ? 'bg-alert/10 text-alert border-alert/30'
                                  : 'bg-caution/10 text-caution border-caution/30'
                              }`}
                            >
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              {outOfStock ? 'Out of Stock' : 'Low Stock'}
                            </span>
                          )}
                          {warranty && (warranty.tone === 'alert' || warranty.tone === 'caution') && (
                            <span
                              title={warranty.label}
                              className={`inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold rounded-md border whitespace-nowrap ${
                                warranty.tone === 'alert'
                                  ? 'bg-alert/8 text-alert border-alert/25'
                                  : 'bg-surface-subtle text-caution border-caution/30'
                              }`}
                            >
                              {warranty.tone === 'alert' ? 'Warranty Expired' : 'Warranty ≤60d'}
                            </span>
                          )}
                          {asset.reservedFor && (
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold rounded-md border bg-accent/8 text-accent border-accent/25 whitespace-nowrap">
                              <Bookmark className="w-2.5 h-2.5 shrink-0" />
                              Held: {asset.reservedFor}
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-ink-subtle mt-0.5 truncate max-w-[300px]">
                          {CATEGORY_LABELS[asset.category]}
                          {asset.serialNumber ? ` · S/N ${asset.serialNumber}` : ''}
                          {asset.macAddress ? ` · MAC ${asset.macAddress}` : ''}
                          {asset.subscriberId ? ` · PPPoE ${asset.subscriberId}` : ''}
                          {asset.cpeStage && asset.cpeStage !== 'new' && asset.cpeStage !== 'deployed'
                            ? ` · ${CPE_STAGE_META[asset.cpeStage].label}`
                            : ''}
                          {asset.manufactureDate
                            ? ` · Batt ${getBatteryAgeLabel(asset.manufactureDate).label}`
                            : ''}
                        </p>
                      </td>
                      <td className={`${cellPad} px-3 whitespace-nowrap`}>
                        <StatusLabel status={asset.status} compact />
                      </td>
                      <td className={`${cellPad} px-3 text-xs text-ink whitespace-nowrap`}>
                        {asset.locationName}
                      </td>
                      <td className={`${cellPad} px-3 text-xs whitespace-nowrap`}>
                        <span className="text-ink-muted block">{asset.assignedTo || '—'}</span>
                        {due.label && (
                          <span
                            className={`font-mono text-[11px] font-medium ${
                              due.tone === 'alert'
                                ? 'text-alert'
                                : due.tone === 'caution'
                                ? 'text-caution'
                                : 'text-nominal'
                            }`}
                          >
                            {due.label}
                          </span>
                        )}
                      </td>
                      <td
                        className={`${cellPad} px-3 font-mono text-xs text-right tabular-nums whitespace-nowrap`}
                        onClick={(e) => {
                          if (!asset.isSerialized && asset.status !== 'retired') e.stopPropagation();
                        }}
                      >
                        <div className="inline-flex items-center justify-end gap-1.5">
                          {!asset.isSerialized && asset.status !== 'retired' && (
                            <button
                              disabled={adjustingId === asset.id || asset.quantity <= 0}
                              onClick={async () => {
                                setAdjustingId(asset.id);
                                try {
                                  await onQuickAdjustStock(asset, -1);
                                } finally {
                                  setAdjustingId(null);
                                }
                              }}
                              title="Issue 1 unit"
                              className="w-5 h-5 inline-flex items-center justify-center rounded border border-line text-ink-muted hover:text-ink hover:bg-surface-subtle disabled:opacity-35"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                          )}
                          <span className={`min-w-[1.5rem] text-center ${outOfStock ? 'font-bold text-alert' : low ? 'font-bold text-caution' : 'text-ink'}`}>
                            {formatQtyWithUnit(asset.quantity, asset.unitType)}
                          </span>
                          {!asset.isSerialized && asset.status !== 'retired' && (
                            <button
                              disabled={adjustingId === asset.id}
                              onClick={async () => {
                                setAdjustingId(asset.id);
                                try {
                                  await onQuickAdjustStock(asset, 1);
                                } finally {
                                  setAdjustingId(null);
                                }
                              }}
                              title="Receive 1 unit"
                              className="w-5 h-5 inline-flex items-center justify-center rounded border border-line text-ink-muted hover:text-nominal hover:bg-nominal/5 disabled:opacity-35"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        {low && (
                          <span
                            className={`block text-[10px] font-sans font-semibold mt-0.5 ${
                              outOfStock ? 'text-alert' : 'text-caution'
                            }`}
                          >
                            min {asset.minStock}
                            {deficit > 0 ? ` (−${deficit})` : ''}
                          </span>
                        )}
                      </td>
                      {isAdmin && (
                        <td className={`${cellPad} px-3 font-mono text-xs text-right text-ink tabular-nums whitespace-nowrap`}>
                          {fin ? formatCurrency(fin.unitCost, fin.currency) : '—'}
                        </td>
                      )}
                      <td
                        className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1">
                          {asset.status === 'in_transit' && (
                            <button
                              onClick={async () => {
                                const slip = await onConfirmTransferReceipt(asset);
                                if (slip) onOpenSlip(slip);
                              }}
                              title="Confirm transfer receipt"
                              className="px-2 py-1 text-[11px] font-medium text-accent border border-accent/30 bg-accent/5 hover:bg-accent/10 rounded-md mr-1"
                            >
                              Receive
                            </button>
                          )}
                          <button
                            onClick={() => openCloneAsset(asset)}
                            title="Clone specs for rapid intake"
                            className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-subtle rounded-md transition-colors"
                          >
                            <Copy className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => onOpenBulkLabels([asset.id])}
                            title="Print QR label"
                            className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-subtle rounded-md transition-colors"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>
                          {isAdmin ? (
                            <button
                              onClick={() => openEditModal(asset)}
                              title="Edit asset & pricing"
                              className="p-1.5 text-ink-subtle hover:text-accent hover:bg-surface-subtle rounded-md transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            <button
                              onClick={() => {
                                setAdjAsset(asset);
                                setAdjType('discrepancy');
                                setAdjStatus('missing');
                                setAdjReason('');
                              }}
                              title="Report discrepancy or adjustment"
                              className="p-1.5 text-ink-subtle hover:text-caution hover:bg-surface-subtle rounded-md transition-colors"
                            >
                              <FileWarning className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
        </>
      )}

      {/* Asset Detail Modal */}
      {detailAsset && (
        <ModalShell
          title={detailAsset.name}
          subtitle={`${detailAsset.assetTag} · ${CATEGORY_LABELS[detailAsset.category]}`}
          onClose={() => setDetailAssetId(null)}
          wide
        >
          <div className="space-y-5">
            {detailAsset.status === 'in_transit' && (
              <div className="p-3.5 rounded-lg bg-accent/5 border border-accent/20 flex items-center justify-between gap-3">
                <div className="text-xs">
                  <p className="font-semibold text-accent">Shipment In Transit</p>
                  <p className="text-ink-muted">Confirm physical arrival at {detailAsset.locationName}.</p>
                </div>
                <button
                  onClick={async () => {
                    const slip = await onConfirmTransferReceipt(detailAsset);
                    setDetailAssetId(null);
                    if (slip) onOpenSlip(slip);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Confirm Receipt
                </button>
              </div>
            )}

            {isLowStock(detailAsset) && (
              <div
                className={`p-3.5 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
                  detailAsset.quantity <= 0
                    ? 'bg-alert/5 border-alert/25'
                    : 'bg-caution/10 border-caution/30'
                }`}
              >
                <div className="flex items-start gap-2.5 text-xs">
                  <AlertTriangle
                    className={`w-4 h-4 shrink-0 mt-0.5 ${
                      detailAsset.quantity <= 0 ? 'text-alert' : 'text-caution'
                    }`}
                  />
                  <div>
                    <p
                      className={`font-semibold ${
                        detailAsset.quantity <= 0 ? 'text-alert' : 'text-caution'
                      }`}
                    >
                      {detailAsset.quantity <= 0 ? 'Out of Stock' : 'Below Minimum Stock Threshold'}
                    </p>
                    <p className="text-ink-muted mt-0.5 tabular-nums">
                      On hand: <strong className="font-mono text-ink">{detailAsset.quantity}</strong> · Minimum:{' '}
                      <strong className="font-mono text-ink">{detailAsset.minStock}</strong>
                      {typeof detailAsset.minStock === 'number' && detailAsset.minStock > detailAsset.quantity
                        ? ` (${detailAsset.minStock - detailAsset.quantity} short)`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => {
                    if (isAdmin) {
                      openEditModal(detailAsset);
                    } else {
                      setAdjAsset(detailAsset);
                      setAdjType('quantity_adjustment');
                      setAdjStatus('unchanged');
                      setAdjDelta(Math.max(1, (detailAsset.minStock || 10) - detailAsset.quantity));
                      setAdjReason(`Restock needed: current qty ${detailAsset.quantity} below min ${detailAsset.minStock}`);
                    }
                    setDetailAssetId(null);
                  }}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white rounded-lg ${
                    detailAsset.quantity <= 0
                      ? 'bg-alert hover:bg-alert/90'
                      : 'bg-caution hover:bg-caution/90'
                  }`}
                >
                  {isAdmin ? 'Update Stock' : 'Request Restock'}
                </button>
              </div>
            )}

            <div className="flex flex-col sm:flex-row gap-5 items-start">
              <div className="p-2.5 border border-line rounded-lg bg-white shrink-0">
                <QRCodeCanvas value={detailAsset.qrPayload} size={108} />
                <p className="font-mono text-[10px] text-center text-ink-muted mt-1">{detailAsset.assetTag}</p>
              </div>
              <div className="flex-1 grid grid-cols-2 gap-x-6 gap-y-3 text-xs w-full">
                <div>
                  <span className="text-ink-subtle block">Status</span>
                  <div className="mt-0.5"><StatusLabel status={detailAsset.status} /></div>
                </div>
                <div>
                  <span className="text-ink-subtle block">Location</span>
                  <span className="text-sm font-medium text-ink">{detailAsset.locationName}</span>
                </div>
                <div>
                  <span className="text-ink-subtle block">Serial / Lot</span>
                  <span className="font-mono text-sm text-ink">{detailAsset.serialNumber || '—'}</span>
                </div>
                <div>
                  <span className="text-ink-subtle block">Manufacturer / Model</span>
                  <span className="text-sm text-ink">
                    {[detailAsset.manufacturer, detailAsset.model].filter(Boolean).join(' ') || '—'}
                  </span>
                </div>
                <div>
                  <span className="text-ink-subtle block">Condition</span>
                  <span className="text-sm text-ink">{CONDITION_LABELS[detailAsset.condition]}</span>
                </div>
                <div>
                  <span className="text-ink-subtle block">Warranty</span>
                  <span className="text-sm text-ink">{getWarrantyState(detailAsset.warrantyEnd).label}</span>
                </div>
                {detailAsset.expectedReturnDate && detailAsset.status === 'assigned' && (
                  <div>
                    <span className="text-ink-subtle block">Expected Return</span>
                    <span
                      className={`font-mono text-sm font-semibold ${
                        getDueState(detailAsset.expectedReturnDate, detailAsset.status).tone === 'alert'
                          ? 'text-alert'
                          : 'text-ink'
                      }`}
                    >
                      {getDueState(detailAsset.expectedReturnDate, detailAsset.status).label}
                    </span>
                  </div>
                )}
                {!detailAsset.isSerialized && typeof detailAsset.minStock === 'number' && detailAsset.minStock > 0 && (
                  <div>
                    <span className="text-ink-subtle block">Reorder Threshold</span>
                    <div className="flex items-center gap-2 mt-0.5">
                      <span
                        className={`font-mono text-sm font-semibold tabular-nums ${
                          detailAsset.quantity <= 0
                            ? 'text-alert'
                            : isLowStock(detailAsset)
                            ? 'text-caution'
                            : 'text-ink'
                        }`}
                      >
                        {detailAsset.quantity} / min {detailAsset.minStock}
                      </span>
                      {isLowStock(detailAsset) && (
                        <span
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-md border ${
                            detailAsset.quantity <= 0
                              ? 'bg-alert/10 text-alert border-alert/30'
                              : 'bg-caution/10 text-caution border-caution/30'
                          }`}
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {detailAsset.quantity <= 0 ? 'Out' : 'Low'}
                        </span>
                      )}
                    </div>
                  </div>
                )}
                {isAdmin && (
                  <>
                    <div>
                      <span className="text-ink-subtle block">Unit Cost (Admin)</span>
                      <span className="font-mono text-sm font-semibold text-ink tabular-nums">
                        {financials.get(detailAsset.id)
                          ? formatCurrency(
                              financials.get(detailAsset.id)!.unitCost,
                              financials.get(detailAsset.id)!.currency
                            )
                          : 'Not set'}
                      </span>
                    </div>
                    <div>
                      <span className="text-ink-subtle block">Vendor / PO</span>
                      <span className="text-sm text-ink">
                        {[financials.get(detailAsset.id)?.vendor, financials.get(detailAsset.id)?.poNumber]
                          .filter(Boolean)
                          .join(' · ') || '—'}
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>

            {detailAsset.notes && (
              <div className="p-3 rounded-lg bg-surface-subtle text-xs text-ink-muted">
                {detailAsset.notes}
              </div>
            )}

            {/* Stock Reservation & Photo Evidence */}
            {(onReserveAsset || onAttachPhoto) && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-line">
                {onReserveAsset && (
                  <div className="p-3 rounded-lg bg-surface-subtle/60 border border-line space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                        <Bookmark className="w-3.5 h-3.5 text-accent" />
                        Job Reservation
                      </span>
                      {detailAsset.reservedFor && (
                        <button
                          type="button"
                          onClick={() => void onReserveAsset(detailAsset.id, '', '')}
                          className="text-[11px] font-medium text-alert hover:underline"
                        >
                          Release Hold
                        </button>
                      )}
                    </div>
                    {detailAsset.reservedFor ? (
                      <p className="text-xs text-accent font-medium">
                        Held for {detailAsset.reservedFor}
                        {detailAsset.reservedUntil ? ` until ${detailAsset.reservedUntil}` : ''}
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-1.5">
                        <input
                          value={reserveName}
                          onChange={(e) => setReserveName(e.target.value)}
                          placeholder="Client / job name"
                          className="flex-1 min-w-[120px] min-h-[34px] px-2.5 text-xs bg-surface border border-line rounded-md"
                        />
                        <input
                          type="date"
                          value={reserveUntil}
                          onChange={(e) => setReserveUntil(e.target.value)}
                          className="min-h-[34px] px-2 text-xs bg-surface border border-line rounded-md"
                        />
                        <button
                          type="button"
                          disabled={!reserveName.trim()}
                          onClick={async () => {
                            await onReserveAsset(detailAsset.id, reserveName.trim(), reserveUntil);
                            setReserveName('');
                            setReserveUntil('');
                          }}
                          className="min-h-[34px] px-3 text-xs font-semibold bg-accent text-white rounded-md disabled:opacity-45"
                        >
                          Hold
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {onAttachPhoto && (
                  <div className="p-3 rounded-lg bg-surface-subtle/60 border border-line space-y-2">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-ink inline-flex items-center gap-1.5">
                        <Camera className="w-3.5 h-3.5 text-ink-muted" />
                        Photo Evidence
                      </span>
                      <label className="px-2.5 py-1 text-[11px] font-medium border border-line bg-surface rounded-md text-ink hover:bg-surface-subtle cursor-pointer">
                        {detailAsset.photoEvidenceUrl ? 'Replace' : 'Upload'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="environment"
                          className="sr-only"
                          onChange={async (e) => {
                            const file = e.target.files?.[0];
                            if (!file) return;
                            const dataUrl = await compressPhotoEvidence(file);
                            await onAttachPhoto(detailAsset.id, dataUrl);
                          }}
                        />
                      </label>
                    </div>
                    {detailAsset.photoEvidenceUrl ? (
                      <img src={detailAsset.photoEvidenceUrl} alt="Asset condition evidence" className="w-full h-24 object-cover rounded-md border border-line" />
                    ) : (
                      <p className="text-[11px] text-ink-subtle">No handover or condition photo attached yet.</p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div>
              <h3 className="text-xs font-semibold text-ink-muted mb-2.5">Serial & Custody History</h3>
              {detailMovements.length === 0 ? (
                <p className="text-xs text-ink-subtle">No movements logged for this item yet.</p>
              ) : (
                <ul className="divide-y divide-line border border-line rounded-lg overflow-hidden">
                  {detailMovements.map((m) => {
                    const meta = MOVEMENT_LABELS[m.type];
                    return (
                      <li key={m.id} className="px-3.5 py-2.5 text-xs flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className={`font-semibold ${meta.colorClass}`}>{meta.label}</span>
                            <span className="text-ink-subtle">·</span>
                            <span className="font-mono text-ink-muted">{m.referenceNo}</span>
                            {m.custodianName && (
                              <>
                                <span className="text-ink-subtle">·</span>
                                <span className="text-ink">{m.custodianName}</span>
                              </>
                            )}
                          </div>
                          <p className="text-ink-muted mt-0.5">
                            {m.fromLocationName || 'External'} → {m.toLocationName || '—'}
                            {m.notes ? ` · ${m.notes}` : ''}
                          </p>
                        </div>
                        <span className="text-ink-subtle font-mono whitespace-nowrap shrink-0 tabular-nums">
                          {formatTimestamp(m.createdAt)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-line">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => void handleCopyText(`qr-${detailAsset.id}`, detailAsset.qrPayload, 'QR payload')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle"
                >
                  {copiedId === `qr-${detailAsset.id}` ? <Check className="w-3.5 h-3.5 text-nominal" /> : <QrCode className="w-3.5 h-3.5" />}
                  Copy QR
                </button>
                <button
                  onClick={() => {
                    openCloneAsset(detailAsset);
                    setDetailAssetId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Clone
                </button>
                <button
                  onClick={() => {
                    onOpenBulkLabels([detailAsset.id]);
                    setDetailAssetId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle"
                >
                  <Printer className="w-3.5 h-3.5" />
                  Label
                </button>
                <button
                  onClick={() => {
                    setAdjAsset(detailAsset);
                    setDetailAssetId(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-line rounded-lg text-ink-muted hover:text-caution"
                >
                  <FileWarning className="w-3.5 h-3.5" />
                  Adjustment
                </button>
              </div>
              {isAdmin && (
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      openEditModal(detailAsset);
                      setDetailAssetId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-ink text-white rounded-lg hover:bg-ink/90"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  <button
                    onClick={async () => {
                      await onDeleteAssetAdmin(detailAsset.id);
                      setDetailAssetId(null);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-alert border border-alert/30 rounded-lg hover:bg-alert/5"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        </ModalShell>
      )}

      {/* CSV Import Modal */}
      {showImportModal && (
        <CsvImportModal
          existingAssets={assets}
          locations={locations}
          isAdmin={isAdmin}
          onClose={() => setShowImportModal(false)}
          onImport={onBulkImport}
        />
      )}

      {/* Bulk Transfer Modal */}
      {showBulkTransferModal && (
        <ModalShell
          title={`Transfer ${selectedIds.length} Selected Assets`}
          subtitle="Logs a shared dispatch reference and marks items In Transit"
          onClose={() => setShowBulkTransferModal(false)}
        >
          <form onSubmit={(e) => void handleBulkTransferSubmit(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Destination Location</label>
              <select
                value={bulkDestId}
                onChange={(e) => setBulkDestId(e.target.value)}
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              >
                {locations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.name} ({loc.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Transfer Note / Courier Ref</label>
              <input
                value={bulkNote}
                onChange={(e) => setBulkNote(e.target.value)}
                placeholder="e.g. Internal crate #4 to Lab"
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowBulkTransferModal(false)} className="min-h-[40px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted">
                Cancel
              </button>
              <button type="submit" disabled={busy} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50">
                {busy ? 'Transferring…' : 'Dispatch & Generate Slip'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Add / Clone Asset Modal */}
      {showAddModal && (
        <ModalShell title="Register IT Asset" subtitle="Logs an initial GRN movement automatically" onClose={() => setShowAddModal(false)} wide>
          <form onSubmit={(e) => void handleSaveNew(e)} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Asset Tag *</label>
                <input required value={newTag} onChange={(e) => setNewTag(normalizeAssetTag(e.target.value))} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Item Name *</label>
                <input required value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="e.g. ThinkPad T14s Gen 5" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Category</label>
                <select value={newCategory} onChange={(e) => setNewCategory(e.target.value as AssetCategory)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Location *</label>
                <select value={newLocId} onChange={(e) => setNewLocId(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.name} ({loc.code})</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Manufacturer</label>
                <input value={newMfg} onChange={(e) => setNewMfg(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Model</label>
                <input value={newModel} onChange={(e) => setNewModel(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Serial / Lot Number</label>
                <input value={newSerial} onChange={(e) => setNewSerial(e.target.value)} placeholder="Scan or type unique S/N" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Condition</label>
                <select value={newCond} onChange={(e) => setNewCond(e.target.value as AssetCondition)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(CONDITION_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">MAC Address</label>
                <input value={newMac} onChange={(e) => setNewMac(e.target.value)} placeholder="AA:BB:CC:11:22:33" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">GPON SN</label>
                  <input value={newGpon} onChange={(e) => setNewGpon(e.target.value)} placeholder="HWTC..." className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">IMEI / SN2</label>
                  <input value={newSecondarySerial} onChange={(e) => setNewSecondarySerial(e.target.value)} placeholder="Optional" className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">OLT / PON Port</label>
                <input value={newPonPort} onChange={(e) => setNewPonPort(e.target.value)} placeholder="e.g. OLT-1 0/1/4" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Unit Type</label>
                  <select value={newUnitType} onChange={(e) => setNewUnitType(e.target.value as AssetUnitType)} className="w-full min-h-[40px] px-2 text-xs bg-surface-subtle border border-line rounded-lg">
                    <option value="pcs">pcs</option><option value="meters">meters (m)</option><option value="roll">roll</option><option value="box">box</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Mfg Date (Batt)</label>
                  <input type="date" value={newMfgDate} onChange={(e) => setNewMfgDate(e.target.value)} className="w-full min-h-[40px] px-2 text-xs bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-ink">
                <input type="checkbox" checked={newSerialized} onChange={(e) => setNewSerialized(e.target.checked)} className="w-4 h-4 accent-accent" />
                Serialized unit
              </label>
              {!newSerialized && (
                <>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-ink-muted">Qty</span>
                    <input type="number" min={1} value={newQty} onChange={(e) => setNewQty(Math.max(1, Number(e.target.value) || 1))} className="w-16 min-h-[36px] px-2 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs text-ink-muted">Min Stock</span>
                    <input type="number" min={0} value={newMinStock} onChange={(e) => setNewMinStock(e.target.value)} placeholder="Alert" className="w-16 min-h-[36px] px-2 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                </>
              )}
              <div className="flex items-center gap-2 ml-auto">
                <span className="text-xs text-ink-muted">Warranty End</span>
                <input type="date" value={newWarranty} onChange={(e) => setNewWarranty(e.target.value)} className="min-h-[36px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg" />
              </div>
            </div>
            {isAdmin && (
              <div className="space-y-3 pt-3 border-t border-line">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Base Cost</label>
                    <input type="number" min={0} step="0.01" value={newCost} onChange={(e) => setNewCost(e.target.value)} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Customs/Ship</label>
                    <input type="number" min={0} step="0.01" value={newLandedExtra} onChange={(e) => setNewLandedExtra(e.target.value)} placeholder="Landed +" className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Currency</label>
                    <select value={newCurrency} onChange={(e) => setNewCurrency(e.target.value as CurrencyCode)} className="w-full min-h-[38px] px-2 text-sm bg-surface-subtle border border-line rounded-lg">
                      <option value="NPR">NPR</option><option value="USD">USD</option><option value="INR">INR</option><option value="EUR">EUR</option><option value="GBP">GBP</option><option value="SGD">SGD</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Vendor</label>
                    <input value={newVendor} onChange={(e) => setNewVendor(e.target.value)} className="w-full min-h-[38px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Retail MRP</label>
                    <input type="number" min={0} step="0.01" value={newRetailPrice} onChange={(e) => setNewRetailPrice(e.target.value)} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Dealer Rate</label>
                    <input type="number" min={0} step="0.01" value={newDealerPrice} onChange={(e) => setNewDealerPrice(e.target.value)} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">Corporate</label>
                    <input type="number" min={0} step="0.01" value={newCorporatePrice} onChange={(e) => setNewCorporatePrice(e.target.value)} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-ink-muted mb-1">PO #</label>
                    <input value={newPo} onChange={(e) => setNewPo(e.target.value)} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                  </div>
                </div>
              </div>
            )}
            <input value={newNotes} onChange={(e) => setNewNotes(e.target.value)} placeholder="Notes (optional)" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddModal(false)} className="min-h-[40px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busy} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50">
                {busy ? 'Saving…' : 'Save Asset'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Admin Edit Modal */}
      {editingAsset && isAdmin && (
        <ModalShell title={`Edit ${editingAsset.assetTag}`} subtitle="Admin master record & isolated pricing" onClose={() => setEditingAsset(null)} wide>
          <form onSubmit={(e) => void handleSaveEdit(e)} className="space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Item Name</label>
                <input required value={editForm.name} onChange={(e) => setEditForm({...editForm, name: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Status</label>
                <select value={editForm.status} onChange={(e) => setEditForm({...editForm, status: e.target.value as AssetStatus})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Location</label>
                <select value={editForm.locationId} onChange={(e) => setEditForm({...editForm, locationId: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {locations.map((loc) => (
                    <option key={loc.id} value={loc.id}>{loc.name}</option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Quantity</label>
                  <input type="number" min={0} value={editForm.quantity} onChange={(e) => setEditForm({...editForm, quantity: Number(e.target.value) || 0})} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Min Stock</label>
                  <input type="number" min={0} value={editForm.minStock} onChange={(e) => setEditForm({...editForm, minStock: e.target.value})} placeholder="Off" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Serial / Lot</label>
                <input value={editForm.serialNumber} onChange={(e) => setEditForm({...editForm, serialNumber: e.target.value})} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Assigned Custodian</label>
                <input value={editForm.assignedTo} onChange={(e) => setEditForm({...editForm, assignedTo: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Expected Return (Loaner)</label>
                <input type="date" value={editForm.expectedReturnDate} onChange={(e) => setEditForm({...editForm, expectedReturnDate: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Warranty End</label>
                <input type="date" value={editForm.warrantyEnd} onChange={(e) => setEditForm({...editForm, warrantyEnd: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">MAC Address</label>
                <input value={editForm.macAddress} onChange={(e) => setEditForm({...editForm, macAddress: e.target.value})} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">GPON SN</label>
                  <input value={editForm.gponSn} onChange={(e) => setEditForm({...editForm, gponSn: e.target.value})} className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">IMEI / SN2</label>
                  <input value={editForm.secondarySerial} onChange={(e) => setEditForm({...editForm, secondarySerial: e.target.value})} className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Subscriber PPPoE ID</label>
                <input value={editForm.subscriberId} onChange={(e) => setEditForm({...editForm, subscriberId: e.target.value})} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">PON Port</label>
                  <input value={editForm.ponPort} onChange={(e) => setEditForm({...editForm, ponPort: e.target.value})} className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">CPE Stage</label>
                  <select value={editForm.cpeStage} onChange={(e) => setEditForm({...editForm, cpeStage: e.target.value as CpeStage})} className="w-full min-h-[40px] px-2 text-xs bg-surface-subtle border border-line rounded-lg">
                    {Object.entries(CPE_STAGE_META).map(([k, v]) => (
                      <option key={k} value={k}>{v.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Unit Type</label>
                  <select value={editForm.unitType} onChange={(e) => setEditForm({...editForm, unitType: e.target.value as AssetUnitType})} className="w-full min-h-[40px] px-2 text-xs bg-surface-subtle border border-line rounded-lg">
                    <option value="pcs">pcs</option><option value="meters">meters (m)</option><option value="roll">roll</option><option value="box">box</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Mfg Date (Batt)</label>
                  <input type="date" value={editForm.manufactureDate} onChange={(e) => setEditForm({...editForm, manufactureDate: e.target.value})} className="w-full min-h-[40px] px-2 text-xs bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
            </div>

            <div className="space-y-3 pt-3 border-t border-line">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Unit Cost (Private)</label>
                  <input type="number" min={0} step="0.01" value={editForm.unitCost} onChange={(e) => setEditForm({...editForm, unitCost: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Customs/Ship</label>
                  <input type="number" min={0} step="0.01" value={editForm.landedCostExtra} onChange={(e) => setEditForm({...editForm, landedCostExtra: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Currency</label>
                  <select value={editForm.currency} onChange={(e) => setEditForm({...editForm, currency: e.target.value as CurrencyCode})} className="w-full min-h-[38px] px-2 text-sm bg-surface-subtle border border-line rounded-lg">
                    <option value="NPR">NPR</option><option value="USD">USD</option><option value="INR">INR</option><option value="EUR">EUR</option><option value="GBP">GBP</option><option value="SGD">SGD</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Vendor</label>
                  <input value={editForm.vendor} onChange={(e) => setEditForm({...editForm, vendor: e.target.value})} className="w-full min-h-[38px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Retail MRP</label>
                  <input type="number" min={0} step="0.01" value={editForm.retailPrice} onChange={(e) => setEditForm({...editForm, retailPrice: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Dealer Rate</label>
                  <input type="number" min={0} step="0.01" value={editForm.dealerPrice} onChange={(e) => setEditForm({...editForm, dealerPrice: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">Corporate</label>
                  <input type="number" min={0} step="0.01" value={editForm.corporatePrice} onChange={(e) => setEditForm({...editForm, corporatePrice: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-ink-muted mb-1">PO Number</label>
                  <input value={editForm.poNumber} onChange={(e) => setEditForm({...editForm, poNumber: e.target.value})} className="w-full min-h-[38px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Notes</label>
              <input value={editForm.notes} onChange={(e) => setEditForm({...editForm, notes: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setEditingAsset(null)} className="min-h-[40px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busy} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50">
                {busy ? 'Saving…' : 'Save Changes'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* Adjustment Request Modal */}
      {adjAsset && (
        <ModalShell title="Request Adjustment" subtitle={`${adjAsset.assetTag} · Sent to Admin Portal for approval`} onClose={() => setAdjAsset(null)}>
          <form onSubmit={(e) => void handleSubmitAdj(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Request Type</label>
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                <option value="discrepancy">Discrepancy / Missing</option>
                <option value="quantity_adjustment">Quantity Adjustment</option>
                <option value="retire_asset">Retire / Dispose Asset</option>
              </select>
            </div>
            {adjType === 'quantity_adjustment' && (
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Quantity Delta (+/-)</label>
                <input type="number" value={adjDelta} onChange={(e) => setAdjDelta(Number(e.target.value))} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
            )}
            {adjType !== 'retire_asset' && (
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Proposed Status</label>
                <select value={adjStatus} onChange={(e) => setAdjStatus(e.target.value as typeof adjStatus)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  <option value="missing">Missing</option>
                  <option value="maintenance">Maintenance</option>
                  <option value="available">Available</option>
                  <option value="unchanged">Keep Current</option>
                </select>
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Reason *</label>
              <textarea
                required
                minLength={3}
                rows={3}
                value={adjReason}
                onChange={(e) => setAdjReason(e.target.value)}
                placeholder="Describe discrepancy, physical count difference, or end-of-life reason…"
                className="w-full p-3 text-sm bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setAdjAsset(null)} className="min-h-[40px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busy} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50">
                Submit Request
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
};
