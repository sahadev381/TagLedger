import {deleteDoc, doc, serverTimestamp, setDoc, updateDoc} from './localdb';
import {db, handleFirestoreError, OperationType} from './firebase';
import {createClientId, sanitizeText} from './format';
import {
  ActorInfo,
  AttendanceStatus,
  CurrencyCode,
  CustomerSpecType,
  DistributorClaimType,
  DistributorCreditStatus,
  PettyCashCategory,
  PoleLeaseStatus,
  WORKSPACE_ID,
} from '../types';

// --- Asset Batch 4 Helpers (#5, #6, #7, #16, #19, #20) ---

export async function updateAssetFirmware(
  assetId: string,
  firmwareVersion: string,
  hwRevision: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      firmwareVersion: sanitizeText(firmwareVersion, 40),
      hwRevision: sanitizeText(hwRevision, 32),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function updateAssetToolCalibration(
  assetId: string,
  arcCount: number,
  calibrationDueDate: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      arcCount: Math.max(0, Math.min(1000000, Math.round(arcCount))),
      calibrationDueDate: sanitizeText(calibrationDueDate, 20),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function updateAssetChurnFlag(
  assetId: string,
  disconnectedAtIso: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      disconnectedAtIso: sanitizeText(disconnectedAtIso, 40),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function updateAssetQuarantine(
  assetId: string,
  quarantined: boolean,
  quarantineReason: string
): Promise<void> {
  try {
    await updateDoc(doc(db, 'assets', assetId), {
      quarantined,
      quarantineReason: quarantined ? sanitizeText(quarantineReason, 200) : '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function updateAssetSupplyMeta(
  assetId: string,
  updates: {
    leadTimeDays?: number;
    hsCode?: string;
    dutyPct?: number;
    unitsPerCarton?: number;
  }
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {updatedAt: serverTimestamp()};
    if (typeof updates.leadTimeDays === 'number') {
      payload.leadTimeDays = Math.max(0, Math.min(365, Math.round(updates.leadTimeDays)));
    }
    if (typeof updates.hsCode === 'string') {
      payload.hsCode = sanitizeText(updates.hsCode, 32);
    }
    if (typeof updates.dutyPct === 'number') {
      payload.dutyPct = Math.max(0, Math.min(200, updates.dutyPct));
    }
    if (typeof updates.unitsPerCarton === 'number') {
      payload.unitsPerCarton = Math.max(1, Math.min(10000, Math.round(updates.unitsPerCarton)));
    }
    await updateDoc(doc(db, 'assets', assetId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `assets/${assetId}`);
  }
}

export async function assignTicketToken(ticketId: string, tokenNo: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'service_tickets', ticketId), {
      tokenNo: sanitizeText(tokenNo, 24),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `service_tickets/${ticketId}`);
  }
}

// --- #1 Pole-to-Pole Lease & Electricity Rent ---

export async function createPoleLease(
  input: {
    zoneName: string;
    authority: string;
    poleCount: number;
    annualRent: number;
    currency: CurrencyCode;
    dueDate: string;
    status: PoleLeaseStatus;
    feederRoute: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'pole_leases', id), {
      zoneName: sanitizeText(input.zoneName, 100),
      authority: sanitizeText(input.authority, 100),
      poleCount: Math.max(0, Math.min(100000, Math.round(input.poleCount))),
      annualRent: Math.max(0, Math.min(100000000, input.annualRent)),
      currency: input.currency,
      dueDate: sanitizeText(input.dueDate, 20),
      status: input.status,
      feederRoute: sanitizeText(input.feederRoute, 120),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `pole_leases/${id}`);
  }
}

export async function updatePoleLeaseStatus(id: string, status: PoleLeaseStatus): Promise<void> {
  try {
    await updateDoc(doc(db, 'pole_leases', id), {status, updatedAt: serverTimestamp()});
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `pole_leases/${id}`);
  }
}

export async function deletePoleLease(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'pole_leases', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `pole_leases/${id}`);
  }
}

// --- #2 Tower Structural & Guy-Wire Inspections ---

export async function createTowerInspection(
  input: {
    towerName: string;
    inspectedDate: string;
    inspector: string;
    mastTiltOk: boolean;
    guyWireOk: boolean;
    earthResistanceOhm: number;
    lightningArrestorOk: boolean;
    nextDueDate: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'tower_inspections', id), {
      towerName: sanitizeText(input.towerName, 100),
      inspectedDate: sanitizeText(input.inspectedDate, 20),
      inspector: sanitizeText(input.inspector, 80),
      mastTiltOk: input.mastTiltOk,
      guyWireOk: input.guyWireOk,
      earthResistanceOhm: Math.max(0, Math.min(1000, input.earthResistanceOhm)),
      lightningArrestorOk: input.lightningArrestorOk,
      nextDueDate: sanitizeText(input.nextDueDate, 20),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tower_inspections/${id}`);
  }
}

export async function deleteTowerInspection(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'tower_inspections', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `tower_inspections/${id}`);
  }
}

// --- #3 UPS & Battery Runtime / Swap Logs ---

export async function createUpsRuntimeLog(
  input: {
    popName: string;
    batteryBankLabel: string;
    logDate: string;
    outageMinutes: number;
    actualBackupMinutes: number;
    voltageEnd: number;
    needsSwap: boolean;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'ups_runtime_logs', id), {
      popName: sanitizeText(input.popName, 80),
      batteryBankLabel: sanitizeText(input.batteryBankLabel, 80),
      logDate: sanitizeText(input.logDate, 20),
      outageMinutes: Math.max(0, Math.min(10080, input.outageMinutes)),
      actualBackupMinutes: Math.max(0, Math.min(10080, input.actualBackupMinutes)),
      voltageEnd: Math.max(0, Math.min(500, input.voltageEnd)),
      needsSwap: input.needsSwap,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `ups_runtime_logs/${id}`);
  }
}

export async function deleteUpsRuntimeLog(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'ups_runtime_logs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `ups_runtime_logs/${id}`);
  }
}

// --- #4 Fiber Drum Offcut & Remnant Pool ---

export async function createFiberRemnant(
  input: {
    coilCode: string;
    sourceDrumTag: string;
    cableType: string;
    metersLeft: number;
    locationName: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'fiber_remnants', id), {
      coilCode: sanitizeText(input.coilCode.toUpperCase(), 32),
      sourceDrumTag: sanitizeText(input.sourceDrumTag.toUpperCase(), 32),
      cableType: sanitizeText(input.cableType, 64),
      metersLeft: Math.max(0, Math.min(10000, input.metersLeft)),
      locationName: sanitizeText(input.locationName, 80),
      status: 'available',
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `fiber_remnants/${id}`);
  }
}

export async function markFiberRemnantUsed(id: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'fiber_remnants', id), {
      metersLeft: 0,
      status: 'used',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `fiber_remnants/${id}`);
  }
}

export async function deleteFiberRemnant(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'fiber_remnants', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `fiber_remnants/${id}`);
  }
}

// --- #8 Customer PC / CCTV Spec Vault ---

export async function createCustomerSpec(
  input: {
    customerName: string;
    customerPhone: string;
    systemType: CustomerSpecType;
    specSummary: string;
    upgradeHint: string;
    assetTags: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'customer_specs', id), {
      customerName: sanitizeText(input.customerName, 100),
      customerPhone: sanitizeText(input.customerPhone, 32),
      systemType: input.systemType,
      specSummary: sanitizeText(input.specSummary, 600),
      upgradeHint: sanitizeText(input.upgradeHint, 200),
      assetTags: sanitizeText(input.assetTags, 200),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `customer_specs/${id}`);
  }
}

export async function deleteCustomerSpec(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'customer_specs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `customer_specs/${id}`);
  }
}

// --- #10 Cashier Shift Handover & Opening Float (Admin) ---

export async function createCashierShift(
  input: {
    shiftDate: string;
    cashierName: string;
    openingFloat: number;
    cashDropsToSafe: number;
    expectedCloseCash: number;
    countedCloseCash: number;
    currency: CurrencyCode;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  const variance = Math.round((input.countedCloseCash - input.expectedCloseCash) * 100) / 100;
  try {
    await setDoc(doc(db, 'cashier_shifts', id), {
      shiftDate: sanitizeText(input.shiftDate, 20),
      cashierName: sanitizeText(input.cashierName, 80),
      openingFloat: Math.max(0, input.openingFloat),
      cashDropsToSafe: Math.max(0, input.cashDropsToSafe),
      expectedCloseCash: Math.max(0, input.expectedCloseCash),
      countedCloseCash: Math.max(0, input.countedCloseCash),
      variance,
      currency: input.currency,
      status: 'closed',
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cashier_shifts/${id}`);
  }
}

export async function deleteCashierShift(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cashier_shifts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `cashier_shifts/${id}`);
  }
}

// --- #14 Loyalty Points & Referral Credit Tracker ---

export async function createLoyaltyAccount(
  input: {
    customerName: string;
    customerPhone: string;
    subscriberId: string;
    pointsBalance: number;
    referralCount: number;
    creditValue: number;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'loyalty_accounts', id), {
      customerName: sanitizeText(input.customerName, 100),
      customerPhone: sanitizeText(input.customerPhone, 32),
      subscriberId: sanitizeText(input.subscriberId, 48),
      pointsBalance: Math.max(0, Math.round(input.pointsBalance)),
      referralCount: Math.max(0, Math.round(input.referralCount)),
      creditValue: Math.max(0, input.creditValue),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `loyalty_accounts/${id}`);
  }
}

export async function adjustLoyaltyPoints(
  id: string,
  pointsBalance: number,
  referralCount: number,
  creditValue: number
): Promise<void> {
  try {
    await updateDoc(doc(db, 'loyalty_accounts', id), {
      pointsBalance: Math.max(0, Math.round(pointsBalance)),
      referralCount: Math.max(0, Math.round(referralCount)),
      creditValue: Math.max(0, creditValue),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `loyalty_accounts/${id}`);
  }
}

export async function deleteLoyaltyAccount(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'loyalty_accounts', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `loyalty_accounts/${id}`);
  }
}

// --- #17 Distributor Credit-Note & DOA Tracker (Admin) ---

export async function createDistributorCredit(
  input: {
    creditNo: string;
    vendorName: string;
    claimType: DistributorClaimType;
    assetTag: string;
    amount: number;
    currency: CurrencyCode;
    filedDate: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'distributor_credits', id), {
      creditNo: sanitizeText(input.creditNo.toUpperCase(), 32),
      vendorName: sanitizeText(input.vendorName, 100),
      claimType: input.claimType,
      assetTag: sanitizeText(input.assetTag.toUpperCase(), 32),
      amount: Math.max(0, input.amount),
      currency: input.currency,
      filedDate: sanitizeText(input.filedDate, 20),
      status: 'pending',
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `distributor_credits/${id}`);
  }
}

export async function updateDistributorCreditStatus(
  id: string,
  status: DistributorCreditStatus
): Promise<void> {
  try {
    await updateDoc(doc(db, 'distributor_credits', id), {
      status,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `distributor_credits/${id}`);
  }
}

export async function deleteDistributorCredit(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'distributor_credits', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `distributor_credits/${id}`);
  }
}

// --- #21 Petty Cash & Field Fuel / Allowance Vouchers (Admin) ---

export async function createPettyCashVoucher(
  input: {
    voucherNo: string;
    voucherDate: string;
    staffName: string;
    category: PettyCashCategory;
    amount: number;
    currency: CurrencyCode;
    photoEvidenceUrl?: string;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'petty_cash', id), {
      voucherNo: sanitizeText(input.voucherNo.toUpperCase(), 32),
      voucherDate: sanitizeText(input.voucherDate, 20),
      staffName: sanitizeText(input.staffName, 80),
      category: input.category,
      amount: Math.max(0, input.amount),
      currency: input.currency,
      ...(input.photoEvidenceUrl ? {photoEvidenceUrl: input.photoEvidenceUrl} : {}),
      approved: true,
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `petty_cash/${id}`);
  }
}

export async function deletePettyCashVoucher(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'petty_cash', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `petty_cash/${id}`);
  }
}

// --- #22 ISP Bandwidth / Upstream Peering Cost Allocation (Admin) ---

export async function createBandwidthCost(
  input: {
    billingMonth: string;
    providerName: string;
    capacityMbps: number;
    monthlyCost: number;
    currency: CurrencyCode;
    popName: string;
    subscriberCount: number;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'bandwidth_costs', id), {
      billingMonth: sanitizeText(input.billingMonth, 20),
      providerName: sanitizeText(input.providerName, 100),
      capacityMbps: Math.max(0, input.capacityMbps),
      monthlyCost: Math.max(0, input.monthlyCost),
      currency: input.currency,
      popName: sanitizeText(input.popName, 80),
      subscriberCount: Math.max(0, Math.round(input.subscriberCount)),
      notes: sanitizeText(input.notes, 300),
      workspaceId: WORKSPACE_ID,
      createdBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `bandwidth_costs/${id}`);
  }
}

export async function deleteBandwidthCost(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'bandwidth_costs', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `bandwidth_costs/${id}`);
  }
}

// --- #23 Staff Attendance & Field Dispatch Check-In ---

export async function createStaffAttendance(
  input: {
    staffName: string;
    shiftDate: string;
    checkInTime: string;
    vanLocationName: string;
    routeZone: string;
    status: AttendanceStatus;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'staff_attendance', id), {
      staffName: sanitizeText(input.staffName, 80),
      shiftDate: sanitizeText(input.shiftDate, 20),
      checkInTime: sanitizeText(input.checkInTime, 20),
      vanLocationName: sanitizeText(input.vanLocationName, 80),
      routeZone: sanitizeText(input.routeZone, 80),
      status: input.status,
      notes: sanitizeText(input.notes, 240),
      workspaceId: WORKSPACE_ID,
      actorUid: actor.uid,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `staff_attendance/${id}`);
  }
}

export async function deleteStaffAttendance(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'staff_attendance', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `staff_attendance/${id}`);
  }
}

// --- #24 Fiscal-Year Stock Valuation Freeze Snapshot (Admin, Immutable) ---

export async function createFiscalSnapshot(
  input: {
    fiscalLabel: string;
    periodStart: string;
    periodEnd: string;
    totalSkus: number;
    totalUnits: number;
    totalValuation: number;
    currency: CurrencyCode;
    notes: string;
  },
  actor: ActorInfo
): Promise<void> {
  const id = createClientId();
  try {
    await setDoc(doc(db, 'fiscal_snapshots', id), {
      fiscalLabel: sanitizeText(input.fiscalLabel, 64),
      periodStart: sanitizeText(input.periodStart, 20),
      periodEnd: sanitizeText(input.periodEnd, 20),
      totalSkus: Math.max(0, Math.round(input.totalSkus)),
      totalUnits: Math.max(0, Math.round(input.totalUnits)),
      totalValuation: Math.max(0, input.totalValuation),
      currency: input.currency,
      notes: sanitizeText(input.notes, 400),
      actorUid: actor.uid,
      actorName: sanitizeText(actor.displayName, 100),
      workspaceId: WORKSPACE_ID,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `fiscal_snapshots/${id}`);
  }
}
