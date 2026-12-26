import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  ArrowLeftRight,
  Boxes,
  Cable,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  Lock,
  Map as MapIcon,
  MessageCircle,
  Plus,
  Printer,
  Radio,
  RadioTower,
  RefreshCw,
  Router,
  Scissors,
  Search,
  Trash2,
  Wrench,
} from 'lucide-react';
import {buildWhatsAppUrl, compressPhotoEvidence} from '../lib/comms';
import {
  formatCurrency,
  formatQtyWithUnit,
  formatTimestamp,
  generateReferenceNo,
  isLowStock,
} from '../lib/format';
import {
  ActorInfo,
  AssetFinancialRecord,
  AssetRecord,
  BundleKitItem,
  BundleKitRecord,
  BundleKitType,
  CommercialDocType,
  CommercialOrderItem,
  CommercialOrderRecord,
  CPE_STAGE_META,
  CpeStage,
  CurrencyCode,
  FiberPatchRecord,
  GisCableRecord,
  GisNodeRecord,
  GisSpliceRecord,
  KIT_TYPE_LABELS,
  LocationRecord,
  MaintenanceTaskRecord,
  MaintenanceTaskType,
  MovementPayload,
  OutageIncidentRecord,
  FiberRemnantRecord,
  PAYMENT_METHOD_LABELS,
  PaymentMethod,
  PoleLeaseRecord,
  RouteCutSheetRecord,
  SERVICE_STATUS_META,
  ServiceTicketRecord,
  ServiceTicketStatus,
  SlipData,
  SpliceLogRecord,
  SplitterRatio,
  TechSettlementRecord,
  ToastMessage,
  TowerInspectionRecord,
  UpsRuntimeLogRecord,
} from '../types';
import {InfraFieldPanel} from './InfraFieldPanel';
import {FtthGisView} from './FtthGisView';
import {NetworkOpsPanel} from './NetworkOpsPanel';
import {NocToolsPanel} from './NocToolsPanel';
import {EmptyState, ModalShell} from './UI';

type IspTab = 'gis' | 'cpe' | 'network' | 'noc' | 'infra' | 'fiber' | 'kits' | 'rma' | 'orders';

interface IspOpsViewProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  financials: Map<string, AssetFinancialRecord>;
  serviceTickets: ServiceTicketRecord[];
  bundleKits: BundleKitRecord[];
  quotes: CommercialOrderRecord[];
  spliceLogs: SpliceLogRecord[];
  maintenanceTasks: MaintenanceTaskRecord[];
  techSettlements: TechSettlementRecord[];
  isAdmin: boolean;
  actorName: string;
  onExecuteMovement: (payload: MovementPayload, currentAsset: AssetRecord | undefined) => Promise<SlipData | null>;
  onSwapDevice: (
    faulty: AssetRecord,
    spare: AssetRecord,
    reason: string,
    returnLocation: LocationRecord,
    openRma: boolean
  ) => Promise<void>;
  onUpdateCpeStage: (asset: AssetRecord, stage: CpeStage) => Promise<void>;
  onCreateTicket: (input: {
    asset: AssetRecord;
    customerName: string;
    customerPhone: string;
    subscriberId: string;
    faultDescription: string;
    distributorName: string;
    underWarranty: boolean;
  }) => Promise<void>;
  onUpdateTicket: (
    ticketId: string,
    updates: {
      status: ServiceTicketStatus;
      distributorName: string;
      replacementTag: string;
      faultDescription: string;
      laborCharge?: number;
      photoEvidenceUrl?: string;
    }
  ) => Promise<void>;
  onDeductTicketPart: (ticket: ServiceTicketRecord, partAsset: AssetRecord, qty: number) => Promise<void>;
  onDeleteTicket: (ticketId: string) => Promise<void>;
  onCreateKit: (input: {name: string; kitType: BundleKitType; description: string; items: BundleKitItem[]}) => Promise<void>;
  onDeleteKit: (kitId: string) => Promise<void>;
  onExecuteKit: (kit: BundleKitRecord, recipient: string, subscriberId: string) => Promise<SlipData | null>;
  onCreateOrder: (input: {
    docType: CommercialDocType;
    partyName: string;
    partyPhone: string;
    currency: CurrencyCode;
    vatRate: number;
    paymentMethod?: PaymentMethod;
    freightCostTotal?: number;
    customsDocRef?: string;
    batchGroup?: string;
    notes: string;
    items: CommercialOrderItem[];
  }) => Promise<void>;
  onUpdateOrderStatus: (orderId: string, status: CommercialOrderRecord['status']) => Promise<void>;
  onDeleteOrder: (orderId: string) => Promise<void>;
  onFulfillOrder: (order: CommercialOrderRecord) => Promise<SlipData | null>;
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
  onOpenSlip: (slip: SlipData) => void;
  fiberPatches?: FiberPatchRecord[];
  routeCutSheets?: RouteCutSheetRecord[];
  outageIncidents?: OutageIncidentRecord[];
  poleLeases?: PoleLeaseRecord[];
  towerInspections?: TowerInspectionRecord[];
  upsRuntimeLogs?: UpsRuntimeLogRecord[];
  fiberRemnants?: FiberRemnantRecord[];
  gisNodes?: GisNodeRecord[];
  gisCables?: GisCableRecord[];
  gisSplices?: GisSpliceRecord[];
  actor?: ActorInfo;
  onToast?: (t: Omit<ToastMessage, 'id'>) => void;
  onAssignTicketLoaner?: (
    ticketId: string,
    loanerAsset: AssetRecord | null,
    returned: boolean
  ) => Promise<void>;
}

export const IspOpsView: React.FC<IspOpsViewProps> = ({
  assets,
  locations,
  financials,
  serviceTickets,
  bundleKits,
  quotes,
  spliceLogs,
  maintenanceTasks,
  techSettlements,
  isAdmin,
  actorName,
  onExecuteMovement,
  onSwapDevice,
  onUpdateCpeStage,
  onCreateTicket,
  onUpdateTicket,
  onDeductTicketPart,
  onDeleteTicket,
  onCreateKit,
  onDeleteKit,
  onExecuteKit,
  onCreateOrder,
  onUpdateOrderStatus,
  onDeleteOrder,
  onFulfillOrder,
  onCreateSplice,
  onDeleteSplice,
  onCreateMaintenance,
  onCompleteMaintenance,
  onDeleteMaintenance,
  onCreateSettlement,
  onSettleShift,
  onDeleteSettlement,
  onUpdateLocationCoords,
  onOpenSlip,
  fiberPatches = [],
  routeCutSheets = [],
  outageIncidents = [],
  poleLeases = [],
  towerInspections = [],
  upsRuntimeLogs = [],
  fiberRemnants = [],
  gisNodes = [],
  gisCables = [],
  gisSplices = [],
  actor,
  onToast,
  onAssignTicketLoaner,
}) => {
  const [tab, setTab] = useState<IspTab>('cpe');
  const [cpeSearch, setCpeSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Swap modal
  const [swapTarget, setSwapTarget] = useState<AssetRecord | null>(null);
  const [swapSpareId, setSwapSpareId] = useState('');
  const [swapReturnLocId, setSwapReturnLocId] = useState('');
  const [swapReason, setSwapReason] = useState('');
  const [swapOpenRma, setSwapOpenRma] = useState(true);

  // Fiber cut state
  const [cutTarget, setCutTarget] = useState<AssetRecord | null>(null);
  const [cutMeters, setCutMeters] = useState(50);
  const [cutSubscriber, setCutSubscriber] = useState('');
  const [cutNote, setCutNote] = useState('');

  // Kit create / issue state
  const [showKitModal, setShowKitModal] = useState(false);
  const [kitName, setKitName] = useState('');
  const [kitType, setKitType] = useState<BundleKitType>('ftth_install');
  const [kitDesc, setKitDesc] = useState('');
  const [kitItems, setKitItems] = useState<BundleKitItem[]>([]);
  const [kitPickAssetId, setKitPickAssetId] = useState('');
  const [kitPickQty, setKitPickQty] = useState(1);

  const [issueKitTarget, setIssueKitTarget] = useState<BundleKitRecord | null>(null);
  const [issueRecipient, setIssueRecipient] = useState('');
  const [issueSubId, setIssueSubId] = useState('');

  // RMA modal
  const [showRmaModal, setShowRmaModal] = useState(false);
  const [rmaAssetId, setRmaAssetId] = useState('');
  const [rmaCustomer, setRmaCustomer] = useState('');
  const [rmaPhone, setRmaPhone] = useState('');
  const [rmaSubId, setRmaSubId] = useState('');
  const [rmaFault, setRmaFault] = useState('');
  const [rmaDist, setRmaDist] = useState('');
  const [editingTicket, setEditingTicket] = useState<ServiceTicketRecord | null>(null);
  const [ticketForm, setTicketForm] = useState<{
    status: ServiceTicketStatus;
    distributorName: string;
    replacementTag: string;
    faultDescription: string;
    laborCharge: string;
    photoEvidenceUrl: string;
  }>({status: 'received', distributorName: '', replacementTag: '', faultDescription: '', laborCharge: '', photoEvidenceUrl: ''});
  const [partPickId, setPartPickId] = useState('');
  const [partPickQty, setPartPickQty] = useState(1);

  // Commercial Quote / PO modal
  const [showOrderModal, setShowOrderModal] = useState(false);
  const [orderType, setOrderType] = useState<CommercialDocType>('quote');
  const [orderParty, setOrderParty] = useState('');
  const [orderPhone, setOrderPhone] = useState('');
  const [orderCurrency, setOrderCurrency] = useState<CurrencyCode>('NPR');
  const [orderVatEnabled, setOrderVatEnabled] = useState(true);
  const [orderPriceTier, setOrderPriceTier] = useState<'retail' | 'dealer' | 'corporate' | 'cost'>('retail');
  const [orderPaymentMethod, setOrderPaymentMethod] = useState<PaymentMethod>('cash');
  const [orderFreightCost, setOrderFreightCost] = useState('');
  const [orderCustomsRef, setOrderCustomsRef] = useState('');
  const [orderBatchGroup, setOrderBatchGroup] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const [orderItems, setOrderItems] = useState<CommercialOrderItem[]>([]);
  const [orderPickAssetId, setOrderPickAssetId] = useState('');
  const [orderPickQty, setOrderPickQty] = useState(1);
  const [orderPickRate, setOrderPickRate] = useState('');

  // Derived data
  const networkAssets = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.category === 'cpe' ||
          a.category === 'network' ||
          Boolean(a.subscriberId || a.macAddress || a.gponSn || a.ponPort || a.cpeStage)
      ),
    [assets]
  );

  const deployedCpes = useMemo(() => {
    const q = cpeSearch.trim().toLowerCase();
    return networkAssets.filter((a) => {
      const isDeployed = Boolean(a.subscriberId) || a.cpeStage === 'deployed' || (a.category === 'cpe' && a.status === 'assigned');
      if (!isDeployed) return false;
      if (!q) return true;
      return (
        a.assetTag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.subscriberId || '').toLowerCase().includes(q) ||
        (a.subscriberName || '').toLowerCase().includes(q) ||
        (a.subscriberPhone || '').toLowerCase().includes(q) ||
        (a.macAddress || '').toLowerCase().includes(q) ||
        (a.gponSn || '').toLowerCase().includes(q) ||
        (a.ponPort || '').toLowerCase().includes(q)
      );
    });
  }, [networkAssets, cpeSearch]);

  const recoveryQueue = useMemo(() => {
    const q = cpeSearch.trim().toLowerCase();
    return assets.filter((a) => {
      const stage = a.cpeStage;
      const inQueue = stage === 'needs_testing' || stage === 'refurbished' || stage === 'scrap';
      if (!inQueue) return false;
      if (!q) return true;
      return (
        a.assetTag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        (a.macAddress || '').toLowerCase().includes(q) ||
        (a.gponSn || '').toLowerCase().includes(q)
      );
    });
  }, [assets, cpeSearch]);

  const spareCpes = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.status === 'available' &&
          (a.category === 'cpe' || a.category === 'network') &&
          a.id !== swapTarget?.id
      ),
    [assets, swapTarget]
  );

  const fiberDrums = useMemo(
    () => assets.filter((a) => a.unitType === 'meters' || a.category === 'fiber'),
    [assets]
  );

  const openRmaCount = useMemo(
    () => serviceTickets.filter((t) => t.status !== 'returned').length,
    [serviceTickets]
  );

  const openSwapModal = (asset: AssetRecord) => {
    setSwapTarget(asset);
    const firstSpare = assets.find(
      (a) => a.status === 'available' && (a.category === 'cpe' || a.category === 'network') && a.id !== asset.id
    );
    setSwapSpareId(firstSpare?.id || '');
    const labLoc = locations.find((l) => l.type === 'lab') || locations[0];
    setSwapReturnLocId(labLoc?.id || '');
    setSwapReason('');
    setSwapOpenRma(true);
  };

  const handleConfirmSwap = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!swapTarget) return;
    const spare = assets.find((a) => a.id === swapSpareId);
    const retLoc = locations.find((l) => l.id === swapReturnLocId);
    if (!spare || !retLoc) return;
    setBusyId('swap');
    try {
      await onSwapDevice(swapTarget, spare, swapReason.trim() || 'Faulty CPE replaced on site', retLoc, swapOpenRma);
      setSwapTarget(null);
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmCut = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cutTarget || cutMeters <= 0) return;
    setBusyId(cutTarget.id);
    try {
      const refNo = generateReferenceNo('issue');
      const slip = await onExecuteMovement(
        {
          assetId: cutTarget.id,
          assetTag: cutTarget.assetTag,
          assetName: cutTarget.name,
          serialNumber: cutTarget.serialNumber,
          type: 'issue',
          quantityDelta: -Math.min(cutMeters, cutTarget.quantity),
          newStatus: cutTarget.status,
          fromLocationId: cutTarget.locationId,
          fromLocationName: cutTarget.locationName,
          toLocationId: cutTarget.locationId,
          toLocationName: cutTarget.locationName,
          custodianName: cutSubscriber.trim() || 'Field Drop Wire',
          subscriberId: cutSubscriber.trim(),
          notes: `Fiber cut: ${cutMeters}m${cutSubscriber.trim() ? ` · Sub ${cutSubscriber.trim()}` : ''}${cutNote.trim() ? ` · ${cutNote.trim()}` : ''}`,
          referenceNo: refNo,
        },
        cutTarget
      );
      setCutTarget(null);
      setCutSubscriber('');
      setCutNote('');
      if (slip) onOpenSlip(slip);
    } finally {
      setBusyId(null);
    }
  };

  const handleAddKitItem = () => {
    const asset = assets.find((a) => a.id === kitPickAssetId);
    if (!asset || kitPickQty <= 0) return;
    setKitItems((prev) => {
      const existing = prev.find((i) => i.assetId === asset.id);
      if (existing) {
        return prev.map((i) => (i.assetId === asset.id ? {...i, qty: i.qty + kitPickQty} : i));
      }
      return [
        ...prev,
        {
          assetId: asset.id,
          assetTag: asset.assetTag,
          assetName: asset.name,
          qty: kitPickQty,
          unitType: asset.unitType,
        },
      ];
    });
    setKitPickQty(1);
  };

  const handleSaveKit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!kitName.trim() || kitItems.length === 0) return;
    setBusyId('kit');
    try {
      await onCreateKit({
        name: kitName.trim(),
        kitType,
        description: kitDesc.trim(),
        items: kitItems,
      });
      setShowKitModal(false);
      setKitName('');
      setKitDesc('');
      setKitItems([]);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveRma = async (e: React.FormEvent) => {
    e.preventDefault();
    const asset = assets.find((a) => a.id === rmaAssetId);
    if (!asset || !rmaFault.trim()) return;
    setBusyId('rma');
    try {
      const underWarranty = Boolean(
        asset.warrantyEnd && asset.warrantyEnd >= localDateIso()
      );
      await onCreateTicket({
        asset,
        customerName: rmaCustomer.trim() || asset.subscriberName || asset.assignedTo,
        customerPhone: rmaPhone.trim() || asset.subscriberPhone || '',
        subscriberId: rmaSubId.trim() || asset.subscriberId || '',
        faultDescription: rmaFault.trim(),
        distributorName: rmaDist.trim(),
        underWarranty,
      });
      setShowRmaModal(false);
      setRmaCustomer('');
      setRmaPhone('');
      setRmaSubId('');
      setRmaFault('');
      setRmaDist('');
    } finally {
      setBusyId(null);
    }
  };

  const resolveTierRate = (assetId: string, tier: typeof orderPriceTier): number => {
    const fin = financials.get(assetId);
    if (!fin) return 0;
    if (tier === 'retail' && typeof fin.retailPrice === 'number') return fin.retailPrice;
    if (tier === 'dealer' && typeof fin.dealerPrice === 'number') return fin.dealerPrice;
    if (tier === 'corporate' && typeof fin.corporatePrice === 'number') return fin.corporatePrice;
    return (fin.unitCost || 0) + (fin.landedCostExtra || 0);
  };

  const handleAddOrderItem = () => {
    const asset = assets.find((a) => a.id === orderPickAssetId);
    if (!asset || orderPickQty <= 0) return;
    const rate = orderPickRate !== '' ? Math.max(0, Number(orderPickRate) || 0) : resolveTierRate(asset.id, orderPriceTier);
    setOrderItems((prev) => [
      ...prev,
      {
        assetId: asset.id,
        assetTag: asset.assetTag,
        name: asset.name,
        qty: orderPickQty,
        unitRate: rate,
      },
    ]);
    setOrderPickQty(1);
    setOrderPickRate('');
  };

  const handleSaveOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderParty.trim() || orderItems.length === 0) return;
    setBusyId('order');
    try {
      await onCreateOrder({
        docType: orderType,
        partyName: orderParty.trim(),
        partyPhone: orderPhone.trim(),
        currency: orderCurrency,
        vatRate: orderVatEnabled ? 13 : 0,
        paymentMethod: orderPaymentMethod,
        ...(orderType === 'po' && orderFreightCost !== ''
          ? {freightCostTotal: Math.max(0, Number(orderFreightCost) || 0)}
          : {}),
        ...(orderType === 'po' && orderCustomsRef.trim()
          ? {customsDocRef: orderCustomsRef.trim()}
          : {}),
        ...(orderType === 'po' && orderBatchGroup.trim()
          ? {batchGroup: orderBatchGroup.trim()}
          : {}),
        notes: orderNotes.trim(),
        items: orderItems,
      });
      setShowOrderModal(false);
      setOrderParty('');
      setOrderPhone('');
      setOrderFreightCost('');
      setOrderCustomsRef('');
      setOrderBatchGroup('');
      setOrderNotes('');
      setOrderItems([]);
    } finally {
      setBusyId(null);
    }
  };

  const openOrderSlip = (order: CommercialOrderRecord) => {
    onOpenSlip({
      referenceNo: order.docNo,
      type: order.docType === 'po' ? 'grn' : 'issue',
      createdAtIso: new Date().toISOString(),
      actorName,
      fromLocationName: order.docType === 'po' ? order.partyName : 'ICT Store / Depot',
      toLocationName: order.docType === 'po' ? 'ICT Store / Depot' : order.partyName,
      custodianName: order.partyName,
      subscriberPhone: order.partyPhone || undefined,
      currency: order.currency,
      vatRate: order.vatRate,
      subtotal: order.subtotal,
      totalAmount: order.totalAmount,
      notes: order.notes || (order.docType === 'po' ? 'Supplier Purchase Order' : 'Commercial Quotation / Proforma'),
      items: order.items.map((i) => ({
        assetTag: i.assetTag,
        name: i.name,
        serialNumber: '',
        quantityDelta: order.docType === 'po' ? i.qty : -i.qty,
        unitRate: i.unitRate,
      })),
    });
  };

  const openRmaSlip = (ticket: ServiceTicketRecord) => {
    const asset = assets.find((a) => a.id === ticket.assetId);
    onOpenSlip({
      referenceNo: ticket.ticketNo,
      type: 'maintenance',
      createdAtIso: new Date().toISOString(),
      actorName,
      fromLocationName: ticket.customerName || 'Customer',
      toLocationName: ticket.distributorName || 'Repair Lab',
      custodianName: ticket.customerName || ticket.subscriberId || 'Walk-in',
      subscriberId: ticket.subscriberId || undefined,
      subscriberPhone: ticket.customerPhone || undefined,
      macAddress: asset?.macAddress || undefined,
      gponSn: asset?.gponSn || undefined,
      warrantyEnd: asset?.warrantyEnd || undefined,
      photoEvidenceUrl: ticket.photoEvidenceUrl || undefined,
      notes: `RMA Status: ${SERVICE_STATUS_META[ticket.status].label} · Fault: ${ticket.faultDescription}${ticket.replacementTag ? ` · Replacement: ${ticket.replacementTag}` : ''}${ticket.laborCharge ? ` · Labor: NPR ${ticket.laborCharge}` : ''}${ticket.partsUsed?.length ? ` · Parts: ${ticket.partsUsed.map((p) => `${p.assetTag} ×${p.qty}`).join(', ')}` : ''}`,
      items: [
        {
          assetTag: ticket.assetTag,
          name: ticket.assetName,
          serialNumber: asset?.serialNumber || '',
          quantityDelta: 1,
        },
      ],
    });
  };

  const needsTestingCount = assets.filter((a) => a.cpeStage === 'needs_testing').length;

  return (
    <div className="space-y-5">
      {/* Header & Sub-tab Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">ISP &amp; Shop Operations</h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            {deployedCpes.length} deployed CPE · {needsTestingCount} needs testing · {fiberDrums.length} fiber drums · {openRmaCount} open RMA
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg overflow-x-auto self-start sm:self-auto max-w-full">
          {[
            {id: 'cpe' as IspTab, label: 'Subscribers & CPE', icon: Router},
            {id: 'gis' as IspTab, label: 'FTTH GIS Map', icon: MapIcon},
            {id: 'network' as IspTab, label: 'Network & Map', icon: MapIcon},
            {id: 'noc' as IspTab, label: 'NOC Tools', icon: Radio},
            {id: 'infra' as IspTab, label: 'Infra & Audit', icon: RadioTower},
            {id: 'fiber' as IspTab, label: 'Fiber Drums', icon: Cable},
            {id: 'kits' as IspTab, label: 'Install Kits', icon: Boxes},
            {id: 'rma' as IspTab, label: openRmaCount > 0 ? `RMA (${openRmaCount})` : 'RMA', icon: Wrench},
            {id: 'orders' as IspTab, label: 'Quotes & POs', icon: FileSpreadsheet},
          ].map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  tab === t.id
                    ? 'bg-surface text-ink border border-line shadow-xs'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB: OCTANET-STYLE FTTH GIS MAPPING STUDIO */}
      {tab === 'gis' && actor && onToast && (
        <FtthGisView
          nodes={gisNodes}
          cables={gisCables}
          splices={gisSplices}
          locations={locations}
          spliceLogs={spliceLogs}
          assets={assets}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* TAB: NETWORK OPS, OLT/PON CAPACITY, GOOGLE MAP, SPLICES, OUTAGE, MAINTENANCE, SETTLEMENTS, LOANERS */}
      {tab === 'network' && (
        <NetworkOpsPanel
          assets={assets}
          locations={locations}
          spliceLogs={spliceLogs}
          maintenanceTasks={maintenanceTasks}
          techSettlements={techSettlements}
          isAdmin={isAdmin}
          actorName={actorName}
          onCreateSplice={onCreateSplice}
          onDeleteSplice={onDeleteSplice}
          onCreateMaintenance={onCreateMaintenance}
          onCompleteMaintenance={onCompleteMaintenance}
          onDeleteMaintenance={onDeleteMaintenance}
          onCreateSettlement={onCreateSettlement}
          onSettleShift={onSettleShift}
          onDeleteSettlement={onDeleteSettlement}
          onUpdateLocationCoords={onUpdateLocationCoords}
        />
      )}

      {/* TAB: NOC TOOLS (#1–#7) */}
      {tab === 'noc' && actor && onToast && (
        <NocToolsPanel
          assets={assets}
          fiberPatches={fiberPatches}
          routeCutSheets={routeCutSheets}
          outageIncidents={outageIncidents}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* TAB: INFRA, TOWERS, FIRMWARE & CHURN (Batch 4 #1–#7) */}
      {tab === 'infra' && actor && onToast && (
        <InfraFieldPanel
          assets={assets}
          poleLeases={poleLeases}
          towerInspections={towerInspections}
          upsRuntimeLogs={upsRuntimeLogs}
          fiberRemnants={fiberRemnants}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* TAB 1: SUBSCRIBERS, CPE SWAP & REFURB QUEUE */}
      {tab === 'cpe' && (
        <div className="space-y-4">
          <div className="relative bg-surface border border-line rounded-xl p-3">
            <Search className="w-4 h-4 text-ink-subtle absolute left-6 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={cpeSearch}
              onChange={(e) => setCpeSearch(e.target.value)}
              placeholder="Search PPPoE ID, subscriber name, phone, MAC, GPON SN, or PON port…"
              className="w-full min-h-[40px] pl-9 pr-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/30"
            />
          </div>

          <div className="bg-surface border border-line rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-ink">Deployed Customer CPE &amp; Routers</h2>
              <span className="font-mono text-xs text-ink-subtle tabular-nums">{deployedCpes.length} units</span>
            </div>
            {deployedCpes.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-muted">
                No deployed subscriber CPE found. Issue a router/ONT with a PPPoE ID from the Scanner tab, or add MAC/GPON/PPPoE details in Asset Ledger.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface-subtle/60 text-ink-subtle">
                      <th className="py-2.5 pl-4 pr-3 font-medium">Tag / Device</th>
                      <th className="py-2.5 px-3 font-medium">Subscriber / PPPoE</th>
                      <th className="py-2.5 px-3 font-medium">MAC / GPON SN</th>
                      <th className="py-2.5 px-3 font-medium">PON Port / Site</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {deployedCpes.map((a) => (
                      <tr key={a.id} className="hover:bg-surface-subtle/40">
                        <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                          <p className="font-mono font-semibold text-ink">{a.assetTag}</p>
                          <p className="text-ink-muted">{a.name}</p>
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <p className="font-mono font-medium text-accent">{a.subscriberId || a.assignedTo || '—'}</p>
                          <p className="text-ink-subtle">
                            {[a.subscriberName, a.subscriberPhone].filter(Boolean).join(' · ') || 'No phone'}
                          </p>
                        </td>
                        <td className="py-3 px-3 font-mono whitespace-nowrap text-ink-muted">
                          <p>{a.macAddress || '—'}</p>
                          {a.gponSn && <p className="text-ink-subtle">{a.gponSn}</p>}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <p className="font-mono text-ink">{a.ponPort || '—'}</p>
                          <p className="text-ink-subtle">{a.locationName}</p>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <button
                            onClick={() => openSwapModal(a)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[36px] text-xs font-medium text-accent border border-accent/30 bg-accent/5 hover:bg-accent/10 rounded-lg"
                          >
                            <ArrowLeftRight className="w-3.5 h-3.5" />
                            Swap
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {/* Recovered / Refurbished CPE Stock */}
          <div className="bg-surface border border-line rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-line flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-ink">Recovered &amp; Refurbished CPE Queue</h2>
                <p className="text-xs text-ink-muted">Separate pulled customer units before re-issuing to new subscribers</p>
              </div>
              <span className="font-mono text-xs text-ink-subtle tabular-nums">{recoveryQueue.length} units</span>
            </div>
            {recoveryQueue.length === 0 ? (
              <div className="p-6 text-center text-xs text-ink-muted">
                No recovered CPE awaiting testing or refurbishment. Returned or swapped routers appear here automatically.
              </div>
            ) : (
              <ul className="divide-y divide-line">
                {recoveryQueue.map((a) => {
                  const stage = a.cpeStage || 'needs_testing';
                  return (
                    <li key={a.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono font-semibold text-ink">{a.assetTag}</span>
                          <span className="text-ink-subtle">·</span>
                          <span className="font-medium text-ink">{a.name}</span>
                          <span className="text-ink-subtle">·</span>
                          <span className={`font-semibold ${CPE_STAGE_META[stage].colorClass}`}>
                            {CPE_STAGE_META[stage].label}
                          </span>
                        </div>
                        <p className="text-ink-subtle mt-0.5 font-mono">
                          {a.locationName}
                          {a.macAddress ? ` · MAC ${a.macAddress}` : ''}
                          {a.gponSn ? ` · GPON ${a.gponSn}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {stage !== 'refurbished' && (
                          <button
                            disabled={busyId === a.id}
                            onClick={async () => {
                              setBusyId(a.id);
                              try {
                                await onUpdateCpeStage(a, 'refurbished');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] font-medium text-nominal border border-nominal/30 bg-nominal/5 hover:bg-nominal/10 rounded-lg disabled:opacity-45"
                          >
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Mark Refurbished
                          </button>
                        )}
                        {stage !== 'needs_testing' && (
                          <button
                            disabled={busyId === a.id}
                            onClick={async () => {
                              setBusyId(a.id);
                              try {
                                await onUpdateCpeStage(a, 'needs_testing');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[34px] font-medium text-caution border border-caution/30 hover:bg-caution/5 rounded-lg disabled:opacity-45"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            Needs Testing
                          </button>
                        )}
                        {stage !== 'scrap' && (
                          <button
                            disabled={busyId === a.id}
                            onClick={async () => {
                              setBusyId(a.id);
                              try {
                                await onUpdateCpeStage(a, 'scrap');
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="px-3 py-1.5 min-h-[34px] font-medium text-alert border border-alert/30 hover:bg-alert/5 rounded-lg disabled:opacity-45"
                          >
                            Scrap
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: FIBER CABLE DRUMS & METER TRACKING */}
      {tab === 'fiber' && (
        fiberDrums.length === 0 ? (
          <EmptyState
            icon={<Cable className="w-5 h-5" />}
            title="No fiber drums or cable rolls tracked"
            description="Register a fiber reel in the Asset Ledger with Category 'Fiber Cable / Drum' and Unit 'meters (m)' to deduct exact drop lengths per installation."
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {fiberDrums.map((drum) => {
              const capacity = Math.max(drum.quantity, (drum.minStock || 250) * 4, 1000);
              const pct = Math.max(0, Math.min(100, (drum.quantity / capacity) * 100));
              const low = isLowStock(drum);
              return (
                <div key={drum.id} className="bg-surface border border-line rounded-xl p-5 space-y-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-xs text-ink-subtle">
                        <span className="font-mono font-semibold text-ink">{drum.assetTag}</span>
                        <span>·</span>
                        <span>{drum.locationName}</span>
                      </div>
                      <h3 className="text-base font-semibold text-ink mt-0.5 truncate">{drum.name}</h3>
                    </div>
                    <div className="text-right shrink-0">
                      <p className={`font-mono text-2xl font-bold tabular-nums ${low ? 'text-caution' : 'text-ink'}`}>
                        {formatQtyWithUnit(drum.quantity, drum.unitType || 'meters')}
                      </p>
                      <p className="text-[11px] text-ink-subtle">remaining</p>
                    </div>
                  </div>

                  <div className="h-2.5 bg-surface-subtle rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        drum.quantity <= 0 ? 'bg-alert' : low ? 'bg-caution' : 'bg-accent'
                      }`}
                      style={{width: `${pct}%`}}
                    />
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {[50, 100, 150, 250].map((m) => (
                      <button
                        key={m}
                        disabled={drum.quantity < m}
                        onClick={() => {
                          setCutTarget(drum);
                          setCutMeters(m);
                          setCutSubscriber('');
                          setCutNote('');
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 min-h-[36px] font-mono text-xs font-medium border border-line bg-surface-subtle hover:border-accent hover:text-accent rounded-lg disabled:opacity-40"
                      >
                        <Scissors className="w-3 h-3" />
                        −{m}m
                      </button>
                    ))}
                    <button
                      disabled={drum.quantity <= 0}
                      onClick={() => {
                        setCutTarget(drum);
                        setCutMeters(Math.min(75, drum.quantity));
                        setCutSubscriber('');
                        setCutNote('');
                      }}
                      className="px-3 py-1.5 min-h-[36px] text-xs font-semibold bg-ink text-white hover:bg-ink/90 rounded-lg ml-auto disabled:opacity-40"
                    >
                      Custom Cut
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {/* TAB 3: INSTALL KITS & PC BUILD BOM BUNDLES */}
      {tab === 'kits' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              One-tap bundles deduct multiple SKUs (ONT + patch cord + rosette + drop wire, or PC builds) in a single slip.
            </p>
            <button
              onClick={() => {
                setKitPickAssetId(assets[0]?.id || '');
                setShowKitModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New Kit / Bundle
            </button>
          </div>

          {bundleKits.length === 0 ? (
            <EmptyState
              icon={<Boxes className="w-5 h-5" />}
              title="No install kits or combo bundles yet"
              description="Create an FTTH Install Kit, Custom PC Build, or CCTV Package to deduct all parts atomically."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {bundleKits.map((kit) => (
                <div key={kit.id} className="bg-surface border border-line rounded-xl p-5 flex flex-col gap-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-accent">
                        {KIT_TYPE_LABELS[kit.kitType]}
                      </p>
                      <h3 className="text-base font-semibold text-ink mt-0.5 truncate">{kit.name}</h3>
                    </div>
                    {isAdmin && (
                      <button
                        onClick={() => void onDeleteKit(kit.id)}
                        aria-label={`Delete ${kit.name}`}
                        className="p-1.5 text-ink-subtle hover:text-alert rounded-md"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                  {kit.description && <p className="text-xs text-ink-muted">{kit.description}</p>}
                  <ul className="divide-y divide-line border border-line rounded-lg text-xs flex-1">
                    {kit.items.map((item, idx) => (
                      <li key={`${item.assetId}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                        <span className="truncate text-ink">{item.assetName}</span>
                        <span className="font-mono font-semibold text-ink-muted whitespace-nowrap shrink-0 tabular-nums">
                          {formatQtyWithUnit(item.qty, item.unitType)}
                        </span>
                      </li>
                    ))}
                  </ul>
                  <button
                    onClick={() => {
                      setIssueKitTarget(kit);
                      setIssueRecipient('');
                      setIssueSubId('');
                    }}
                    className="w-full min-h-[40px] px-4 text-xs font-semibold bg-ink text-white hover:bg-ink/90 rounded-lg transition-colors"
                  >
                    Issue Kit &amp; Deduct Stock
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* TAB 4: RMA & REPAIR TICKETS */}
      {tab === 'rma' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-ink-muted">
              Track faulty laptops, ONTs, and routers through Received → Distributor → Repaired/Replaced → Returned.
            </p>
            <button
              onClick={() => {
                setRmaAssetId(assets[0]?.id || '');
                setShowRmaModal(true);
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              New RMA Ticket
            </button>
          </div>

          {serviceTickets.length === 0 ? (
            <EmptyState
              icon={<Wrench className="w-5 h-5" />}
              title="No RMA or repair tickets"
              description="Open a service ticket directly or trigger one automatically during a customer CPE device swap."
            />
          ) : (
            <div className="bg-surface border border-line rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-line bg-surface-subtle/60 text-ink-subtle">
                      <th className="py-2.5 pl-4 pr-3 font-medium">Ticket / Device</th>
                      <th className="py-2.5 px-3 font-medium">Customer / Fault</th>
                      <th className="py-2.5 px-3 font-medium">Distributor / Swap</th>
                      <th className="py-2.5 px-3 font-medium">Status</th>
                      <th className="py-2.5 pl-3 pr-4 font-medium text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {serviceTickets.map((t) => (
                      <tr key={t.id} className="hover:bg-surface-subtle/40">
                        <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                          <p className="font-mono font-semibold text-ink">{t.ticketNo}</p>
                          <p className="text-ink-muted">
                            {t.assetTag} · {t.underWarranty ? <span className="text-nominal">Warranty</span> : 'Out of warranty'}
                          </p>
                        </td>
                        <td className="py-3 px-3 min-w-[200px]">
                          <p className="font-medium text-ink">
                            {t.customerName || t.subscriberId || 'Walk-in'}
                            {t.customerPhone ? ` (${t.customerPhone})` : ''}
                          </p>
                          <p className="text-ink-muted truncate max-w-[260px]">{t.faultDescription}</p>
                          {(Boolean(t.partsUsed?.length) || Boolean(t.laborCharge)) && (
                            <p className="text-[11px] font-mono text-ink-subtle mt-0.5 tabular-nums">
                              {t.partsUsed?.length ? `${t.partsUsed.length} part(s) used` : ''}
                              {t.partsUsed?.length && t.laborCharge ? ' · ' : ''}
                              {t.laborCharge ? `Labor ${formatCurrency(t.laborCharge, 'NPR')}` : ''}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap text-ink-muted">
                          <p>{t.distributorName || 'In-house lab'}</p>
                          {t.replacementTag && <p className="font-mono text-accent">Swap: {t.replacementTag}</p>}
                        </td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <select
                            value={t.status}
                            onChange={(e) =>
                              void onUpdateTicket(t.id, {
                                status: e.target.value as ServiceTicketStatus,
                                distributorName: t.distributorName,
                                replacementTag: t.replacementTag,
                                faultDescription: t.faultDescription,
                              })
                            }
                            className={`min-h-[34px] px-2 text-xs font-semibold bg-surface-subtle border border-line rounded-md ${SERVICE_STATUS_META[t.status].colorClass}`}
                          >
                            {Object.entries(SERVICE_STATUS_META).map(([k, v]) => (
                              <option key={k} value={k}>
                                {v.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            {t.customerPhone && (
                              <a
                                href={buildWhatsAppUrl(
                                  t.customerPhone,
                                  `Namaste ${t.customerName || 'Customer'}, update for RMA ${t.ticketNo} (${t.assetTag}): ${SERVICE_STATUS_META[t.status].label}.${t.laborCharge ? ` Labor: NPR ${t.laborCharge}.` : ''}`
                                )}
                                target="_blank"
                                rel="noopener noreferrer"
                                title="Send WhatsApp update"
                                className="p-1.5 text-nominal hover:bg-nominal/10 rounded-md"
                              >
                                <MessageCircle className="w-3.5 h-3.5" />
                              </a>
                            )}
                            <button
                              onClick={() => openRmaSlip(t)}
                              title="Print RMA receipt"
                              className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-subtle rounded-md"
                            >
                              <Printer className="w-3.5 h-3.5" />
                            </button>
                            <button
                              onClick={() => {
                                setEditingTicket(t);
                                setPartPickId(assets.find((a) => !a.isSerialized && a.quantity > 0)?.id || assets[0]?.id || '');
                                setPartPickQty(1);
                                setTicketForm({
                                  status: t.status,
                                  distributorName: t.distributorName,
                                  replacementTag: t.replacementTag,
                                  faultDescription: t.faultDescription,
                                  laborCharge: typeof t.laborCharge === 'number' ? String(t.laborCharge) : '',
                                  photoEvidenceUrl: t.photoEvidenceUrl || '',
                                });
                              }}
                              className="px-2.5 py-1 text-[11px] font-medium border border-line rounded-md text-ink hover:bg-surface-subtle"
                            >
                              Edit
                            </button>
                            {isAdmin && (
                              <button
                                onClick={() => void onDeleteTicket(t.id)}
                                aria-label="Delete ticket"
                                className="p-1.5 text-ink-subtle hover:text-alert rounded-md"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: QUOTES, PROFORMA & SUPPLIER POs (ADMIN ONLY) */}
      {tab === 'orders' && (
        !isAdmin ? (
          <div className="bg-surface border border-line rounded-xl p-10 text-center">
            <Lock className="w-6 h-6 text-ink-subtle mx-auto mb-2.5" />
            <h2 className="text-base font-semibold text-ink">Admin-Only Commercial Ledger</h2>
            <p className="text-xs text-ink-muted mt-1 max-w-md mx-auto">
              Purchase orders, wholesale/dealer rates, VAT quotations, and landed costs are isolated to Admin accounts.
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-xs text-ink-muted">
                Convert approved quotations directly into stock-out slips, or receive Supplier POs into GRN inventory.
              </p>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setOrderType('po');
                    setOrderPriceTier('cost');
                    setOrderPickAssetId(assets[0]?.id || '');
                    setOrderItems([]);
                    setShowOrderModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface hover:bg-surface-subtle text-ink rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Supplier PO
                </button>
                <button
                  onClick={() => {
                    setOrderType('quote');
                    setOrderPriceTier('retail');
                    setOrderPickAssetId(assets[0]?.id || '');
                    setOrderItems([]);
                    setShowOrderModal(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white hover:bg-accent-hover rounded-lg"
                >
                  <Plus className="w-3.5 h-3.5" />
                  New Quotation
                </button>
              </div>
            </div>

            {quotes.length === 0 ? (
              <EmptyState
                icon={<FileSpreadsheet className="w-5 h-5" />}
                title="No quotations or purchase orders yet"
                description="Draft a VAT-ready hardware quote for corporate/school clients or log a vendor Purchase Order to match incoming GRN shipments."
              />
            ) : (
              <div className="bg-surface border border-line rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-line bg-surface-subtle/60 text-ink-subtle">
                        <th className="py-2.5 pl-4 pr-3 font-medium">Doc #</th>
                        <th className="py-2.5 px-3 font-medium">Party / Client</th>
                        <th className="py-2.5 px-3 font-medium">Status</th>
                        <th className="py-2.5 px-3 font-medium text-right">Total (inc. VAT)</th>
                        <th className="py-2.5 pl-3 pr-4 font-medium text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {quotes.map((o) => {
                        const done = o.status === 'dispatched' || o.status === 'received' || o.status === 'cancelled';
                        return (
                          <tr key={o.id} className="hover:bg-surface-subtle/40">
                            <td className="py-3 pl-4 pr-3 whitespace-nowrap">
                              <p className="font-mono font-semibold text-ink">{o.docNo}</p>
                              <p className="text-ink-subtle uppercase text-[10px]">
                                {o.docType === 'po' ? 'Purchase Order' : 'Quotation'} · {o.items.length} line{o.items.length === 1 ? '' : 's'}
                              </p>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <p className="font-medium text-ink">{o.partyName}</p>
                              <p className="text-ink-subtle">{formatTimestamp(o.createdAt)}</p>
                            </td>
                            <td className="py-3 px-3 whitespace-nowrap">
                              <span
                                className={`font-semibold capitalize ${
                                  o.status === 'dispatched' || o.status === 'received'
                                    ? 'text-nominal'
                                    : o.status === 'approved'
                                    ? 'text-accent'
                                    : o.status === 'cancelled'
                                    ? 'text-alert'
                                    : 'text-ink-muted'
                                }`}
                              >
                                {o.status}
                              </span>
                            </td>
                            <td className="py-3 px-3 font-mono text-right whitespace-nowrap tabular-nums">
                              <p className="font-semibold text-ink">{formatCurrency(o.totalAmount, o.currency)}</p>
                              <p className="text-[10px] text-ink-subtle">
                                {o.vatRate > 0 ? `incl. ${o.vatRate}% VAT` : 'No VAT'}
                              </p>
                            </td>
                            <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  onClick={() => openOrderSlip(o)}
                                  title="Print / share invoice slip"
                                  className="p-1.5 text-ink-subtle hover:text-ink hover:bg-surface-subtle rounded-md"
                                >
                                  <Printer className="w-3.5 h-3.5" />
                                </button>
                                {!done && o.status === 'draft' && (
                                  <button
                                    onClick={() => void onUpdateOrderStatus(o.id, 'approved')}
                                    className="px-2.5 py-1 text-[11px] font-medium border border-accent/30 text-accent rounded-md hover:bg-accent/5"
                                  >
                                    Approve
                                  </button>
                                )}
                                {!done && (
                                  <button
                                    disabled={busyId === o.id}
                                    onClick={async () => {
                                      setBusyId(o.id);
                                      try {
                                        const slip = await onFulfillOrder(o);
                                        if (slip) onOpenSlip(slip);
                                      } finally {
                                        setBusyId(null);
                                      }
                                    }}
                                    className="px-2.5 py-1 text-[11px] font-semibold bg-accent text-white rounded-md hover:bg-accent-hover disabled:opacity-45"
                                  >
                                    {o.docType === 'po' ? 'Receive GRN' : 'Dispatch'}
                                  </button>
                                )}
                                <button
                                  onClick={() => void onDeleteOrder(o.id)}
                                  aria-label="Delete document"
                                  className="p-1.5 text-ink-subtle hover:text-alert rounded-md"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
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
          </div>
        )
      )}

      {/* SWAP DEVICE MODAL */}
      {swapTarget && (
        <ModalShell
          title={`Swap ${swapTarget.assetTag}`}
          subtitle={`Subscriber: ${swapTarget.subscriberId || swapTarget.assignedTo || 'Customer'} — atomic replacement`}
          onClose={() => setSwapTarget(null)}
        >
          <form onSubmit={(e) => void handleConfirmSwap(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Replacement Spare Unit *</label>
              <select
                required
                value={swapSpareId}
                onChange={(e) => setSwapSpareId(e.target.value)}
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              >
                {spareCpes.length === 0 ? (
                  <option value="">No available CPE spare found</option>
                ) : (
                  spareCpes.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.assetTag} — {s.name} ({s.locationName})
                    </option>
                  ))
                )}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Return Faulty Unit To</label>
              <select
                required
                value={swapReturnLocId}
                onChange={(e) => setSwapReturnLocId(e.target.value)}
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              >
                {locations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name} ({l.code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Fault Reason</label>
              <input
                value={swapReason}
                onChange={(e) => setSwapReason(e.target.value)}
                placeholder="e.g. Red LOS light / No Wi-Fi / Power adapter dead"
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-ink-muted">
              <input
                type="checkbox"
                checked={swapOpenRma}
                onChange={(e) => setSwapOpenRma(e.target.checked)}
                className="w-4 h-4 accent-accent rounded"
              />
              Automatically open an RMA / Repair ticket for {swapTarget.assetTag}
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setSwapTarget(null)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">
                Cancel
              </button>
              <button
                type="submit"
                disabled={busyId === 'swap' || spareCpes.length === 0}
                className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45"
              >
                {busyId === 'swap' ? 'Swapping…' : 'Confirm Device Swap'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* FIBER CUT MODAL */}
      {cutTarget && (
        <ModalShell
          title={`Cut Fiber from ${cutTarget.assetTag}`}
          subtitle={`${formatQtyWithUnit(cutTarget.quantity, cutTarget.unitType || 'meters')} available on drum`}
          onClose={() => setCutTarget(null)}
        >
          <form onSubmit={(e) => void handleConfirmCut(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Cut Length (meters) *</label>
              <input
                type="number"
                required
                min={1}
                max={cutTarget.quantity}
                value={cutMeters}
                onChange={(e) => setCutMeters(Math.max(1, Number(e.target.value) || 1))}
                className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Subscriber PPPoE / POP Site</label>
              <input
                value={cutSubscriber}
                onChange={(e) => setCutSubscriber(e.target.value)}
                placeholder="e.g. ppp-ktm-1042 or POP-NORTH"
                className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Note</label>
              <input
                value={cutNote}
                onChange={(e) => setCutNote(e.target.value)}
                placeholder="Tech name, pole ID, or drop span note"
                className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setCutTarget(null)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">
                Cancel
              </button>
              <button type="submit" disabled={busyId === cutTarget.id} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45">
                Deduct {cutMeters}m
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* CREATE KIT MODAL */}
      {showKitModal && (
        <ModalShell title="Create Install Kit / BOM Bundle" subtitle="Group items for one-tap deduction" onClose={() => setShowKitModal(false)} wide>
          <form onSubmit={(e) => void handleSaveKit(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Kit Name *</label>
                <input required value={kitName} onChange={(e) => setKitName(e.target.value)} placeholder="e.g. New FTTH Home Install Kit" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Bundle Type</label>
                <select value={kitType} onChange={(e) => setKitType(e.target.value as BundleKitType)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(KIT_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
            <input value={kitDesc} onChange={(e) => setKitDesc(e.target.value)} placeholder="Short description (optional)" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />

            <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-line">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-ink-muted mb-1">Add Item</label>
                <select value={kitPickAssetId} onChange={(e) => setKitPickAssetId(e.target.value)} className="w-full min-h-[40px] px-3 text-xs bg-surface-subtle border border-line rounded-lg">
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.assetTag} — {a.name} ({formatQtyWithUnit(a.quantity, a.unitType)})
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-24">
                <label className="block text-xs font-medium text-ink-muted mb-1">Qty / m</label>
                <input type="number" min={1} value={kitPickQty} onChange={(e) => setKitPickQty(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <button type="button" onClick={handleAddKitItem} className="min-h-[40px] px-4 text-xs font-semibold bg-ink text-white rounded-lg hover:bg-ink/90">
                Add
              </button>
            </div>

            {kitItems.length > 0 && (
              <ul className="divide-y divide-line border border-line rounded-lg text-xs">
                {kitItems.map((item, idx) => (
                  <li key={`${item.assetId}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="truncate font-medium text-ink">{item.assetTag} · {item.assetName}</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-ink-muted">{formatQtyWithUnit(item.qty, item.unitType)}</span>
                      <button type="button" onClick={() => setKitItems((prev) => prev.filter((_, i) => i !== idx))} className="text-ink-subtle hover:text-alert">
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowKitModal(false)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busyId === 'kit' || kitItems.length === 0} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg disabled:opacity-45">
                Save Kit
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* ISSUE KIT MODAL */}
      {issueKitTarget && (
        <ModalShell title={`Issue "${issueKitTarget.name}"`} subtitle="Atomically deducts every line item below" onClose={() => setIssueKitTarget(null)}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusyId('issue-kit');
              try {
                const slip = await onExecuteKit(issueKitTarget, issueRecipient.trim(), issueSubId.trim());
                setIssueKitTarget(null);
                if (slip) onOpenSlip(slip);
              } finally {
                setBusyId(null);
              }
            }}
            className="space-y-3.5"
          >
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Technician / Customer Name *</label>
              <input required value={issueRecipient} onChange={(e) => setIssueRecipient(e.target.value)} placeholder="e.g. Ramesh Tech / Sharma Residence" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Subscriber PPPoE ID (optional)</label>
              <input value={issueSubId} onChange={(e) => setIssueSubId(e.target.value)} placeholder="e.g. ppp-ktm-2041" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setIssueKitTarget(null)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busyId === 'issue-kit'} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg disabled:opacity-45">
                Deduct Kit &amp; Slip
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* NEW RMA MODAL */}
      {showRmaModal && (
        <ModalShell title="Open RMA / Repair Ticket" subtitle="Tracks warranty claims through distributor return" onClose={() => setShowRmaModal(false)}>
          <form onSubmit={(e) => void handleSaveRma(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Asset / Device *</label>
              <select required value={rmaAssetId} onChange={(e) => setRmaAssetId(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>{a.assetTag} — {a.name}</option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Customer Name</label>
                <input value={rmaCustomer} onChange={(e) => setRmaCustomer(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Phone</label>
                <input value={rmaPhone} onChange={(e) => setRmaPhone(e.target.value)} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">PPPoE ID</label>
                <input value={rmaSubId} onChange={(e) => setRmaSubId(e.target.value)} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Distributor / Service Center</label>
                <input value={rmaDist} onChange={(e) => setRmaDist(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Fault Description *</label>
              <textarea required rows={2} value={rmaFault} onChange={(e) => setRmaFault(e.target.value)} placeholder="Describe defect or symptoms…" className="w-full p-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowRmaModal(false)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busyId === 'rma'} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg disabled:opacity-45">
                Create RMA Ticket
              </button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* EDIT RMA MODAL */}
      {editingTicket && (
        <ModalShell title={`Edit ${editingTicket.ticketNo}`} subtitle={editingTicket.assetTag} onClose={() => setEditingTicket(null)} wide>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await onUpdateTicket(editingTicket.id, {
                status: ticketForm.status,
                distributorName: ticketForm.distributorName,
                replacementTag: ticketForm.replacementTag,
                faultDescription: ticketForm.faultDescription,
                ...(ticketForm.laborCharge !== ''
                  ? {laborCharge: Math.max(0, Number(ticketForm.laborCharge) || 0)}
                  : {}),
                ...(ticketForm.photoEvidenceUrl
                  ? {photoEvidenceUrl: ticketForm.photoEvidenceUrl}
                  : {}),
              });
              setEditingTicket(null);
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Status</label>
                <select value={ticketForm.status} onChange={(e) => setTicketForm({...ticketForm, status: e.target.value as ServiceTicketStatus})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(SERVICE_STATUS_META).map(([k, v]) => (
                    <option key={k} value={k}>{v.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Labor Charge (NPR)</label>
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={ticketForm.laborCharge}
                  onChange={(e) => setTicketForm({...ticketForm, laborCharge: e.target.value})}
                  placeholder="e.g. 500"
                  className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Distributor</label>
                <input value={ticketForm.distributorName} onChange={(e) => setTicketForm({...ticketForm, distributorName: e.target.value})} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Replacement Tag</label>
                <input value={ticketForm.replacementTag} onChange={(e) => setTicketForm({...ticketForm, replacementTag: e.target.value})} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Fault Description</label>
              <textarea rows={2} value={ticketForm.faultDescription} onChange={(e) => setTicketForm({...ticketForm, faultDescription: e.target.value})} className="w-full p-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>

            {/* Spare Parts Deduction */}
            <div className="pt-3 border-t border-line space-y-2.5">
              <p className="text-xs font-semibold text-ink">Spare Parts Used (Deducts Live Stock)</p>
              {editingTicket.partsUsed && editingTicket.partsUsed.length > 0 && (
                <ul className="divide-y divide-line border border-line rounded-lg text-xs">
                  {editingTicket.partsUsed.map((p, idx) => (
                    <li key={`${p.assetId}-${idx}`} className="px-3 py-1.5 flex items-center justify-between">
                      <span className="text-ink">{p.assetTag} · {p.name}</span>
                      <span className="font-mono font-semibold text-ink-muted">×{p.qty}</span>
                    </li>
                  ))}
                </ul>
              )}
              <div className="flex flex-wrap items-end gap-2">
                <div className="flex-1 min-w-[180px]">
                  <label className="block text-[11px] text-ink-subtle mb-1">Spare Part / Consumable</label>
                  <select value={partPickId} onChange={(e) => setPartPickId(e.target.value)} className="w-full min-h-[38px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg">
                    {assets.filter((a) => a.quantity > 0).map((a) => (
                      <option key={a.id} value={a.id}>{a.assetTag} — {a.name} ({a.quantity} left)</option>
                    ))}
                  </select>
                </div>
                <div className="w-16">
                  <label className="block text-[11px] text-ink-subtle mb-1">Qty</label>
                  <input type="number" min={1} value={partPickQty} onChange={(e) => setPartPickQty(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[38px] px-2 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
                </div>
                <button
                  type="button"
                  disabled={busyId === 'part' || !partPickId}
                  onClick={async () => {
                    const partAsset = assets.find((a) => a.id === partPickId);
                    if (!partAsset) return;
                    setBusyId('part');
                    try {
                      await onDeductTicketPart(editingTicket, partAsset, partPickQty);
                      setEditingTicket({
                        ...editingTicket,
                        partsUsed: [
                          ...(editingTicket.partsUsed || []),
                          {assetId: partAsset.id, assetTag: partAsset.assetTag, name: partAsset.name, qty: partPickQty},
                        ],
                      });
                      setPartPickQty(1);
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="min-h-[38px] px-3 text-xs font-semibold bg-ink text-white rounded-lg hover:bg-ink/90 disabled:opacity-45"
                >
                  {busyId === 'part' ? 'Deducting…' : 'Deduct Part'}
                </button>
              </div>
            </div>

            {/* Standby Loaner During Repair (#12) */}
            {onAssignTicketLoaner && (
              <div className="pt-3 border-t border-line space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs font-semibold text-ink">Customer Standby Loaner Unit</p>
                  {editingTicket.loanerAssetTag && (
                    <span className={`font-mono text-[11px] font-semibold ${editingTicket.loanerReturned ? 'text-nominal' : 'text-caution'}`}>
                      {editingTicket.loanerAssetTag} · {editingTicket.loanerReturned ? 'Returned' : 'Out on Loan'}
                    </span>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={editingTicket.loanerAssetId || ''}
                    onChange={async (e) => {
                      const val = e.target.value;
                      const picked = assets.find((a) => a.id === val) || null;
                      await onAssignTicketLoaner(editingTicket.id, picked, false);
                      setEditingTicket({
                        ...editingTicket,
                        loanerAssetId: picked?.id,
                        loanerAssetTag: picked?.assetTag,
                        loanerReturned: false,
                      });
                    }}
                    className="flex-1 min-w-[180px] min-h-[38px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg"
                  >
                    <option value="">No standby loaner assigned</option>
                    {assets
                      .filter((a) => a.isSerialized && (a.status === 'available' || a.id === editingTicket.loanerAssetId))
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.assetTag} — {a.name}
                        </option>
                      ))}
                  </select>
                  {editingTicket.loanerAssetId && (
                    <button
                      type="button"
                      onClick={async () => {
                        const nextRet = !editingTicket.loanerReturned;
                        const loanerObj = assets.find((a) => a.id === editingTicket.loanerAssetId) || null;
                        await onAssignTicketLoaner(editingTicket.id, loanerObj, nextRet);
                        setEditingTicket({...editingTicket, loanerReturned: nextRet});
                      }}
                      className={`min-h-[38px] px-3 text-xs font-semibold rounded-lg border ${
                        editingTicket.loanerReturned
                          ? 'bg-surface border-line text-ink-muted'
                          : 'bg-nominal/10 border-nominal/40 text-nominal'
                      }`}
                    >
                      {editingTicket.loanerReturned ? 'Mark Out Again' : 'Mark Loaner Returned'}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Photo Evidence */}
            <div className="pt-3 border-t border-line space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-ink">Condition Photo Evidence</label>
                <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle cursor-pointer">
                  <Camera className="w-3.5 h-3.5" />
                  {ticketForm.photoEvidenceUrl ? 'Replace Photo' : 'Attach Photo'}
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      if (!file) return;
                      const dataUrl = await compressPhotoEvidence(file);
                      setTicketForm((prev) => ({...prev, photoEvidenceUrl: dataUrl}));
                    }}
                  />
                </label>
              </div>
              {ticketForm.photoEvidenceUrl && (
                <img src={ticketForm.photoEvidenceUrl} alt="Condition evidence" className="w-40 h-28 object-cover rounded-lg border border-line" />
              )}
            </div>

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setEditingTicket(null)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg">Save Ticket</button>
            </div>
          </form>
        </ModalShell>
      )}

      {/* QUOTE / PO MODAL (ADMIN) */}
      {showOrderModal && isAdmin && (
        <ModalShell
          title={orderType === 'po' ? 'Create Supplier Purchase Order' : 'Create Sales Quotation / Proforma'}
          subtitle="VAT-ready document convertible directly into stock movement"
          onClose={() => setShowOrderModal(false)}
          wide
        >
          <form onSubmit={(e) => void handleSaveOrder(e)} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">
                  {orderType === 'po' ? 'Supplier / Vendor *' : 'Customer / Office *'}
                </label>
                <input required value={orderParty} onChange={(e) => setOrderParty(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Contact Phone</label>
                <input value={orderPhone} onChange={(e) => setOrderPhone(e.target.value)} className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Currency</label>
                <select value={orderCurrency} onChange={(e) => setOrderCurrency(e.target.value as CurrencyCode)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  <option value="NPR">NPR</option>
                  <option value="USD">USD</option>
                  <option value="INR">INR</option>
                  <option value="EUR">EUR</option>
                  <option value="GBP">GBP</option>
                  <option value="SGD">SGD</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Auto-Fill Price Tier</label>
                <select value={orderPriceTier} onChange={(e) => setOrderPriceTier(e.target.value as typeof orderPriceTier)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  <option value="retail">Retail MRP</option>
                  <option value="dealer">Dealer / Wholesale</option>
                  <option value="corporate">Corporate Bulk</option>
                  <option value="cost">Landed Cost</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs text-ink">
                <input type="checkbox" checked={orderVatEnabled} onChange={(e) => setOrderVatEnabled(e.target.checked)} className="w-4 h-4 accent-accent rounded" />
                Apply 13% VAT calculation
              </label>
              <div className="flex items-center gap-2 ml-auto">
                <span className="text-xs text-ink-muted">Payment</span>
                <select value={orderPaymentMethod} onChange={(e) => setOrderPaymentMethod(e.target.value as PaymentMethod)} className="min-h-[34px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(PAYMENT_METHOD_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>

            {orderType === 'po' && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-surface-subtle border border-line">
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted mb-1">Freight / Customs Total</label>
                  <input type="number" min={0} step="0.01" value={orderFreightCost} onChange={(e) => setOrderFreightCost(e.target.value)} placeholder="Auto-allocated" className="w-full min-h-[36px] px-2.5 text-xs font-mono bg-surface border border-line rounded-md" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted mb-1">LC / Customs Doc Ref</label>
                  <input value={orderCustomsRef} onChange={(e) => setOrderCustomsRef(e.target.value)} placeholder="e.g. LC-2081-442" className="w-full min-h-[36px] px-2.5 text-xs font-mono bg-surface border border-line rounded-md" />
                </div>
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted mb-1">Import Batch Group</label>
                  <input value={orderBatchGroup} onChange={(e) => setOrderBatchGroup(e.target.value)} placeholder="e.g. SHP-2026-04" className="w-full min-h-[36px] px-2.5 text-xs font-mono bg-surface border border-line rounded-md" />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-end gap-2 pt-2 border-t border-line">
              <div className="flex-1 min-w-[200px]">
                <label className="block text-xs font-medium text-ink-muted mb-1">Line Item</label>
                <select value={orderPickAssetId} onChange={(e) => setOrderPickAssetId(e.target.value)} className="w-full min-h-[40px] px-3 text-xs bg-surface-subtle border border-line rounded-lg">
                  {assets.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.assetTag} — {a.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="w-20">
                <label className="block text-xs font-medium text-ink-muted mb-1">Qty</label>
                <input type="number" min={1} value={orderPickQty} onChange={(e) => setOrderPickQty(Math.max(1, Number(e.target.value) || 1))} className="w-full min-h-[40px] px-2.5 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div className="w-28">
                <label className="block text-xs font-medium text-ink-muted mb-1">Rate (auto)</label>
                <input type="number" min={0} step="0.01" value={orderPickRate} onChange={(e) => setOrderPickRate(e.target.value)} placeholder={String(resolveTierRate(orderPickAssetId, orderPriceTier) || 0)} className="w-full min-h-[40px] px-2.5 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <button type="button" onClick={handleAddOrderItem} className="min-h-[40px] px-4 text-xs font-semibold bg-ink text-white rounded-lg hover:bg-ink/90">
                Add
              </button>
            </div>

            {orderItems.length > 0 && (
              <div className="border border-line rounded-lg overflow-hidden text-xs">
                <ul className="divide-y divide-line">
                  {orderItems.map((i, idx) => (
                    <li key={`${i.assetId}-${idx}`} className="px-3 py-2 flex items-center justify-between gap-2">
                      <span className="truncate font-medium text-ink">{i.assetTag} · {i.name}</span>
                      <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
                        <span>{i.qty} × {formatCurrency(i.unitRate, orderCurrency)}</span>
                        <button type="button" onClick={() => setOrderItems((prev) => prev.filter((_, k) => k !== idx))} className="text-ink-subtle hover:text-alert">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="px-3 py-2 bg-surface-subtle border-t border-line flex items-center justify-between font-mono font-semibold text-ink tabular-nums">
                  <span>Total {orderVatEnabled ? '(incl. 13% VAT)' : '(No VAT)'}</span>
                  <span>
                    {formatCurrency(
                      orderItems.reduce((s, x) => s + x.qty * x.unitRate, 0) * (orderVatEnabled ? 1.13 : 1),
                      orderCurrency
                    )}
                  </span>
                </div>
              </div>
            )}

            <input value={orderNotes} onChange={(e) => setOrderNotes(e.target.value)} placeholder="Delivery terms / payment reference (optional)" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setShowOrderModal(false)} className="min-h-[40px] px-4 text-sm border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busyId === 'order' || orderItems.length === 0} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg disabled:opacity-45">
                Save {orderType === 'po' ? 'PO' : 'Quotation'}
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
};
