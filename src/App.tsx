import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {collection, onSnapshot, query, where} from './lib/localdb';
import {
  Banknote,
  CloudOff,
  HelpCircle,
  History,
  LogOut,
  Package,
  Printer,
  QrCode,
  Router,
  Search,
  Shield,
  Wifi,
} from 'lucide-react';
import {AuthProvider, useAuth} from './contexts/AuthContext';
import {db, handleFirestoreError, OperationType} from './lib/firebase';
import {createClientId, generateReferenceNo} from './lib/format';
import {
  allocateOrderFreightToAssets,
  assignTicketLoaner,
  attachAssetPhotoEvidence,
  bulkImportAssets,
  commitBatchMovements,
  completeMaintenanceTask,
  createAmcContract,
  createAuditSession,
  createBundleKit,
  createCashbookEntry,
  createCommercialOrder,
  createCreditEntry,
  createLocation,
  createMaintenanceTask,
  createServiceTicket,
  createSpliceLog,
  createTechSettlement,
  deductRepairPartOnTicket,
  deleteAmcContract,
  deleteAssetAdmin,
  deleteBundleKit,
  deleteCashbookEntry,
  deleteCommercialOrder,
  deleteCreditEntry,
  deleteLocation,
  deleteMaintenanceTask,
  deleteServiceTicket,
  deleteSpliceLog,
  deleteTechSettlement,
  executeBundleKit,
  fulfillCommercialOrder,
  logAmcVisit,
  logAssetMovement,
  recordCreditPayment,
  registerNewAsset,
  replayOfflineQueueItem,
  reserveAsset,
  reviewAdjustmentRequest,
  saveAssetFinancial,
  settleTechShift,
  submitAdjustmentRequest,
  swapCustomerDevice,
  updateAssetAdmin,
  updateCommercialOrderStatus,
  updateCpeStage,
  updateLocation,
  updateServiceTicket,
  updateUserRole,
  upsertLocationThreshold,
} from './lib/inventoryService';
import {checkSeedStatus, seedDemoInventory} from './lib/seedData';
import {useOfflineQueue} from './hooks/useOfflineQueue';
import {useOnlineStatus} from './hooks/useOnlineStatus';
import {
  AdjustmentRequestPayload,
  AdjustmentRequestRecord,
  AmcContractRecord,
  AppView,
  AssetCondition,
  AssetFinancialRecord,
  AssetRecord,
  AssetStatus,
  AssetUnitType,
  AuditSessionRecord,
  BandwidthCostRecord,
  BundleKitRecord,
  CashbookEntryRecord,
  CashierShiftRecord,
  ChangeDiffRecord,
  CommercialOrderRecord,
  CourierClaimRecord,
  CpeStage,
  CreditLedgerEntryRecord,
  CurrencyCode,
  CustomerSpecRecord,
  DistributorCreditRecord,
  FiberPatchRecord,
  FiberRemnantRecord,
  FiscalSnapshotRecord,
  GisCableRecord,
  GisNodeRecord,
  GisSpliceRecord,
  LayawayBookingRecord,
  LocationRecord,
  LocationThresholdRecord,
  LocationType,
  LoyaltyAccountRecord,
  MaintenanceTaskRecord,
  MovementPayload,
  MovementRecord,
  OutageIncidentRecord,
  PettyCashRecord,
  PoleLeaseRecord,
  PromoCouponRecord,
  RegisterAssetPayload,
  RolePreset,
  RouteCutSheetRecord,
  ServiceTicketRecord,
  SlipData,
  SpliceLogRecord,
  StaffAttendanceRecord,
  SubscriptionRecord,
  TaxEntityRecord,
  TechSettlementRecord,
  ToastMessage,
  TowerInspectionRecord,
  UpsRuntimeLogRecord,
  UserProfile,
  UserRole,
  VendorRfqRecord,
  WORKSPACE_ID,
} from './types';
import {ErrorBoundary} from './components/ErrorBoundary';
import {AuthGate} from './components/AuthGate';
import {PublicWarrantyView} from './components/PublicWarrantyView';
import {ScannerView} from './components/ScannerView';
import {IspOpsView} from './components/IspOpsView';
import {CounterFinanceView} from './components/CounterFinanceView';
import {AssetsAlertFilter, AssetsView} from './components/AssetsView';
import {MovementsView} from './components/MovementsView';
import {LabelsView} from './components/LabelsView';
import {AdminPortalView} from './components/AdminPortalView';
import {CommandPalette, ShortcutsModal} from './components/CommandPalette';
import {CustodiansModal} from './components/CustodiansModal';
import {OfflineQueueDrawer} from './components/OfflineQueueDrawer';
import {SlipModal} from './components/SlipModal';
import {PWAInstallButton, ToastContainer} from './components/UI';

function sortByTimestampDesc<T extends {createdAt?: {seconds?: number} | null; startedAt?: {seconds?: number} | null}>(
  arr: T[]
): T[] {
  return [...arr].sort((a, b) => {
    const sa = a.createdAt?.seconds ?? a.startedAt?.seconds ?? 0;
    const sb = b.createdAt?.seconds ?? b.startedAt?.seconds ?? 0;
    return sb - sa;
  });
}

const WorkspaceShell: React.FC = () => {
  const {user, profile, isAdmin, authReady, signOut} = useAuth();
  const {isOnline, browserOnline, simulatedOffline, toggleSimulatedOffline} = useOnlineStatus();
  const offlineQueue = useOfflineQueue();

  const [view, setView] = useState<AppView>('scan');
  const [assets, setAssets] = useState<AssetRecord[]>([]);
  const [locations, setLocations] = useState<LocationRecord[]>([]);
  const [movements, setMovements] = useState<MovementRecord[]>([]);
  const [requests, setRequests] = useState<AdjustmentRequestRecord[]>([]);
  const [auditSessions, setAuditSessions] = useState<AuditSessionRecord[]>([]);
  const [serviceTickets, setServiceTickets] = useState<ServiceTicketRecord[]>([]);
  const [bundleKits, setBundleKits] = useState<BundleKitRecord[]>([]);
  const [quotes, setQuotes] = useState<CommercialOrderRecord[]>([]);
  const [spliceLogs, setSpliceLogs] = useState<SpliceLogRecord[]>([]);
  const [maintenanceTasks, setMaintenanceTasks] = useState<MaintenanceTaskRecord[]>([]);
  const [techSettlements, setTechSettlements] = useState<TechSettlementRecord[]>([]);
  const [creditEntries, setCreditEntries] = useState<CreditLedgerEntryRecord[]>([]);
  const [cashbookEntries, setCashbookEntries] = useState<CashbookEntryRecord[]>([]);
  const [amcContracts, setAmcContracts] = useState<AmcContractRecord[]>([]);
  const [locationThresholds, setLocationThresholds] = useState<LocationThresholdRecord[]>([]);
  const [fiberPatches, setFiberPatches] = useState<FiberPatchRecord[]>([]);
  const [routeCutSheets, setRouteCutSheets] = useState<RouteCutSheetRecord[]>([]);
  const [outageIncidents, setOutageIncidents] = useState<OutageIncidentRecord[]>([]);
  const [promoCoupons, setPromoCoupons] = useState<PromoCouponRecord[]>([]);
  const [layawayBookings, setLayawayBookings] = useState<LayawayBookingRecord[]>([]);
  const [courierClaims, setCourierClaims] = useState<CourierClaimRecord[]>([]);
  const [vendorRfqs, setVendorRfqs] = useState<VendorRfqRecord[]>([]);
  const [subscriptions, setSubscriptions] = useState<SubscriptionRecord[]>([]);
  const [taxEntities, setTaxEntities] = useState<TaxEntityRecord[]>([]);
  const [changeDiffs, setChangeDiffs] = useState<ChangeDiffRecord[]>([]);
  const [poleLeases, setPoleLeases] = useState<PoleLeaseRecord[]>([]);
  const [towerInspections, setTowerInspections] = useState<TowerInspectionRecord[]>([]);
  const [upsRuntimeLogs, setUpsRuntimeLogs] = useState<UpsRuntimeLogRecord[]>([]);
  const [fiberRemnants, setFiberRemnants] = useState<FiberRemnantRecord[]>([]);
  const [customerSpecs, setCustomerSpecs] = useState<CustomerSpecRecord[]>([]);
  const [cashierShifts, setCashierShifts] = useState<CashierShiftRecord[]>([]);
  const [loyaltyAccounts, setLoyaltyAccounts] = useState<LoyaltyAccountRecord[]>([]);
  const [distributorCredits, setDistributorCredits] = useState<DistributorCreditRecord[]>([]);
  const [pettyCash, setPettyCash] = useState<PettyCashRecord[]>([]);
  const [bandwidthCosts, setBandwidthCosts] = useState<BandwidthCostRecord[]>([]);
  const [staffAttendance, setStaffAttendance] = useState<StaffAttendanceRecord[]>([]);
  const [fiscalSnapshots, setFiscalSnapshots] = useState<FiscalSnapshotRecord[]>([]);
  const [gisNodes, setGisNodes] = useState<GisNodeRecord[]>([]);
  const [gisCables, setGisCables] = useState<GisCableRecord[]>([]);
  const [gisSplices, setGisSplices] = useState<GisSpliceRecord[]>([]);
  const [financials, setFinancials] = useState<Map<string, AssetFinancialRecord>>(new Map());
  const [users, setUsers] = useState<UserProfile[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [isSeeded, setIsSeeded] = useState(false);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  useEffect(() => {
    const onQuota = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const [labelSelectedIds, setLabelSelectedIds] = useState<string[]>([]);
  const [queueDrawerOpen, setQueueDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [custodiansOpen, setCustodiansOpen] = useState(false);
  const [assetExternalFilter, setAssetExternalFilter] = useState<{
    key: number;
    search?: string;
    alert?: AssetsAlertFilter;
    locationId?: string;
  } | null>(null);
  const [activeSlip, setActiveSlip] = useState<SlipData | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const applyAssetFilter = useCallback(
    (opts: {search?: string; alert?: AssetsAlertFilter; locationId?: string}) => {
      setAssetExternalFilter({key: Date.now(), ...opts});
      setView('assets');
    },
    []
  );

  // Global keyboard shortcuts (Ctrl/Cmd+K, ?, Alt+1..5)
  useEffect(() => {
    if (!user) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((prev) => !prev);
        return;
      }
      if (!inInput && e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcutsOpen((prev) => !prev);
        return;
      }
      if (e.altKey && !e.metaKey && !e.ctrlKey) {
        if (e.key === '1') {
          e.preventDefault();
          setView('scan');
        } else if (e.key === '2') {
          e.preventDefault();
          setView('isp');
        } else if (e.key === '3') {
          e.preventDefault();
          setView('counter');
        } else if (e.key === '4') {
          e.preventDefault();
          setView('assets');
        } else if (e.key === '5') {
          e.preventDefault();
          setView('movements');
        } else if (e.key === '6') {
          e.preventDefault();
          setView('labels');
        } else if (e.key === '7' && isAdmin) {
          e.preventDefault();
          setView('admin');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [user, isAdmin]);

  const pushToast = useCallback((tone: ToastMessage['tone'], title: string, detail?: string) => {
    const id = createClientId();
    setToasts((prev) => [{id, tone, title, detail}, ...prev].slice(0, 4));
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const handlePanelToast = useCallback(
    (t: Omit<ToastMessage, 'id'>) => pushToast(t.tone, t.title, t.detail),
    [pushToast]
  );

  const actor = useMemo(
    () => ({
      uid: user?.uid || '',
      displayName: profile?.displayName || user?.displayName || user?.email || 'User',
      email: user?.email || '',
      isAdmin,
    }),
    [user, profile, isAdmin]
  );

  const activeEntity = useMemo(
    () => taxEntities.find((e) => e.isDefault) || taxEntities[0] || null,
    [taxEntities]
  );

  const assetsMap = useMemo(() => new Map(assets.map((a) => [a.id, a])), [assets]);
  const assetNames = useMemo(() => new Map(assets.map((a) => [a.id, a.name])), [assets]);

  // Real-time Firestore listeners (strictly gated on authReady && user)
  useEffect(() => {
    if (!authReady || !user) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let settled = 0;
    const markSettled = () => {
      settled += 1;
      if (settled >= 2) setDataLoading(false);
    };

    const unsubs: (() => void)[] = [];

    unsubs.push(
      onSnapshot(
        query(collection(db, 'assets'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<AssetRecord, 'id'>)}));
          rows.sort((a, b) => a.assetTag.localeCompare(b.assetTag));
          setAssets(rows);
          markSettled();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'assets');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'locations'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<LocationRecord, 'id'>)}));
          rows.sort((a, b) => a.name.localeCompare(b.name));
          setLocations(rows);
          markSettled();
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'locations');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'movements'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<MovementRecord, 'id'>)}));
          setMovements(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'movements');
        }
      )
    );

    const reqQuery = isAdmin
      ? query(collection(db, 'adjustment_requests'))
      : query(collection(db, 'adjustment_requests'), where('requestedBy', '==', user.uid));
    unsubs.push(
      onSnapshot(
        reqQuery,
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<AdjustmentRequestRecord, 'id'>)}));
          setRequests(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'adjustment_requests');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'audit_sessions'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<AuditSessionRecord, 'id'>)}));
          setAuditSessions(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'audit_sessions');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'service_tickets'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ServiceTicketRecord, 'id'>)}));
          setServiceTickets(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'service_tickets');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'bundle_kits'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<BundleKitRecord, 'id'>)}));
          setBundleKits(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'bundle_kits');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'splice_logs'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<SpliceLogRecord, 'id'>)}));
          setSpliceLogs(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'splice_logs');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'maintenance_tasks'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<MaintenanceTaskRecord, 'id'>)}));
          setMaintenanceTasks(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'maintenance_tasks');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'tech_settlements'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TechSettlementRecord, 'id'>)}));
          setTechSettlements(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'tech_settlements');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'amc_contracts'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<AmcContractRecord, 'id'>)}));
          setAmcContracts(sortByTimestampDesc(rows));
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'amc_contracts');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'location_thresholds'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<LocationThresholdRecord, 'id'>)}));
          setLocationThresholds(rows);
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'location_thresholds');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'fiber_patches'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setFiberPatches(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<FiberPatchRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'fiber_patches');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'route_cut_sheets'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setRouteCutSheets(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<RouteCutSheetRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'route_cut_sheets');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'outage_incidents'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setOutageIncidents(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<OutageIncidentRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'outage_incidents');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'pole_leases'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setPoleLeases(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PoleLeaseRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'pole_leases');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'tower_inspections'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setTowerInspections(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TowerInspectionRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'tower_inspections');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'ups_runtime_logs'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setUpsRuntimeLogs(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<UpsRuntimeLogRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'ups_runtime_logs');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'fiber_remnants'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setFiberRemnants(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<FiberRemnantRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'fiber_remnants');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'gis_nodes'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setGisNodes(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<GisNodeRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'gis_nodes');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'gis_cables'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setGisCables(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<GisCableRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'gis_cables');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'gis_splices'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setGisSplices(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<GisSpliceRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'gis_splices');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'customer_specs'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setCustomerSpecs(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CustomerSpecRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'customer_specs');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'loyalty_accounts'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setLoyaltyAccounts(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<LoyaltyAccountRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'loyalty_accounts');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'staff_attendance'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setStaffAttendance(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<StaffAttendanceRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'staff_attendance');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'promo_coupons'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setPromoCoupons(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PromoCouponRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'promo_coupons');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'layaway_bookings'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setLayawayBookings(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<LayawayBookingRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'layaway_bookings');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'courier_claims'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setCourierClaims(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CourierClaimRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'courier_claims');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'subscriptions'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setSubscriptions(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<SubscriptionRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'subscriptions');
        }
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'tax_entities'), where('workspaceId', '==', WORKSPACE_ID)),
        (snap) => {
          setTaxEntities(
            sortByTimestampDesc(
              snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<TaxEntityRecord, 'id'>)}))
            )
          );
        },
        (err) => {
          handleFirestoreError(err, OperationType.LIST, 'tax_entities');
        }
      )
    );

    if (isAdmin) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'asset_financials')),
          (snap) => {
            const map = new Map<string, AssetFinancialRecord>();
            snap.docs.forEach((d) => {
              map.set(d.id, {id: d.id, ...(d.data() as Omit<AssetFinancialRecord, 'id'>)});
            });
            setFinancials(map);
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'asset_financials');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'quotes'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CommercialOrderRecord, 'id'>)}));
            setQuotes(sortByTimestampDesc(rows));
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'quotes');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'credit_ledger'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CreditLedgerEntryRecord, 'id'>)}));
            setCreditEntries(sortByTimestampDesc(rows));
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'credit_ledger');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'cashbook_entries'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            const rows = snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CashbookEntryRecord, 'id'>)}));
            setCashbookEntries(sortByTimestampDesc(rows));
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'cashbook_entries');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'users')),
          (snap) => {
            const rows = snap.docs.map((d) => d.data() as UserProfile);
            setUsers(rows);
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'users');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'vendor_rfqs'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setVendorRfqs(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<VendorRfqRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'vendor_rfqs');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'change_diffs'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setChangeDiffs(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<ChangeDiffRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'change_diffs');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'cashier_shifts'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setCashierShifts(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<CashierShiftRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'cashier_shifts');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'distributor_credits'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setDistributorCredits(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<DistributorCreditRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'distributor_credits');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'petty_cash'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setPettyCash(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<PettyCashRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'petty_cash');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'bandwidth_costs'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setBandwidthCosts(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<BandwidthCostRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'bandwidth_costs');
          }
        )
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'fiscal_snapshots'), where('workspaceId', '==', WORKSPACE_ID)),
          (snap) => {
            setFiscalSnapshots(
              sortByTimestampDesc(
                snap.docs.map((d) => ({id: d.id, ...(d.data() as Omit<FiscalSnapshotRecord, 'id'>)}))
              )
            );
          },
          (err) => {
            handleFirestoreError(err, OperationType.LIST, 'fiscal_snapshots');
          }
        )
      );
    }

    void checkSeedStatus().then(setIsSeeded);

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, user, isAdmin]);

  // Automatic FIFO flush when back online
  const handleSyncNow = useCallback(async () => {
    if (!isOnline || offlineQueue.pendingCount === 0 || !user) return;
    const {synced, failed} = await offlineQueue.flush((item) =>
      replayOfflineQueueItem(item, assetsMap, actor)
    );
    if (synced > 0) {
      pushToast('success', `Synced ${synced} queued ${synced === 1 ? 'operation' : 'operations'}`);
    }
    if (failed > 0) {
      pushToast('error', `${failed} queued item(s) could not sync`, 'Open Sync drawer to inspect or retry.');
    }
  }, [isOnline, offlineQueue, user, assetsMap, actor, pushToast]);

  useEffect(() => {
    if (isOnline && offlineQueue.pendingCount > 0 && user && !offlineQueue.isSyncing) {
      void handleSyncNow();
    }
  }, [isOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const pendingApprovalsCount = useMemo(
    () => requests.filter((r) => r.status === 'pending').length,
    [requests]
  );

  // Handlers
  const handleExecuteMovement = async (
    payload: MovementPayload,
    currentAsset: AssetRecord | undefined
  ): Promise<SlipData | null> => {
    const slip: SlipData = {
      referenceNo: payload.referenceNo,
      type: payload.type,
      createdAtIso: new Date().toISOString(),
      actorName: actor.displayName,
      fromLocationName: payload.fromLocationName,
      toLocationName: payload.toLocationName,
      custodianName: payload.custodianName,
      expectedReturnDate: payload.expectedReturnDate,
      subscriberId: payload.subscriberId || currentAsset?.subscriberId,
      subscriberPhone: payload.subscriberPhone || currentAsset?.subscriberPhone,
      macAddress: currentAsset?.macAddress,
      gponSn: currentAsset?.gponSn,
      warrantyEnd: currentAsset?.warrantyEnd,
      notes: payload.notes,
      items: [
        {
          assetTag: payload.assetTag,
          name: payload.assetName,
          serialNumber: payload.serialNumber,
          quantityDelta: payload.quantityDelta,
        },
      ],
    };

    if (!isOnline) {
      offlineQueue.enqueue({
        kind: 'movement',
        summary: `${payload.type.toUpperCase()} ${payload.assetTag} → ${payload.toLocationName || payload.custodianName}`,
        payload,
      });
      pushToast('warning', 'Queued offline', `${payload.assetTag} will sync when connected.`);
      return slip;
    }

    await logAssetMovement(payload, currentAsset, actor);
    pushToast('success', `${payload.assetTag} updated`, `Slip ${payload.referenceNo}`);
    return slip;
  };

  const handleRegisterAsset = async (payload: RegisterAssetPayload): Promise<SlipData | null> => {
    const slip: SlipData = {
      referenceNo: payload.referenceNo,
      type: 'grn',
      createdAtIso: new Date().toISOString(),
      actorName: actor.displayName,
      fromLocationName: 'External Receiving',
      toLocationName: payload.locationName,
      custodianName: '',
      notes: payload.notes || 'Registered on arrival',
      items: [
        {
          assetTag: payload.assetTag,
          name: payload.name,
          serialNumber: payload.serialNumber,
          quantityDelta: payload.quantity,
        },
      ],
    };

    if (!isOnline) {
      offlineQueue.enqueue({
        kind: 'register_asset',
        summary: `Register ${payload.assetTag} (${payload.name})`,
        payload,
      });
      pushToast('warning', 'Registration queued offline', `${payload.assetTag} will sync when connected.`);
      return slip;
    }

    const res = await registerNewAsset(payload, actor);
    pushToast('success', `Registered ${payload.assetTag}`, `Received at ${payload.locationName}`);
    return {...slip, assetId: res.assetId};
  };

  const handleCommitBatch = async (
    items: MovementPayload[],
    sessionName: string,
    location: LocationRecord,
    mode: 'batch_grn' | 'batch_audit' | 'batch_transfer'
  ): Promise<SlipData | null> => {
    const refNo = items[0].referenceNo;
    const batchId = items[0].batchId || '';
    const uniqueOrigins = Array.from(new Set(items.map((i) => i.fromLocationName).filter(Boolean)));
    const slip: SlipData = {
      referenceNo: refNo,
      type: mode === 'batch_grn' ? 'grn' : mode === 'batch_transfer' ? 'transfer' : 'audit',
      createdAtIso: new Date().toISOString(),
      actorName: actor.displayName,
      fromLocationName:
        mode === 'batch_grn'
          ? 'Batch Receiving'
          : mode === 'batch_transfer'
          ? uniqueOrigins.length === 1
            ? uniqueOrigins[0]
            : `${uniqueOrigins.length} origin sites`
          : location.name,
      toLocationName: location.name,
      custodianName: '',
      notes: `${items.length} scanned items (${batchId})`,
      items: items.map((i) => ({
        assetTag: i.assetTag,
        name: i.assetName,
        serialNumber: i.serialNumber,
        quantityDelta: i.quantityDelta,
      })),
    };

    if (!isOnline) {
      offlineQueue.enqueue({
        kind: 'batch_movement',
        summary: `${sessionName} (${items.length} items)`,
        payload: {items, referenceNo: refNo, batchId},
      });
      pushToast('warning', 'Batch queued offline', `${items.length} items pending sync.`);
      return slip;
    }

    await commitBatchMovements(items, assetsMap, actor);
    if (mode === 'batch_audit') {
      const expected = assets.filter((a) => a.locationId === location.id && a.status !== 'retired').length;
      const discrepancies = items.filter((i) => i.fromLocationId !== location.id).length;
      await createAuditSession({
        name: sessionName,
        locationId: location.id,
        locationName: location.name,
        expectedCount: expected,
        scannedCount: items.length,
        discrepancyCount: discrepancies,
        actor,
        completed: true,
      });
    }
    pushToast('success', `Committed ${items.length} items`, `Batch ${refNo}`);
    return slip;
  };

  const handleSubmitAdjustment = async (payload: AdjustmentRequestPayload) => {
    if (!isOnline) {
      offlineQueue.enqueue({
        kind: 'adjustment_request',
        summary: `Request: ${payload.assetTag} (${payload.requestType.replace('_', ' ')})`,
        payload,
      });
      pushToast('warning', 'Adjustment ticket queued offline');
      return;
    }
    await submitAdjustmentRequest(payload, actor);
    pushToast('info', 'Sent to Admin Portal', `Request logged for ${payload.assetTag}`);
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-canvas flex items-center justify-center">
        <div className="text-center">
          <p className="font-display text-lg font-bold text-ink tracking-tight">TagLedger</p>
          <p className="text-xs text-ink-subtle mt-1">Loading workspace…</p>
        </div>
      </div>
    );
  }

  if (!user) {
    return <AuthGate />;
  }

  const navItems: {id: AppView; label: string; icon: React.ComponentType<{className?: string}>; badge?: number}[] = [
    {id: 'scan', label: 'Scan', icon: QrCode},
    {id: 'isp', label: 'ISP Ops', icon: Router},
    {id: 'counter', label: 'Counter', icon: Banknote},
    {id: 'assets', label: 'Assets', icon: Package},
    {id: 'movements', label: 'Moves', icon: History},
    {id: 'labels', label: 'Labels', icon: Printer},
    ...(isAdmin ? [{id: 'admin' as AppView, label: 'Admin', icon: Shield, badge: pendingApprovalsCount}] : []),
  ];

  return (
    <div className="min-h-screen bg-canvas flex flex-col">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm no-print">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      {/* Top Bar Contract: 3 clean single-line zones */}
      <header className="sticky top-0 z-30 h-[56px] bg-surface/95 backdrop-blur-md border-b border-line no-print">
        <div className="max-w-[1380px] h-full mx-auto px-4 lg:px-6 flex items-center justify-between gap-6 lg:gap-8">
          {/* Zone 1: Brand wordmark only */}
          <button
            onClick={() => setView('scan')}
            className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            TagLedger
          </button>

          {/* Zone 2: Clean single-line text nav (desktop) */}
          <nav className="hidden lg:flex items-center gap-7 text-sm font-medium">
            {navItems.map((item) => (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                className={`relative py-1 whitespace-nowrap shrink-0 transition-colors ${
                  view === item.id ? 'text-ink font-semibold' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {item.label}
                {item.badge && item.badge > 0 ? (
                  <span className="ml-1 font-mono text-xs text-caution tabular-nums">({item.badge})</span>
                ) : null}
                {view === item.id && (
                  <span className="absolute inset-x-0 -bottom-[17px] h-0.5 bg-accent" />
                )}
              </button>
            ))}
          </nav>

          {/* Zone 3: Quick Search, Sync & Account action */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => setPaletteOpen(true)}
              title="Quick Command Palette (Ctrl/⌘ + K)"
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-ink-muted hover:text-ink border border-line bg-surface-subtle rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Search className="w-3.5 h-3.5" />
              <span className="hidden md:inline font-mono text-[10px] text-ink-subtle">⌘K</span>
            </button>

            <button
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard Shortcuts & Tips (?)"
              aria-label="Keyboard shortcuts"
              className="hidden sm:inline-flex items-center justify-center w-9 min-h-[36px] text-ink-muted hover:text-ink border border-line rounded-lg hover:bg-surface-subtle transition-colors shrink-0"
            >
              <HelpCircle className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setQueueDrawerOpen(true)}
              className={`inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 min-h-[36px] text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                !isOnline || offlineQueue.pendingCount > 0
                  ? 'border-caution/40 bg-caution/10 text-caution'
                  : 'border-line bg-surface-subtle text-ink-muted hover:text-ink'
              }`}
              title="Open connectivity & offline queue"
            >
              {isOnline ? <Wifi className="w-3.5 h-3.5" /> : <CloudOff className="w-3.5 h-3.5" />}
              <span className="tabular-nums">
                {!isOnline
                  ? `Offline${offlineQueue.pendingCount > 0 ? ` (${offlineQueue.pendingCount})` : ''}`
                  : offlineQueue.pendingCount > 0
                  ? `Sync (${offlineQueue.pendingCount})`
                  : 'Synced'}
              </span>
            </button>

            <div className="hidden sm:block">
              <PWAInstallButton compact />
            </div>

            <button
              onClick={() => void signOut()}
              title={`Sign out (${profile?.email || user.email} · ${isAdmin ? 'Admin' : 'Staff'})`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 min-h-[36px] text-xs font-medium text-ink-muted hover:text-ink border border-line rounded-lg hover:bg-surface-subtle transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">{isAdmin ? 'Admin' : 'Staff'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full max-w-[1380px] mx-auto px-4 lg:px-6 py-5 pb-24 lg:pb-10">
        {view === 'scan' && (
          <ScannerView
            assets={assets}
            locations={locations}
            isAdmin={isAdmin}
            isOnline={isOnline}
            actorName={actor.displayName}
            onExecuteMovement={handleExecuteMovement}
            onRegisterAsset={handleRegisterAsset}
            onCommitBatch={handleCommitBatch}
            onSubmitAdjustment={handleSubmitAdjustment}
            onOpenLabelForAsset={(id) => {
              setLabelSelectedIds([id]);
              setView('labels');
            }}
            onCreateLocation={async (name, code) => {
              const id = await createLocation({name, code, type: 'warehouse', address: ''});
              pushToast('success', 'Location created', name);
              return id;
            }}
            onOpenSlip={setActiveSlip}
          />
        )}

        {view === 'isp' && (
          <IspOpsView
            assets={assets}
            locations={locations}
            financials={financials}
            serviceTickets={serviceTickets}
            bundleKits={bundleKits}
            quotes={quotes}
            spliceLogs={spliceLogs}
            maintenanceTasks={maintenanceTasks}
            techSettlements={techSettlements}
            isAdmin={isAdmin}
            actorName={actor.displayName}
            onExecuteMovement={handleExecuteMovement}
            onSwapDevice={async (faulty, spare, reason, returnLocation, openRma) => {
              const refNo = generateReferenceNo('transfer');
              const res = await swapCustomerDevice(faulty, spare, reason, returnLocation, openRma, refNo, actor);
              pushToast(
                'success',
                `Swapped ${faulty.assetTag} → ${spare.assetTag}`,
                res.ticketNo ? `RMA ticket ${res.ticketNo} opened` : undefined
              );
            }}
            onUpdateCpeStage={async (asset, stage) => {
              await updateCpeStage(asset, stage, actor);
              pushToast('success', `${asset.assetTag} marked ${stage.replace('_', ' ')}`);
            }}
            onCreateTicket={async (input) => {
              const ticketNo = await createServiceTicket(input, actor);
              pushToast('success', `Opened ${ticketNo}`, input.asset.assetTag);
            }}
            onUpdateTicket={async (ticketId, updates) => {
              await updateServiceTicket(ticketId, updates);
              pushToast('success', 'RMA ticket updated');
            }}
            onDeductTicketPart={async (ticket, partAsset, qty) => {
              const refNo = generateReferenceNo('maintenance');
              await deductRepairPartOnTicket(ticket, partAsset, qty, refNo, actor);
              pushToast('success', `Deducted ${qty}× ${partAsset.assetTag}`, `Logged on ${ticket.ticketNo}`);
            }}
            onDeleteTicket={async (ticketId) => {
              await deleteServiceTicket(ticketId);
              pushToast('info', 'RMA ticket deleted');
            }}
            onCreateKit={async (input) => {
              await createBundleKit(input, actor);
              pushToast('success', `Saved kit "${input.name}"`);
            }}
            onDeleteKit={async (kitId) => {
              await deleteBundleKit(kitId);
              pushToast('info', 'Kit deleted');
            }}
            onExecuteKit={async (kit, recipient, subscriberId) => {
              const refNo = generateReferenceNo('issue');
              const payloads = await executeBundleKit(kit, assetsMap, recipient, subscriberId, refNo, actor);
              pushToast('success', `Issued "${kit.name}"`, `${payloads.length} items deducted`);
              return {
                referenceNo: refNo,
                type: 'issue',
                createdAtIso: new Date().toISOString(),
                actorName: actor.displayName,
                fromLocationName: 'ICT Store / Depot',
                toLocationName: recipient,
                custodianName: recipient,
                subscriberId: subscriberId || undefined,
                notes: `BOM Kit "${kit.name}"`,
                items: payloads.map((p) => ({
                  assetTag: p.assetTag,
                  name: p.assetName,
                  serialNumber: p.serialNumber,
                  quantityDelta: p.quantityDelta,
                })),
              };
            }}
            onCreateOrder={async (input) => {
              const docNo = await createCommercialOrder(input, actor);
              pushToast('success', `Created ${docNo}`, input.partyName);
            }}
            onUpdateOrderStatus={async (orderId, status) => {
              await updateCommercialOrderStatus(orderId, status);
              pushToast('success', `Updated status to ${status}`);
            }}
            onDeleteOrder={async (orderId) => {
              await deleteCommercialOrder(orderId);
              pushToast('info', 'Document deleted');
            }}
            onFulfillOrder={async (order) => {
              const isPo = order.docType === 'po';
              const refNo = generateReferenceNo(isPo ? 'grn' : 'issue');
              const payloads = await fulfillCommercialOrder(order, assetsMap, refNo, actor);
              pushToast('success', `${order.docNo} ${isPo ? 'received (GRN)' : 'dispatched'}`);
              return {
                referenceNo: refNo,
                type: isPo ? 'grn' : 'issue',
                createdAtIso: new Date().toISOString(),
                actorName: actor.displayName,
                fromLocationName: isPo ? order.partyName : 'ICT Store / Depot',
                toLocationName: isPo ? 'ICT Store / Depot' : order.partyName,
                custodianName: order.partyName,
                subscriberPhone: order.partyPhone || undefined,
                currency: order.currency,
                vatRate: order.vatRate,
                subtotal: order.subtotal,
                totalAmount: order.totalAmount,
                notes: `${order.docNo} fulfilled`,
                items: payloads.map((p, idx) => ({
                  assetTag: p.assetTag,
                  name: p.assetName,
                  serialNumber: p.serialNumber,
                  quantityDelta: p.quantityDelta,
                  unitRate: order.items[idx]?.unitRate,
                })),
              };
            }}
            onCreateSplice={async (input) => {
              await createSpliceLog(input, actor);
              pushToast('success', `Logged splice ${input.closureCode}`);
            }}
            onDeleteSplice={async (id) => {
              await deleteSpliceLog(id);
              pushToast('info', 'Splice log deleted');
            }}
            onCreateMaintenance={async (input) => {
              await createMaintenanceTask(input, actor);
              pushToast('success', `Scheduled "${input.title}"`);
            }}
            onCompleteMaintenance={async (id, intervalDays) => {
              await completeMaintenanceTask(id, intervalDays);
              pushToast('success', 'Maintenance marked done & rescheduled');
            }}
            onDeleteMaintenance={async (id) => {
              await deleteMaintenanceTask(id);
              pushToast('info', 'Maintenance task removed');
            }}
            onCreateSettlement={async (input) => {
              await createTechSettlement(input, actor);
              pushToast('success', `Logged shift for ${input.techName}`);
            }}
            onSettleShift={async (id) => {
              await settleTechShift(id);
              pushToast('success', 'Technician shift settled');
            }}
            onDeleteSettlement={async (id) => {
              await deleteTechSettlement(id);
              pushToast('info', 'Settlement removed');
            }}
            onUpdateLocationCoords={isAdmin ? async (loc, lat, lng) => {
              await updateLocation(loc.id, {name: loc.name, code: loc.code, type: loc.type, address: loc.address, lat, lng});
              pushToast('success', `Updated GPS pin for ${loc.name}`);
            } : undefined}
            onOpenSlip={setActiveSlip}
            fiberPatches={fiberPatches}
            routeCutSheets={routeCutSheets}
            outageIncidents={outageIncidents}
            poleLeases={poleLeases}
            towerInspections={towerInspections}
            upsRuntimeLogs={upsRuntimeLogs}
            fiberRemnants={fiberRemnants}
            gisNodes={gisNodes}
            gisCables={gisCables}
            gisSplices={gisSplices}
            actor={actor}
            onToast={handlePanelToast}
            onAssignTicketLoaner={async (ticketId, loanerAsset, returned) => {
              await assignTicketLoaner(ticketId, loanerAsset?.id || '', loanerAsset?.assetTag || '', returned);
              pushToast(
                'success',
                loanerAsset
                  ? returned
                    ? `Loaner ${loanerAsset.assetTag} marked returned`
                    : `Assigned loaner ${loanerAsset.assetTag}`
                  : 'Loaner cleared'
              );
            }}
          />
        )}

        {view === 'counter' && (
          <CounterFinanceView
            assets={assets}
            locations={locations}
            financials={financials}
            quotes={quotes}
            creditEntries={creditEntries}
            cashbookEntries={cashbookEntries}
            amcContracts={amcContracts}
            isAdmin={isAdmin}
            onCreateCredit={async (input) => {
              await createCreditEntry(input, actor);
              pushToast('success', `Added ${input.kind === 'emi' ? 'EMI plan' : 'Udharo'} for ${input.partyName}`);
            }}
            onRecordPayment={async (entry, amount, method, note) => {
              await recordCreditPayment(entry, amount, method, note);
              pushToast('success', `Recorded payment for ${entry.partyName}`);
            }}
            onDeleteCredit={async (id) => {
              await deleteCreditEntry(id);
              pushToast('info', 'Credit entry deleted');
            }}
            onCreateCashbook={async (input) => {
              await createCashbookEntry(input, actor);
              pushToast('success', 'Cashbook entry saved');
            }}
            onDeleteCashbook={async (id) => {
              await deleteCashbookEntry(id);
              pushToast('info', 'Cashbook entry deleted');
            }}
            onCreateAmc={async (input) => {
              await createAmcContract(input, actor);
              pushToast('success', `Created AMC for ${input.clientName}`);
            }}
            onLogAmcVisit={async (id, nextVisitsUsed) => {
              await logAmcVisit(id, nextVisitsUsed);
              pushToast('success', 'AMC visit logged');
            }}
            onDeleteAmc={async (id) => {
              await deleteAmcContract(id);
              pushToast('info', 'AMC contract deleted');
            }}
            onRegisterTradeIn={async (payload) => {
              await handleRegisterAsset(payload);
            }}
            onAllocateFreight={async (order) => {
              const count = await allocateOrderFreightToAssets(order, financials, actor.uid);
              pushToast('success', `Allocated freight across ${count} SKU(s)`, order.docNo);
            }}
            movements={movements}
            promoCoupons={promoCoupons}
            layawayBookings={layawayBookings}
            serviceTickets={serviceTickets}
            customerSpecs={customerSpecs}
            cashierShifts={cashierShifts}
            loyaltyAccounts={loyaltyAccounts}
            activeEntity={activeEntity}
            actor={actor}
            onShowSlip={setActiveSlip}
            onToast={handlePanelToast}
          />
        )}

        {view === 'assets' && (
          <AssetsView
            assets={assets}
            locations={locations}
            movements={movements}
            financials={financials}
            isAdmin={isAdmin}
            loading={dataLoading}
            externalFilter={assetExternalFilter}
            onRegisterAsset={handleRegisterAsset}
            onOpenCustodians={() => setCustodiansOpen(true)}
            onNotify={(title, detail) => pushToast('info', title, detail)}
            onQuickAdjustStock={async (asset, delta) => {
              const type = delta > 0 ? 'grn' : 'issue';
              await handleExecuteMovement(
                {
                  assetId: asset.id,
                  assetTag: asset.assetTag,
                  assetName: asset.name,
                  serialNumber: asset.serialNumber,
                  type,
                  quantityDelta: delta,
                  newStatus: asset.status,
                  fromLocationId: asset.locationId,
                  fromLocationName: asset.locationName,
                  toLocationId: asset.locationId,
                  toLocationName: asset.locationName,
                  custodianName: '',
                  notes: delta > 0 ? 'Quick inline restock (+1)' : 'Quick inline dispense (−1)',
                  referenceNo: generateReferenceNo(type),
                },
                asset
              );
            }}
            onBulkImport={async (rows) => {
              if (!isOnline) {
                pushToast('warning', 'Reconnect to import CSV', 'Bulk imports require an active connection.');
                return;
              }
              const count = await bulkImportAssets(rows, actor);
              pushToast('success', `Imported ${count} assets`, 'Initial GRN movements recorded.');
            }}
            onBulkTransfer={async (rows, targetLoc, note) => {
              if (rows.length === 0) return null;
              const refNo = generateReferenceNo('transfer');
              const batchId = `TRF-${createClientId().slice(0, 8).toUpperCase()}`;
              const payloads: MovementPayload[] = rows.map((a) => ({
                assetId: a.id,
                assetTag: a.assetTag,
                assetName: a.name,
                serialNumber: a.serialNumber,
                type: 'transfer',
                quantityDelta: 0,
                newStatus: 'in_transit',
                fromLocationId: a.locationId,
                fromLocationName: a.locationName,
                toLocationId: targetLoc.id,
                toLocationName: targetLoc.name,
                custodianName: '',
                notes: note || `Bulk transfer to ${targetLoc.name}`,
                referenceNo: refNo,
                batchId,
              }));
              return handleCommitBatch(payloads, `Bulk Transfer → ${targetLoc.name}`, targetLoc, 'batch_transfer');
            }}
            onConfirmTransferReceipt={async (asset) => {
              const refNo = generateReferenceNo('return');
              return handleExecuteMovement(
                {
                  assetId: asset.id,
                  assetTag: asset.assetTag,
                  assetName: asset.name,
                  serialNumber: asset.serialNumber,
                  type: 'return',
                  quantityDelta: 0,
                  newStatus: 'available',
                  fromLocationId: asset.locationId,
                  fromLocationName: asset.locationName,
                  toLocationId: asset.locationId,
                  toLocationName: asset.locationName,
                  custodianName: '',
                  notes: 'Transfer shipment received and verified at destination.',
                  referenceNo: refNo,
                },
                asset
              );
            }}
            onUpdateAssetAdmin={async (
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
            ) => {
              await updateAssetAdmin(assetId, updates, actor);
              if (finUpdates) {
                await saveAssetFinancial(assetId, finUpdates, actor.uid);
              }
              pushToast('success', 'Asset updated');
            }}
            onDeleteAssetAdmin={async (id) => {
              await deleteAssetAdmin(id);
              pushToast('info', 'Asset deleted');
            }}
            onSubmitAdjustment={handleSubmitAdjustment}
            onOpenBulkLabels={(ids) => {
              setLabelSelectedIds(ids);
              setView('labels');
            }}
            onOpenSlip={setActiveSlip}
            onJumpToScan={() => setView('scan')}
            onReserveAsset={async (assetId, reservedFor, reservedUntil) => {
              await reserveAsset(assetId, reservedFor, reservedUntil);
              pushToast('success', reservedFor ? `Held for ${reservedFor}` : 'Reservation released');
            }}
            onAttachPhoto={async (assetId, dataUrl) => {
              await attachAssetPhotoEvidence(assetId, dataUrl);
              pushToast('success', 'Photo evidence saved');
            }}
            thresholds={locationThresholds}
            courierClaims={courierClaims}
            vendorRfqs={vendorRfqs}
            distributorCredits={distributorCredits}
            actor={actor}
            onToast={handlePanelToast}
          />
        )}

        {view === 'movements' && (
          <MovementsView
            movements={movements}
            locations={locations}
            assetNames={assetNames}
            isAdmin={isAdmin}
            loading={dataLoading}
            onOpenSlip={setActiveSlip}
          />
        )}

        {view === 'labels' && (
          <LabelsView
            assets={assets}
            locations={locations}
            selectedIds={labelSelectedIds}
            onChangeSelectedIds={setLabelSelectedIds}
          />
        )}

        {view === 'admin' && isAdmin && (
          <AdminPortalView
            assets={assets}
            financials={financials}
            locations={locations}
            requests={requests}
            auditSessions={auditSessions}
            quotes={quotes}
            cashbookEntries={cashbookEntries}
            techSettlements={techSettlements}
            locationThresholds={locationThresholds}
            users={users}
            currentUserUid={user.uid}
            isSeeded={isSeeded}
            onSeedSampleData={async () => {
              const count = await seedDemoInventory(actor);
              setIsSeeded(true);
              pushToast('success', `Loaded ${count} sample IT assets`, '4 locations and initial movements ready.');
            }}
            onReviewRequest={async (req, decision, note) => {
              const refNo = generateReferenceNo(req.requestType === 'retire_asset' ? 'retire' : 'adjustment');
              await reviewAdjustmentRequest(req, assetsMap.get(req.assetId), decision, note, refNo, actor);
              pushToast('success', `Request ${decision}`, req.assetTag);
            }}
            onCreateLocation={async (input: {name: string; code: string; type: LocationType; address: string; lat?: number; lng?: number; minStockDefault?: number}) => {
              await createLocation(input);
              pushToast('success', 'Location added', input.name);
            }}
            onUpdateLocation={async (
              id: string,
              input: {name: string; code: string; type: LocationType; address: string; lat?: number; lng?: number; minStockDefault?: number}
            ) => {
              await updateLocation(id, input);
              pushToast('success', 'Location updated', input.name);
            }}
            onDeleteLocation={async (id: string) => {
              await deleteLocation(id);
              pushToast('info', 'Empty location deleted');
            }}
            onUpdateUserRole={async (targetUser: UserProfile, nextRole: UserRole, nextPreset?: RolePreset) => {
              await updateUserRole(targetUser, nextRole, actor.uid, nextPreset);
              pushToast('success', `Updated role for ${targetUser.displayName}`, nextPreset || nextRole);
            }}
            onUpsertThreshold={async (input) => {
              await upsertLocationThreshold(input, actor.uid);
              pushToast('success', `Saved threshold for ${input.assetTag}`, input.locationName);
            }}
            movements={movements}
            serviceTickets={serviceTickets}
            creditEntries={creditEntries}
            subscriptions={subscriptions}
            taxEntities={taxEntities}
            changeDiffs={changeDiffs}
            pettyCash={pettyCash}
            bandwidthCosts={bandwidthCosts}
            staffAttendance={staffAttendance}
            fiscalSnapshots={fiscalSnapshots}
            actor={actor}
            onToast={handlePanelToast}
          />
        )}
      </main>

      {/* Mobile Fixed Thumb-Zone Bottom Tab Bar */}
      <nav
        aria-label="Primary navigation"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-40 bg-surface/95 backdrop-blur-md border-t border-line pb-safe no-print"
      >
        <div className={`grid h-[64px] items-center ${isAdmin ? 'grid-cols-7' : 'grid-cols-6'}`}>
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = view === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setView(item.id)}
                className={`relative flex flex-col items-center justify-center min-h-[48px] transition-colors ${
                  active ? 'text-accent' : 'text-ink-muted'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span className="text-[9px] font-medium mt-1 leading-none whitespace-nowrap">{item.label}</span>
                {item.badge && item.badge > 0 ? (
                  <span className="absolute top-1.5 right-2 font-mono text-[9px] font-bold text-caution">
                    {item.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </nav>

      {/* Offline Queue Drawer */}
      <OfflineQueueDrawer
        open={queueDrawerOpen}
        onClose={() => setQueueDrawerOpen(false)}
        isOnline={isOnline}
        browserOnline={browserOnline}
        simulatedOffline={simulatedOffline}
        onToggleSimulatedOffline={toggleSimulatedOffline}
        items={offlineQueue.items}
        isSyncing={offlineQueue.isSyncing}
        onSyncNow={handleSyncNow}
        onRemoveItem={offlineQueue.removeItem}
        onClearAll={offlineQueue.clearQueue}
      />

      {/* Global Command Palette */}
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        assets={assets}
        locations={locations}
        isAdmin={isAdmin}
        onNavigate={setView}
        onOpenAssetFilter={applyAssetFilter}
        onOpenCustodians={() => setCustodiansOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
      />

      {/* Keyboard Shortcuts & Tips */}
      <ShortcutsModal
        open={shortcutsOpen}
        onClose={() => setShortcutsOpen(false)}
        isAdmin={isAdmin}
      />

      {/* Custodian Directory */}
      <CustodiansModal
        open={custodiansOpen}
        onClose={() => setCustodiansOpen(false)}
        assets={assets}
        financials={financials}
        isAdmin={isAdmin}
        actorName={actor.displayName}
        onFilterByCustodian={(custodian) => applyAssetFilter({search: custodian, alert: 'none', locationId: 'all'})}
        onOpenSlip={setActiveSlip}
      />

      {/* Printable Handover / GRN Slip Modal */}
      <SlipModal
        slip={activeSlip}
        onClose={() => setActiveSlip(null)}
        onNotify={(title, detail) => pushToast('info', title, detail)}
        onOpenLabel={(id) => {
          setLabelSelectedIds([id]);
          setView('labels');
          setActiveSlip(null);
        }}
      />

      <ToastContainer
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};

export default function App() {
  const warrantyCode =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('warranty')
      : null;

  if (warrantyCode) {
    return (
      <ErrorBoundary>
        <PublicWarrantyView initialCode={warrantyCode} />
      </ErrorBoundary>
    );
  }

  return (
    <ErrorBoundary>
      <AuthProvider>
        <WorkspaceShell />
      </AuthProvider>
    </ErrorBoundary>
  );
}
