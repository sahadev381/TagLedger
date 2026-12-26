import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {
  CheckCircle2,
  Database,
  Download,
  MapPin,
  Pencil,
  Plus,
  Search,
  Shield,
  Trash2,
  Users,
  XCircle,
} from 'lucide-react';
import {formatDualDate} from '../lib/bsDate';
import {
  downloadCsv,
  formatCurrency,
  formatTimestamp,
  getBatteryAgeLabel,
  getDueState,
  getWarrantyState,
  isLowStock,
  normalizeLocationCode,
} from '../lib/format';
import {
  ActorInfo,
  AdjustmentRequestRecord,
  AssetCategory,
  AssetFinancialRecord,
  AssetRecord,
  AuditSessionRecord,
  BandwidthCostRecord,
  BOOTSTRAPPED_ADMIN_EMAIL,
  CashbookEntryRecord,
  CATEGORY_LABELS,
  ChangeDiffRecord,
  CommercialOrderRecord,
  CreditLedgerEntryRecord,
  FiscalSnapshotRecord,
  LOCATION_TYPE_LABELS,
  LocationRecord,
  LocationThresholdRecord,
  LocationType,
  MovementRecord,
  PettyCashRecord,
  ROLE_PRESET_LABELS,
  RolePreset,
  ServiceTicketRecord,
  StaffAttendanceRecord,
  SubscriptionRecord,
  TaxEntityRecord,
  TechSettlementRecord,
  ToastMessage,
  UserProfile,
  UserRole,
} from '../types';
import {EnterpriseAdminPanel} from './EnterpriseAdminPanel';
import {FinanceGovPanel} from './FinanceGovPanel';
import {EmptyState, ModalShell} from './UI';

type AdminTab = 'overview' | 'approvals' | 'locations' | 'roles' | 'enterprise' | 'governance';

interface AdminPortalViewProps {
  assets: AssetRecord[];
  financials: Map<string, AssetFinancialRecord>;
  locations: LocationRecord[];
  requests: AdjustmentRequestRecord[];
  auditSessions: AuditSessionRecord[];
  quotes: CommercialOrderRecord[];
  cashbookEntries?: CashbookEntryRecord[];
  techSettlements?: TechSettlementRecord[];
  locationThresholds?: LocationThresholdRecord[];
  users: UserProfile[];
  currentUserUid: string;
  isSeeded: boolean;
  onSeedSampleData: () => Promise<void>;
  onReviewRequest: (
    req: AdjustmentRequestRecord,
    decision: 'approved' | 'rejected',
    note: string
  ) => Promise<void>;
  onCreateLocation: (input: {
    name: string;
    code: string;
    type: LocationType;
    address: string;
    lat?: number;
    lng?: number;
    minStockDefault?: number;
  }) => Promise<void>;
  onUpdateLocation: (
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
  ) => Promise<void>;
  onDeleteLocation: (id: string) => Promise<void>;
  onUpdateUserRole: (user: UserProfile, nextRole: UserRole, nextPreset?: RolePreset) => Promise<void>;
  onUpsertThreshold?: (input: {
    assetId: string;
    assetTag: string;
    locationId: string;
    locationName: string;
    minQty: number;
    maxQty: number;
  }) => Promise<void>;
  movements?: MovementRecord[];
  serviceTickets?: ServiceTicketRecord[];
  creditEntries?: CreditLedgerEntryRecord[];
  subscriptions?: SubscriptionRecord[];
  taxEntities?: TaxEntityRecord[];
  changeDiffs?: ChangeDiffRecord[];
  pettyCash?: PettyCashRecord[];
  bandwidthCosts?: BandwidthCostRecord[];
  staffAttendance?: StaffAttendanceRecord[];
  fiscalSnapshots?: FiscalSnapshotRecord[];
  actor?: ActorInfo;
  onToast?: (t: Omit<ToastMessage, 'id'>) => void;
}

export const AdminPortalView: React.FC<AdminPortalViewProps> = ({
  assets,
  financials,
  locations,
  requests,
  auditSessions,
  quotes,
  cashbookEntries = [],
  techSettlements = [],
  locationThresholds = [],
  users,
  currentUserUid,
  isSeeded,
  onSeedSampleData,
  onReviewRequest,
  onCreateLocation,
  onUpdateLocation,
  onDeleteLocation,
  onUpdateUserRole,
  onUpsertThreshold,
  movements = [],
  serviceTickets = [],
  creditEntries = [],
  subscriptions = [],
  taxEntities = [],
  changeDiffs = [],
  pettyCash = [],
  bandwidthCosts = [],
  staffAttendance = [],
  fiscalSnapshots = [],
  actor,
  onToast,
}) => {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [seeding, setSeeding] = useState(false);
  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [approvalFilter, setApprovalFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [approvalSearch, setApprovalSearch] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);

  // Location modal
  const [locModalOpen, setLocModalOpen] = useState(false);
  const [editingLoc, setEditingLoc] = useState<LocationRecord | null>(null);
  const [locName, setLocName] = useState('');
  const [locCode, setLocCode] = useState('');
  const [locType, setLocType] = useState<LocationType>('warehouse');
  const [locAddress, setLocAddress] = useState('');
  const [locLat, setLocLat] = useState('');
  const [locLng, setLocLng] = useState('');
  const [locMinDefault, setLocMinDefault] = useState('');

  // Per-location min/max threshold quick form
  const [thrLocId, setThrLocId] = useState('');
  const [thrAssetId, setThrAssetId] = useState('');
  const [thrMin, setThrMin] = useState('2');
  const [thrMax, setThrMax] = useState('20');

  const pendingRequests = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = approvalSearch.trim().toLowerCase();
    return requests.filter((r) => {
      if (approvalFilter !== 'all' && r.status !== approvalFilter) return false;
      if (!q) return true;
      return (
        r.assetTag.toLowerCase().includes(q) ||
        r.reason.toLowerCase().includes(q) ||
        r.requestedByName.toLowerCase().includes(q)
      );
    });
  }, [requests, approvalFilter, approvalSearch]);

  const lowStockItems = useMemo(() => assets.filter((a) => isLowStock(a)), [assets]);
  const warrantyAlertCount = useMemo(
    () =>
      assets.filter((a) => {
        if (a.status === 'retired') return false;
        const tone = getWarrantyState(a.warrantyEnd).tone;
        return tone === 'alert' || tone === 'caution';
      }).length,
    [assets]
  );

  const agingBatteries = useMemo(
    () =>
      assets.filter(
        (a) =>
          a.status !== 'retired' &&
          a.manufactureDate &&
          getBatteryAgeLabel(a.manufactureDate).tone === 'alert'
      ),
    [assets]
  );

  const valuationSummary = useMemo(() => {
    let total = 0;
    const byCategory = new Map<AssetCategory, {count: number; value: number}>();
    const byLocation = new Map<string, {name: string; code: string; skus: number; value: number; alerts: number}>();
    for (const loc of locations) {
      byLocation.set(loc.id, {name: loc.name, code: loc.code, skus: 0, value: 0, alerts: 0});
    }
    for (const a of assets) {
      if (a.status === 'retired') continue;
      const fin = financials.get(a.id);
      const landedUnit = fin ? fin.unitCost + (fin.landedCostExtra || 0) : 0;
      const val = landedUnit * (a.isSerialized ? 1 : a.quantity);
      total += val;
      const prev = byCategory.get(a.category) || {count: 0, value: 0};
      byCategory.set(a.category, {count: prev.count + (a.isSerialized ? 1 : a.quantity), value: prev.value + val});

      const locEntry = byLocation.get(a.locationId) || {
        name: a.locationName,
        code: '—',
        skus: 0,
        value: 0,
        alerts: 0,
      };
      locEntry.skus += 1;
      locEntry.value += val;
      if (
        a.status === 'missing' ||
        a.status === 'maintenance' ||
        isLowStock(a) ||
        getDueState(a.expectedReturnDate, a.status).isOverdue
      ) {
        locEntry.alerts += 1;
      }
      byLocation.set(a.locationId, locEntry);
    }
    return {
      total,
      byCategory: Array.from(byCategory.entries()).sort((x, y) => y[1].value - x[1].value),
      byLocation: Array.from(byLocation.values()).sort((x, y) => y.value - x.value || y.skus - x.skus),
    };
  }, [assets, financials, locations]);

  // Executive Profit, Dead-Stock (90+ days), and Shrinkage Analytics
  const executiveAnalytics = useMemo(() => {
    let estRetailValue = 0;
    let estCostBasis = 0;
    let shrinkageValue = 0;
    let shrinkageCount = 0;
    let ispDeployedCount = 0;
    let shopStockCount = 0;
    const nowSec = Math.floor(Date.now() / 1000);
    const ninetyDaysSec = 90 * 86400;
    const deadStock: AssetRecord[] = [];

    for (const a of assets) {
      const fin = financials.get(a.id);
      const landed = fin ? fin.unitCost + (fin.landedCostExtra || 0) : 0;
      const qty = a.isSerialized ? 1 : a.quantity;

      if (a.status === 'missing' || a.status === 'retired' || a.cpeStage === 'scrap') {
        shrinkageValue += landed * qty;
        shrinkageCount += 1;
        continue;
      }

      if (a.subscriberId || a.cpeStage === 'deployed') ispDeployedCount += 1;
      else shopStockCount += 1;

      if (fin && typeof fin.retailPrice === 'number' && fin.retailPrice > 0) {
        estRetailValue += fin.retailPrice * qty;
        estCostBasis += landed * qty;
      }

      const lastSec = a.lastMovementAt?.seconds ?? a.createdAt?.seconds ?? 0;
      if (a.status === 'available' && lastSec > 0 && nowSec - lastSec > ninetyDaysSec) {
        deadStock.push(a);
      }
    }

    const estGrossProfit = estRetailValue - estCostBasis;
    const grossMarginPct = estRetailValue > 0 ? (estGrossProfit / estRetailValue) * 100 : 0;
    const cashInflow = cashbookEntries.filter((c) => c.direction === 'in').reduce((s, c) => s + c.amount, 0);
    const cashOutflow = cashbookEntries.filter((c) => c.direction === 'out').reduce((s, c) => s + c.amount, 0);
    const techCollected = techSettlements.reduce((s, t) => s + t.cashCollected, 0);
    const dispatchedSales = quotes
      .filter((q) => q.docType === 'quote' && q.status === 'dispatched')
      .reduce((s, q) => s + q.totalAmount, 0);

    return {
      estGrossProfit,
      grossMarginPct,
      shrinkageValue,
      shrinkageCount,
      deadStock,
      ispDeployedCount,
      shopStockCount,
      cashInflow,
      cashOutflow,
      techCollected,
      dispatchedSales,
    };
  }, [assets, financials, cashbookEntries, techSettlements, quotes]);

  const handleExportRestockCsv = () => {
    downloadCsv(
      `tagledger-restock-list-${localDateIso()}.csv`,
      ['Asset Tag', 'Item', 'Location', 'On Hand', 'Min Stock', 'Suggested Reorder Qty', 'Vendor', 'Landed Unit Cost', 'Est. Restock Cost'],
      lowStockItems.map((a) => {
        const fin = financials.get(a.id);
        const min = a.minStock || 0;
        const reorderQty = Math.max(min, min * 2 - a.quantity);
        const unitCost = (fin?.unitCost ?? 0) + (fin?.landedCostExtra ?? 0);
        return [
          a.assetTag,
          a.name,
          a.locationName,
          a.quantity,
          min,
          reorderQty,
          fin?.vendor || '',
          unitCost || '',
          unitCost ? (unitCost * reorderQty).toFixed(2) : '',
        ];
      })
    );
  };

  const handleExportVatTaxCsv = () => {
    const todayIso = localDateIso();
    const month = todayIso.slice(0, 7);
    const dualToday = formatDualDate(todayIso);
    downloadCsv(
      `tagledger-vat-report-${month}.csv`,
      [
        'Report Date (AD / BS)',
        'Asset Tag',
        'Name',
        'Category',
        'Qty',
        'Currency',
        'Base Cost',
        'Customs/Shipping',
        'Landed Unit Cost',
        'Line Valuation',
        'Retail MRP',
        'Dealer Rate',
        'Corporate Rate',
        'Vendor',
        'PO #',
      ],
      assets
        .filter((a) => a.status !== 'retired')
        .map((a) => {
          const fin = financials.get(a.id);
          const qty = a.isSerialized ? 1 : a.quantity;
          const base = fin?.unitCost ?? 0;
          const extra = fin?.landedCostExtra ?? 0;
          const landed = base + extra;
          return [
            dualToday,
            a.assetTag,
            a.name,
            CATEGORY_LABELS[a.category],
            qty,
            fin?.currency || 'NPR',
            base || '',
            extra || '',
            landed || '',
            landed ? (landed * qty).toFixed(2) : '',
            fin?.retailPrice ?? '',
            fin?.dealerPrice ?? '',
            fin?.corporatePrice ?? '',
            fin?.vendor || '',
            fin?.poNumber || '',
          ];
        })
    );
    if (quotes.length > 0) {
      downloadCsv(
        `tagledger-vat-orders-${month}.csv`,
        ['Export Date (AD / BS)', 'Doc No', 'Type', 'Party', 'Status', 'Currency', 'Subtotal', 'VAT %', 'VAT Amount', 'Grand Total'],
        quotes.map((o) => [
          dualToday,
          o.docNo,
          o.docType.toUpperCase(),
          o.partyName,
          o.status,
          o.currency,
          o.subtotal.toFixed(2),
          o.vatRate,
          (o.totalAmount - o.subtotal).toFixed(2),
          o.totalAmount.toFixed(2),
        ])
      );
    }
  };

  const openNewLocation = () => {
    setEditingLoc(null);
    setLocName('');
    setLocCode('');
    setLocType('warehouse');
    setLocAddress('');
    setLocLat('');
    setLocLng('');
    setLocMinDefault('');
    setLocModalOpen(true);
  };

  const openEditLocation = (loc: LocationRecord) => {
    setEditingLoc(loc);
    setLocName(loc.name);
    setLocCode(loc.code);
    setLocType(loc.type);
    setLocAddress(loc.address);
    setLocLat(typeof loc.lat === 'number' ? String(loc.lat) : '');
    setLocLng(typeof loc.lng === 'number' ? String(loc.lng) : '');
    setLocMinDefault(typeof loc.minStockDefault === 'number' ? String(loc.minStockDefault) : '');
    setLocModalOpen(true);
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locName.trim() || !locCode.trim()) return;
    setBusyId('loc');
    try {
      const payload = {
        name: locName.trim(),
        code: normalizeLocationCode(locCode),
        type: locType,
        address: locAddress.trim(),
        ...(locLat !== '' && locLng !== ''
          ? {lat: Number(locLat), lng: Number(locLng)}
          : {}),
        ...(locMinDefault !== ''
          ? {minStockDefault: Math.max(0, Math.round(Number(locMinDefault) || 0))}
          : {}),
      };
      if (editingLoc) {
        await onUpdateLocation(editingLoc.id, payload);
      } else {
        await onCreateLocation(payload);
      }
      setLocModalOpen(false);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">Admin Portal</h1>
          <p className="text-xs text-ink-muted mt-0.5">
            Isolated fleet valuation, approval queue, locations, and role access
          </p>
        </div>

        <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg overflow-x-auto self-start sm:self-auto">
          {[
            {id: 'overview' as AdminTab, label: 'Overview'},
            {
              id: 'approvals' as AdminTab,
              label: pendingRequests.length > 0 ? `Approvals (${pendingRequests.length})` : 'Approvals',
            },
            {id: 'locations' as AdminTab, label: 'Locations'},
            {id: 'roles' as AdminTab, label: 'Roles'},
            {id: 'enterprise' as AdminTab, label: 'Enterprise'},
            {id: 'governance' as AdminTab, label: 'Finance & Gov'},
          ].map((t) => (
            <button
              key={t.id}
              onClick={() => setTab(t.id)}
              className={`px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                tab === t.id
                  ? 'bg-surface text-ink border border-line shadow-xs'
                  : 'text-ink-muted hover:text-ink'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* OVERVIEW TAB */}
      {tab === 'overview' && (
        <div className="space-y-5">
          {!isSeeded && assets.length === 0 && (
            <div className="bg-surface border border-line rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <Database className="w-5 h-5 text-accent mt-0.5 shrink-0" />
                <div>
                  <h2 className="text-sm font-semibold text-ink">Initialize with sample IT inventory</h2>
                  <p className="text-xs text-ink-muted mt-0.5 max-w-xl">
                    Load 4 depot locations, 10 QR-tagged hardware assets (laptops, monitors, switches, tools, consumables), purchase costs, and starter movements in one atomic batch.
                  </p>
                </div>
              </div>
              <button
                disabled={seeding}
                onClick={async () => {
                  setSeeding(true);
                  try {
                    await onSeedSampleData();
                  } finally {
                    setSeeding(false);
                  }
                }}
                className="px-4 py-2.5 min-h-[42px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50 whitespace-nowrap shrink-0"
              >
                {seeding ? 'Loading Sample Data…' : 'Load Sample Inventory'}
              </button>
            </div>
          )}

          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-surface border border-line rounded-xl p-4">
              <p className="text-xs text-ink-subtle">Active Landed Value</p>
              <p className="font-mono text-2xl font-bold text-ink mt-1 tabular-nums">
                {formatCurrency(valuationSummary.total, 'NPR')}
              </p>
              <p className="text-[11px] text-ink-muted mt-1">Includes shipping &amp; customs</p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-4">
              <p className="text-xs text-ink-subtle">Tracked SKUs</p>
              <p className="font-mono text-2xl font-bold text-ink mt-1 tabular-nums">{assets.length}</p>
              <p className="text-[11px] text-ink-muted mt-1 tabular-nums">
                {locations.length} active {locations.length === 1 ? 'location' : 'locations'}
              </p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-4">
              <p className="text-xs text-ink-subtle">Pending Approvals</p>
              <p
                className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                  pendingRequests.length > 0 ? 'text-caution' : 'text-ink'
                }`}
              >
                {pendingRequests.length}
              </p>
              <p className="text-[11px] text-ink-muted mt-1">Discrepancies & adjustments</p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-4">
              <p className="text-xs text-ink-subtle">Attention Needed</p>
              <p
                className={`font-mono text-2xl font-bold mt-1 tabular-nums ${
                  assets.some(
                    (a) =>
                      a.status === 'missing' ||
                      a.status === 'maintenance' ||
                      isLowStock(a) ||
                      getDueState(a.expectedReturnDate, a.status).isOverdue
                  )
                    ? 'text-alert'
                    : 'text-nominal'
                }`}
              >
                {assets.filter(
                  (a) =>
                    a.status === 'missing' ||
                    a.status === 'maintenance' ||
                    isLowStock(a) ||
                    getDueState(a.expectedReturnDate, a.status).isOverdue
                ).length}
              </p>
              <p className="text-[11px] text-ink-muted mt-1 tabular-nums">
                {lowStockItems.length} low stock ·{' '}
                {assets.filter((a) => getDueState(a.expectedReturnDate, a.status).isOverdue).length} overdue ·{' '}
                {assets.filter((a) => a.status === 'missing').length} missing ·{' '}
                {warrantyAlertCount} warranty
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 bg-surface border border-line rounded-xl px-4 py-3">
            <div className="text-xs">
              <p className="font-semibold text-ink">VAT / Tax-Ready Accounting Reports</p>
              <p className="text-ink-muted mt-0.5">
                Export monthly valuation, landed costs, tiered rates{quotes.length > 0 ? `, and ${quotes.length} quote/PO VAT ledgers` : ''} as CSV.
                {agingBatteries.length > 0 && (
                  <span className="text-alert font-semibold ml-1">
                    · {agingBatteries.length} UPS/battery pack{agingBatteries.length === 1 ? '' : 's'} ≥36 mo old
                  </span>
                )}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {lowStockItems.length > 0 && (
                <button
                  onClick={handleExportRestockCsv}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold bg-caution text-white rounded-lg hover:bg-caution/90 whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5" />
                  Restock CSV ({lowStockItems.length})
                </button>
              )}
              <button
                onClick={handleExportVatTaxCsv}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[38px] text-xs font-semibold bg-ink text-white rounded-lg hover:bg-ink/90 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export VAT Report
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 bg-surface border border-line rounded-xl p-5">
              <h2 className="text-sm font-semibold text-ink mb-4">Valuation by Category</h2>
              {valuationSummary.byCategory.length === 0 ? (
                <p className="text-xs text-ink-muted">No asset financials recorded yet.</p>
              ) : (
                <div className="space-y-3.5">
                  {valuationSummary.byCategory.map(([cat, stats]) => {
                    const pct = valuationSummary.total > 0 ? (stats.value / valuationSummary.total) * 100 : 0;
                    return (
                      <div key={cat}>
                        <div className="flex items-center justify-between text-xs mb-1">
                          <span className="font-medium text-ink">
                            {CATEGORY_LABELS[cat]}{' '}
                            <span className="text-ink-subtle font-normal tabular-nums">({stats.count})</span>
                          </span>
                          <span className="font-mono font-medium text-ink tabular-nums">
                            {formatCurrency(stats.value, 'NPR')}
                          </span>
                        </div>
                        <div className="h-2 bg-surface-subtle rounded-full overflow-hidden">
                          <div
                            className="h-full bg-accent rounded-full transition-all duration-300"
                            style={{width: `${Math.max(stats.value > 0 ? 3 : 0, pct)}%`}}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="lg:col-span-5 bg-surface border border-line rounded-xl p-5">
              <h2 className="text-sm font-semibold text-ink mb-4">Recent Audit Sweeps</h2>
              {auditSessions.length === 0 ? (
                <p className="text-xs text-ink-muted">
                  Run a Batch Audit in the Scanner tab to record cycle counts here.
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {auditSessions.slice(0, 6).map((s) => (
                    <li key={s.id} className="py-2.5 text-xs flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-ink truncate">{s.name}</p>
                        <p className="text-ink-subtle tabular-nums">
                          {s.scannedCount} scanned · {s.discrepancyCount} mismatch
                        </p>
                      </div>
                      <span className="font-mono text-ink-subtle shrink-0">
                        {formatTimestamp(s.startedAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Executive Profit & Margin + Shrinkage Analytics */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="bg-surface border border-line rounded-xl p-4 space-y-1">
              <p className="text-xs text-ink-subtle">Est. Gross Profit (MRP − Landed)</p>
              <p className="font-mono text-xl font-bold text-nominal tabular-nums">
                {formatCurrency(executiveAnalytics.estGrossProfit, 'NPR')}
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums">
                {executiveAnalytics.grossMarginPct.toFixed(1)}% avg margin · {executiveAnalytics.dispatchedSales > 0 ? `Dispatched ${formatCurrency(executiveAnalytics.dispatchedSales, 'NPR')}` : `${executiveAnalytics.ispDeployedCount} ISP vs ${executiveAnalytics.shopStockCount} shop`}
              </p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-4 space-y-1">
              <p className="text-xs text-ink-subtle">Cashbook &amp; Tech Collections</p>
              <p className="font-mono text-xl font-bold text-ink tabular-nums">
                {formatCurrency(executiveAnalytics.cashInflow - executiveAnalytics.cashOutflow, 'NPR')}
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums">
                In {formatCurrency(executiveAnalytics.cashInflow, 'NPR')} · Tech settled {formatCurrency(executiveAnalytics.techCollected, 'NPR')}
              </p>
            </div>
            <div className="bg-surface border border-line rounded-xl p-4 space-y-1">
              <p className="text-xs text-ink-subtle">Shrinkage &amp; Scrap Loss</p>
              <p className={`font-mono text-xl font-bold tabular-nums ${executiveAnalytics.shrinkageValue > 0 ? 'text-alert' : 'text-ink'}`}>
                {formatCurrency(executiveAnalytics.shrinkageValue, 'NPR')}
              </p>
              <p className="text-[11px] text-ink-muted tabular-nums">
                {executiveAnalytics.shrinkageCount} missing / retired / scrap item{executiveAnalytics.shrinkageCount === 1 ? '' : 's'}
              </p>
            </div>
          </div>

          {/* Dead-Stock 90+ Days Report & Per-Location Min/Max Thresholds */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-6 bg-surface border border-line rounded-xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-ink">Dead-Stock (90+ Days Untouched)</h2>
                  <p className="text-xs text-ink-muted">Discount, bundle, or halt reordering slow SKUs</p>
                </div>
                <span className="font-mono text-xs text-ink-subtle tabular-nums">{executiveAnalytics.deadStock.length} items</span>
              </div>
              {executiveAnalytics.deadStock.length === 0 ? (
                <p className="text-xs text-ink-muted py-3">All available stock has moved within the last 90 days.</p>
              ) : (
                <ul className="divide-y divide-line border border-line rounded-lg text-xs max-h-56 overflow-y-auto">
                  {executiveAnalytics.deadStock.slice(0, 20).map((a) => (
                    <li key={a.id} className="px-3 py-2 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-ink truncate">{a.assetTag} · {a.name}</p>
                        <p className="text-ink-subtle">{a.locationName} · Qty {a.quantity}</p>
                      </div>
                      <span className="font-mono text-caution whitespace-nowrap shrink-0">
                        {formatTimestamp(a.lastMovementAt || a.createdAt)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="lg:col-span-6 bg-surface border border-line rounded-xl p-5 space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-ink">Per-Location Min/Max Thresholds</h2>
                <p className="text-xs text-ink-muted">Prevent technician van kits and branch counters from running dry</p>
              </div>
              {onUpsertThreshold && locations.length > 0 && assets.length > 0 && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const loc = locations.find((l) => l.id === (thrLocId || locations[0].id));
                    const asset = assets.find((a) => a.id === (thrAssetId || assets[0].id));
                    if (!loc || !asset) return;
                    setBusyId('thr');
                    try {
                      await onUpsertThreshold({
                        assetId: asset.id,
                        assetTag: asset.assetTag,
                        locationId: loc.id,
                        locationName: loc.name,
                        minQty: Math.max(0, Number(thrMin) || 0),
                        maxQty: Math.max(0, Number(thrMax) || 0),
                      });
                    } finally {
                      setBusyId(null);
                    }
                  }}
                  className="grid grid-cols-2 sm:grid-cols-12 gap-2"
                >
                  <select value={thrLocId || locations[0]?.id || ''} onChange={(e) => setThrLocId(e.target.value)} className="sm:col-span-4 min-h-[34px] px-2 text-xs bg-surface-subtle border border-line rounded-md">
                    {locations.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
                  </select>
                  <select value={thrAssetId || assets[0]?.id || ''} onChange={(e) => setThrAssetId(e.target.value)} className="sm:col-span-4 min-h-[34px] px-2 text-xs bg-surface-subtle border border-line rounded-md">
                    {assets.map((a) => <option key={a.id} value={a.id}>{a.assetTag}</option>)}
                  </select>
                  <input type="number" min={0} value={thrMin} onChange={(e) => setThrMin(e.target.value)} placeholder="Min" className="sm:col-span-1 min-h-[34px] px-2 text-xs font-mono bg-surface-subtle border border-line rounded-md" />
                  <input type="number" min={0} value={thrMax} onChange={(e) => setThrMax(e.target.value)} placeholder="Max" className="sm:col-span-1 min-h-[34px] px-2 text-xs font-mono bg-surface-subtle border border-line rounded-md" />
                  <button type="submit" disabled={busyId === 'thr'} className="col-span-2 sm:col-span-2 min-h-[34px] text-xs font-semibold bg-ink text-white rounded-md hover:bg-ink/90 disabled:opacity-45">
                    Save
                  </button>
                </form>
              )}
              {locationThresholds.length === 0 ? (
                <p className="text-xs text-ink-muted py-1">No custom per-location thresholds saved yet.</p>
              ) : (
                <ul className="divide-y divide-line border border-line rounded-lg text-xs max-h-40 overflow-y-auto">
                  {locationThresholds.map((t) => (
                    <li key={t.id} className="px-3 py-1.5 flex items-center justify-between gap-2">
                      <span className="truncate text-ink">{t.locationName} · <strong className="font-mono">{t.assetTag}</strong></span>
                      <span className="font-mono text-ink-muted shrink-0 tabular-nums">min {t.minQty} / max {t.maxQty}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          {/* Fleet Valuation & Health by Location */}
          <div className="bg-surface border border-line rounded-xl p-5">
            <h2 className="text-sm font-semibold text-ink mb-4">Fleet by Location</h2>
            {valuationSummary.byLocation.length === 0 ? (
              <p className="text-xs text-ink-muted">No locations configured yet.</p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3.5">
                {valuationSummary.byLocation.map((loc) => (
                  <div key={`${loc.code}-${loc.name}`} className="p-3.5 rounded-lg border border-line bg-surface-subtle/40 space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-semibold text-ink">{loc.code}</span>
                      <span className="text-ink-subtle tabular-nums">{loc.skus} SKUs</span>
                    </div>
                    <p className="text-xs font-semibold text-ink truncate">{loc.name}</p>
                    <div className="flex items-center justify-between pt-1 border-t border-line/70 text-[11px]">
                      <span className="font-mono font-medium text-ink tabular-nums">
                        {formatCurrency(loc.value, 'NPR')}
                      </span>
                      <span className={loc.alerts > 0 ? 'font-semibold text-caution tabular-nums' : 'text-nominal'}>
                        {loc.alerts > 0 ? `${loc.alerts} alert${loc.alerts === 1 ? '' : 's'}` : 'Clear'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* APPROVALS TAB */}
      {tab === 'approvals' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center gap-3 bg-surface border border-line rounded-xl p-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={approvalSearch}
                onChange={(e) => setApprovalSearch(e.target.value)}
                placeholder="Search by tag, requester, or reason…"
                className="w-full min-h-[38px] pl-9 pr-3 text-xs bg-surface-subtle border border-line rounded-lg text-ink"
              />
            </div>
            <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg overflow-x-auto">
              {(['pending', 'approved', 'rejected', 'all'] as const).map((status) => (
                <button
                  key={status}
                  onClick={() => setApprovalFilter(status)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md capitalize whitespace-nowrap transition-colors ${
                    approvalFilter === status
                      ? 'bg-surface text-ink border border-line shadow-xs'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  {status} ({status === 'all' ? requests.length : requests.filter((r) => r.status === status).length})
                </button>
              ))}
            </div>
          </div>

          {filteredRequests.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-5 h-5" />}
              title={requests.length === 0 ? 'No adjustment requests' : `No ${approvalFilter === 'all' ? 'matching' : approvalFilter} requests`}
              description="When staff report missing hardware, count overrides, or end-of-life disposals, tickets appear here for approval."
            />
          ) : (
            <div className="space-y-3">
              {filteredRequests.map((req) => (
                <div key={req.id} className="bg-surface border border-line rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2 text-xs">
                        <span className="font-mono font-semibold text-ink">{req.assetTag}</span>
                        <span className="text-ink-subtle">·</span>
                        <span className="font-medium text-ink capitalize">
                          {req.requestType.replace('_', ' ')}
                        </span>
                        <span className="text-ink-subtle">·</span>
                        <span
                          className={`font-semibold capitalize ${
                            req.status === 'pending'
                              ? 'text-caution'
                              : req.status === 'approved'
                              ? 'text-nominal'
                              : 'text-alert'
                          }`}
                        >
                          {req.status}
                        </span>
                      </div>
                      <p className="text-sm text-ink mt-1">{req.reason}</p>
                      <p className="text-xs text-ink-subtle mt-1 tabular-nums">
                        Requested by {req.requestedByName} · {formatTimestamp(req.createdAt)}
                        {req.proposedQtyDelta !== 0 ? ` · Qty Δ ${req.proposedQtyDelta > 0 ? '+' : ''}${req.proposedQtyDelta}` : ''}
                        {req.proposedStatus !== 'unchanged' ? ` · Proposed status: ${req.proposedStatus}` : ''}
                      </p>
                    </div>
                  </div>

                  {req.status === 'pending' ? (
                    <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-3 border-t border-line">
                      <input
                        type="text"
                        value={reviewNotes[req.id] || ''}
                        onChange={(e) => setReviewNotes({...reviewNotes, [req.id]: e.target.value})}
                        placeholder="Optional review note recorded in audit trail…"
                        className="flex-1 min-h-[38px] px-3 text-xs bg-surface-subtle border border-line rounded-lg"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          disabled={busyId === req.id}
                          onClick={async () => {
                            setBusyId(req.id);
                            try {
                              await onReviewRequest(req, 'approved', reviewNotes[req.id] || '');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 text-xs font-semibold bg-nominal text-white rounded-lg hover:bg-nominal/90 disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </button>
                        <button
                          disabled={busyId === req.id}
                          onClick={async () => {
                            setBusyId(req.id);
                            try {
                              await onReviewRequest(req, 'rejected', reviewNotes[req.id] || '');
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 text-xs font-medium border border-alert/40 text-alert rounded-lg hover:bg-alert/5 disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Reject
                        </button>
                      </div>
                    </div>
                  ) : (
                    req.reviewNote && (
                      <p className="text-xs text-ink-muted pt-2 border-t border-line">
                        Review note: {req.reviewNote}
                      </p>
                    )
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* LOCATIONS TAB */}
      {tab === 'locations' && (
        <div className="space-y-4">
          <div className="flex justify-end">
            <button
              onClick={openNewLocation}
              className="inline-flex items-center gap-1.5 px-4 py-2 min-h-[40px] text-xs font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Location
            </button>
          </div>
          {locations.length === 0 ? (
            <EmptyState
              icon={<MapPin className="w-5 h-5" />}
              title="No depot locations"
              description="Add warehouses, IT closets, offices, or remote kits so equipment can be received and transferred."
            />
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {locations.map((loc) => {
                const count = assets.filter((a) => a.locationId === loc.id).length;
                return (
                  <div key={loc.id} className="bg-surface border border-line rounded-xl p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2 text-xs text-ink-subtle mb-1">
                        <span className="font-mono font-semibold text-ink">{loc.code}</span>
                        <span>·</span>
                        <span>{LOCATION_TYPE_LABELS[loc.type]}</span>
                        <span>·</span>
                        <span className="tabular-nums">{count} SKUs</span>
                      </div>
                      <h3 className="text-sm font-semibold text-ink">{loc.name}</h3>
                      <p className="text-xs text-ink-muted mt-0.5">{loc.address || 'No street address recorded'}</p>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        onClick={() => openEditLocation(loc)}
                        aria-label={`Edit ${loc.name}`}
                        className="p-2 text-ink-subtle hover:text-ink hover:bg-surface-subtle rounded-lg"
                      >
                        <Pencil className="w-4 h-4" />
                      </button>
                      {count === 0 && (
                        <button
                          disabled={busyId === loc.id}
                          onClick={async () => {
                            setBusyId(loc.id);
                            try {
                              await onDeleteLocation(loc.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          title="Delete empty location"
                          aria-label={`Delete ${loc.name}`}
                          className="p-2 text-ink-subtle hover:text-alert hover:bg-alert/5 rounded-lg disabled:opacity-45"
                        >
                          <Trash2 className="w-4 h-4" />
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

      {/* TEAM ROLES TAB */}
      {tab === 'roles' && (
        <div className="bg-surface border border-line rounded-xl overflow-hidden">
          {users.length === 0 ? (
            <div className="p-8 text-center">
              <Users className="w-6 h-6 text-ink-subtle mx-auto mb-2" />
              <p className="text-sm text-ink-muted">Signed-in team members appear here.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-line bg-surface-subtle/60 text-ink-subtle">
                    <th className="py-2.5 pl-4 pr-3 font-medium">Member</th>
                    <th className="py-2.5 px-3 font-medium">Email</th>
                    <th className="py-2.5 px-3 font-medium">Role &amp; Preset</th>
                    <th className="py-2.5 pl-3 pr-4 font-medium text-right">Access Control</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {users.map((u) => {
                    const isOwnerEmail = u.email === BOOTSTRAPPED_ADMIN_EMAIL;
                    const isSelf = u.uid === currentUserUid;
                    const currentPreset: RolePreset =
                      u.rolePreset || (isOwnerEmail || u.role === 'admin' ? 'owner' : 'tech');
                    return (
                      <tr key={u.uid}>
                        <td className="py-3 pl-4 pr-3 font-medium text-ink whitespace-nowrap">
                          {u.displayName}
                          {isSelf && <span className="text-ink-subtle font-normal ml-1">(you)</span>}
                        </td>
                        <td className="py-3 px-3 font-mono text-ink-muted whitespace-nowrap">{u.email}</td>
                        <td className="py-3 px-3 whitespace-nowrap">
                          <span className={`font-semibold inline-flex items-center gap-1 ${u.role === 'admin' || isOwnerEmail ? 'text-accent' : 'text-ink-muted'}`}>
                            {(u.role === 'admin' || isOwnerEmail) && <Shield className="w-3.5 h-3.5" />}
                            {isOwnerEmail ? 'Owner Admin' : ROLE_PRESET_LABELS[currentPreset].label}
                          </span>
                        </td>
                        <td className="py-3 pl-3 pr-4 text-right whitespace-nowrap">
                          {isOwnerEmail || isSelf ? (
                            <span className="text-ink-subtle">Locked</span>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <select
                                disabled={busyId === u.uid}
                                value={currentPreset}
                                onChange={async (e) => {
                                  const nextPreset = e.target.value as RolePreset;
                                  const nextRole: UserRole = nextPreset === 'owner' ? 'admin' : 'staff';
                                  setBusyId(u.uid);
                                  try {
                                    await onUpdateUserRole(u, nextRole, nextPreset);
                                  } finally {
                                    setBusyId(null);
                                  }
                                }}
                                className="min-h-[34px] px-2 text-xs bg-surface-subtle border border-line rounded-md text-ink"
                              >
                                {(Object.keys(ROLE_PRESET_LABELS) as RolePreset[]).map((k) => (
                                  <option key={k} value={k}>{ROLE_PRESET_LABELS[k].label}</option>
                                ))}
                              </select>
                            </div>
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

      {/* ENTERPRISE TAB (#21–#25) */}
      {tab === 'enterprise' && actor && onToast && (
        <EnterpriseAdminPanel
          assets={assets}
          movements={movements}
          tickets={serviceTickets}
          cashbook={cashbookEntries}
          creditLedger={creditEntries}
          settlements={techSettlements}
          subscriptions={subscriptions}
          taxEntities={taxEntities}
          changeDiffs={changeDiffs}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* FINANCE & GOVERNANCE TAB (Batch 4 #21–#24) */}
      {tab === 'governance' && actor && onToast && (
        <FinanceGovPanel
          assets={assets}
          financials={financials}
          pettyCash={pettyCash}
          bandwidthCosts={bandwidthCosts}
          staffAttendance={staffAttendance}
          fiscalSnapshots={fiscalSnapshots}
          actor={actor}
          onToast={onToast}
        />
      )}

      {/* Location Modal */}
      {locModalOpen && (
        <ModalShell
          title={editingLoc ? 'Edit Location' : 'Add Storage Location'}
          onClose={() => setLocModalOpen(false)}
        >
          <form onSubmit={(e) => void handleSaveLocation(e)} className="space-y-3.5">
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Location Name *</label>
              <input required value={locName} onChange={(e) => setLocName(e.target.value)} placeholder="e.g. Annex Supply Room" className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Code *</label>
                <input required value={locCode} onChange={(e) => setLocCode(normalizeLocationCode(e.target.value))} placeholder="ANX-01" className="w-full min-h-[40px] px-3 text-sm font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Type</label>
                <select value={locType} onChange={(e) => setLocType(e.target.value as LocationType)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg">
                  {Object.entries(LOCATION_TYPE_LABELS).map(([k, v]) => (
                    <option key={k} value={k}>{v}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-medium text-ink-muted mb-1">Address / Floor Note</label>
              <input value={locAddress} onChange={(e) => setLocAddress(e.target.value)} className="w-full min-h-[40px] px-3 text-sm bg-surface-subtle border border-line rounded-lg" />
            </div>
            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">GPS Lat</label>
                <input type="number" step="any" value={locLat} onChange={(e) => setLocLat(e.target.value)} placeholder="27.7172" className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">GPS Lng</label>
                <input type="number" step="any" value={locLng} onChange={(e) => setLocLng(e.target.value)} placeholder="85.3240" className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
              <div>
                <label className="block text-xs font-medium text-ink-muted mb-1">Default Min</label>
                <input type="number" min={0} value={locMinDefault} onChange={(e) => setLocMinDefault(e.target.value)} placeholder="e.g. 5" className="w-full min-h-[40px] px-2.5 text-xs font-mono bg-surface-subtle border border-line rounded-lg" />
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setLocModalOpen(false)} className="min-h-[40px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted">Cancel</button>
              <button type="submit" disabled={busyId === 'loc'} className="min-h-[40px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-50">
                Save Location
              </button>
            </div>
          </form>
        </ModalShell>
      )}
    </div>
  );
};
