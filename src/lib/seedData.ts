import {doc, getDoc, serverTimestamp, writeBatch} from './localdb';
import {db, handleFirestoreError, OperationType} from './firebase';
import {addDaysIso, makeQrPayload} from './format';
import {AssetCategory, AssetCondition, AssetStatus, LocationType, WORKSPACE_ID} from '../types';
import {ActorInfo} from './inventoryService';

interface SeedLocation {
  id: string;
  name: string;
  code: string;
  type: LocationType;
  address: string;
}

interface SeedAsset {
  id: string;
  assetTag: string;
  name: string;
  category: AssetCategory;
  manufacturer: string;
  model: string;
  serialNumber: string;
  isSerialized: boolean;
  quantity: number;
  status: AssetStatus;
  locationId: string;
  assignedTo: string;
  condition: AssetCondition;
  warrantyEnd: string;
  expectedReturnDate?: string;
  minStock?: number;
  notes: string;
  unitCost: number;
  vendor: string;
  poNumber: string;
}

const SEED_LOCATIONS: SeedLocation[] = [
  {id: 'loc-hq-depot', name: 'HQ IT Depot', code: 'HQ-DEPOT', type: 'warehouse', address: 'Floor 1, North Wing Receiving Bay'},
  {id: 'loc-eng-lab', name: 'Engineering Lab', code: 'ENG-LAB', type: 'lab', address: 'Building B, Room 204'},
  {id: 'loc-mdf-closet', name: 'MDF Server Closet', code: 'MDF-01', type: 'closet', address: 'Building A, Core Rack Room'},
  {id: 'loc-field-ops', name: 'Remote Field Kit', code: 'FLD-OPS', type: 'remote', address: 'Distributed Support Engineers'},
];

const SEED_ASSETS: SeedAsset[] = [
  {
    id: 'ast-mbp-0041',
    assetTag: 'IT-LPT-0041',
    name: 'MacBook Pro 14" M3 Pro',
    category: 'laptop',
    manufacturer: 'Apple',
    model: 'A2992 (36GB / 1TB)',
    serialNumber: 'C02YM4K8MD6R',
    isSerialized: true,
    quantity: 1,
    status: 'available',
    locationId: 'loc-hq-depot',
    assignedTo: '',
    condition: 'new',
    warrantyEnd: '2028-04-15',
    notes: 'Staged with MDM profile and spare 96W MagSafe brick.',
    unitCost: 2399,
    vendor: 'Apple Enterprise Direct',
    poNumber: 'PO-2026-0118',
  },
  {
    id: 'ast-mbp-0042',
    assetTag: 'IT-LPT-0042',
    name: 'ThinkPad X1 Carbon Gen 12',
    category: 'laptop',
    manufacturer: 'Lenovo',
    model: '21KC003AUS',
    serialNumber: 'PF4X92Q1',
    isSerialized: true,
    quantity: 1,
    status: 'assigned',
    locationId: 'loc-field-ops',
    assignedTo: 'Maya Lin · Platform Ops',
    condition: 'good',
    warrantyEnd: '2027-09-30',
    expectedReturnDate: addDaysIso(-2),
    notes: 'Loaner issued for offsite migration; privacy filter included.',
    unitCost: 1849,
    vendor: 'CDW Commercial',
    poNumber: 'PO-2026-0094',
  },
  {
    id: 'ast-mon-0108',
    assetTag: 'IT-MON-0108',
    name: 'Dell UltraSharp 27" 4K',
    category: 'monitor',
    manufacturer: 'Dell',
    model: 'U2723QE',
    serialNumber: 'CN0V3M9742',
    isSerialized: true,
    quantity: 1,
    status: 'available',
    locationId: 'loc-hq-depot',
    assignedTo: '',
    condition: 'good',
    warrantyEnd: '2027-11-20',
    notes: 'Calibrated IPS Black panel; DisplayPort cable boxed.',
    unitCost: 589,
    vendor: 'Dell Business',
    poNumber: 'PO-2026-0122',
  },
  {
    id: 'ast-net-0201',
    assetTag: 'IT-NET-0201',
    name: 'UniFi Pro Max 24 PoE Switch',
    category: 'network',
    manufacturer: 'Ubiquiti',
    model: 'USW-Pro-Max-24-PoE',
    serialNumber: '70A741B82C11',
    isSerialized: true,
    quantity: 1,
    status: 'assigned',
    locationId: 'loc-mdf-closet',
    assignedTo: 'Rack A2 · Unit 14',
    condition: 'good',
    warrantyEnd: '2027-01-12',
    notes: 'Core VLAN trunk for Floor 2 engineering benches.',
    unitCost: 799,
    vendor: 'Ingram Micro',
    poNumber: 'PO-2025-0884',
  },
  {
    id: 'ast-net-0204',
    assetTag: 'IT-NET-0204',
    name: 'Meraki MR46 Wi-Fi 6 AP',
    category: 'network',
    manufacturer: 'Cisco Meraki',
    model: 'MR46-HW',
    serialNumber: 'Q2KD-8892-PL1A',
    isSerialized: true,
    quantity: 1,
    status: 'maintenance',
    locationId: 'loc-eng-lab',
    assignedTo: 'Bench Repair Queue',
    condition: 'fair',
    warrantyEnd: '2026-12-31',
    notes: 'Intermittent PoE+ renegotiation on port eth0.',
    unitCost: 1120,
    vendor: 'Insight IT',
    poNumber: 'PO-2025-0741',
  },
  {
    id: 'ast-per-0312',
    assetTag: 'IT-PER-0312',
    name: 'CalDigit TS4 Thunderbolt Dock',
    category: 'peripheral',
    manufacturer: 'CalDigit',
    model: 'TS4-US',
    serialNumber: 'CDTS4009812',
    isSerialized: true,
    quantity: 1,
    status: 'in_transit',
    locationId: 'loc-eng-lab',
    assignedTo: 'Transfer to HQ Depot',
    condition: 'good',
    warrantyEnd: '2027-06-01',
    notes: 'Dispatched with 0.8m TB4 cable.',
    unitCost: 399,
    vendor: 'B&H Enterprise',
    poNumber: 'PO-2026-0062',
  },
  {
    id: 'ast-tol-0405',
    assetTag: 'IT-TOL-0405',
    name: 'Zebra DS2278 Cordless Scanner',
    category: 'tool',
    manufacturer: 'Zebra',
    model: 'DS2278-SR',
    serialNumber: '221950140087',
    isSerialized: true,
    quantity: 1,
    status: 'available',
    locationId: 'loc-hq-depot',
    assignedTo: '',
    condition: 'good',
    warrantyEnd: '2028-02-14',
    notes: 'Receiving bay cradle charger included.',
    unitCost: 315,
    vendor: 'Zebra Partner',
    poNumber: 'PO-2026-0101',
  },
  {
    id: 'ast-tol-0409',
    assetTag: 'IT-TOL-0409',
    name: 'Fluke LinkIQ Cable Tester',
    category: 'tool',
    manufacturer: 'Fluke Networks',
    model: 'LIQ-100',
    serialNumber: 'FLK9044128',
    isSerialized: true,
    quantity: 1,
    status: 'missing',
    locationId: 'loc-mdf-closet',
    assignedTo: 'Last seen Floor 3',
    condition: 'good',
    warrantyEnd: '2027-08-19',
    notes: 'Flagged during November closet sweep.',
    unitCost: 2150,
    vendor: 'Newark Electronics',
    poNumber: 'PO-2025-0519',
  },
  {
    id: 'ast-acc-0510',
    assetTag: 'IT-ACC-0510',
    name: 'Cat6A Patch Cables (2m Grey)',
    category: 'accessory',
    manufacturer: 'Monoprice',
    model: 'SlimRun Cat6A',
    serialNumber: 'LOT-2604-C6A',
    isSerialized: false,
    quantity: 48,
    status: 'available',
    locationId: 'loc-hq-depot',
    assignedTo: '',
    condition: 'new',
    warrantyEnd: '',
    minStock: 20,
    notes: 'Bin A-03 bulk replenishment stock.',
    unitCost: 6.5,
    vendor: 'Monoprice Business',
    poNumber: 'PO-2026-0130',
  },
  {
    id: 'ast-acc-0514',
    assetTag: 'IT-ACC-0514',
    name: 'USB-C 100W Power Adapters',
    category: 'accessory',
    manufacturer: 'Anker',
    model: 'A2343 GaN',
    serialNumber: 'LOT-2602-PWR',
    isSerialized: false,
    quantity: 14,
    status: 'available',
    locationId: 'loc-eng-lab',
    assignedTo: '',
    condition: 'new',
    warrantyEnd: '2027-10-10',
    minStock: 15,
    notes: 'Spare travel adapters stocked in Lab Drawer 2.',
    unitCost: 54,
    vendor: 'Anker Direct',
    poNumber: 'PO-2026-0089',
  },
];

export async function checkSeedStatus(): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'meta', 'seed'));
    return snap.exists() && snap.data()?.seeded === true;
  } catch {
    return false;
  }
}

export async function seedDemoInventory(actor: ActorInfo): Promise<number> {
  if (!actor.isAdmin) {
    throw new Error('Only administrators can load sample inventory.');
  }
  const locMap = new Map(SEED_LOCATIONS.map((l) => [l.id, l]));
  try {
    const batch = writeBatch(db);
    for (const loc of SEED_LOCATIONS) {
      batch.set(doc(db, 'locations', loc.id), {
        name: loc.name,
        code: loc.code,
        type: loc.type,
        address: loc.address,
        workspaceId: WORKSPACE_ID,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    for (const asset of SEED_ASSETS) {
      const loc = locMap.get(asset.locationId)!;
      batch.set(doc(db, 'assets', asset.id), {
        assetTag: asset.assetTag,
        qrPayload: makeQrPayload(asset.assetTag),
        name: asset.name,
        category: asset.category,
        manufacturer: asset.manufacturer,
        model: asset.model,
        serialNumber: asset.serialNumber,
        isSerialized: asset.isSerialized,
        quantity: asset.quantity,
        status: asset.status,
        locationId: loc.id,
        locationName: loc.name,
        assignedTo: asset.assignedTo,
        condition: asset.condition,
        warrantyEnd: asset.warrantyEnd,
        expectedReturnDate: asset.expectedReturnDate || '',
        ...(typeof asset.minStock === 'number' ? {minStock: asset.minStock} : {}),
        notes: asset.notes,
        workspaceId: WORKSPACE_ID,
        createdBy: actor.uid,
        lastMovementAt: serverTimestamp(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'asset_financials', asset.id), {
        assetId: asset.id,
        unitCost: asset.unitCost,
        currency: 'USD',
        vendor: asset.vendor,
        poNumber: asset.poNumber,
        purchaseDate: '2026-03-14',
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });

      batch.set(doc(db, 'movements', `mov-seed-${asset.id}`), {
        assetId: asset.id,
        assetTag: asset.assetTag,
        type: asset.status === 'assigned' ? 'issue' : 'grn',
        quantityDelta: asset.quantity,
        fromLocationId: asset.status === 'assigned' ? 'loc-hq-depot' : '',
        fromLocationName: asset.status === 'assigned' ? 'HQ IT Depot' : 'Vendor Receiving',
        toLocationId: loc.id,
        toLocationName: loc.name,
        custodianName: asset.assignedTo,
        referenceNo: asset.status === 'assigned' ? `ISS-2026-${asset.assetTag.slice(-4)}` : `GRN-2026-${asset.assetTag.slice(-4)}`,
        serialNumber: asset.serialNumber,
        notes: asset.status === 'assigned' ? 'Initial deployment handover.' : 'Initial receiving stock intake.',
        batchId: 'SEED-INITIAL',
        workspaceId: WORKSPACE_ID,
        actorUid: actor.uid,
        actorName: actor.displayName || actor.email,
        createdAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'meta', 'seed'), {
      seeded: true,
      seededBy: actor.uid,
      seededAt: serverTimestamp(),
    });

    await batch.commit();
    return SEED_ASSETS.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'meta/seed');
  }
}

export const SIMULATOR_PRESET_TAGS = [
  {tag: 'IT-LPT-0041', label: 'MacBook Pro 14"', sub: 'Available'},
  {tag: 'IT-LPT-0042', label: 'ThinkPad X1 Carbon', sub: 'Assigned'},
  {tag: 'IT-MON-0108', label: 'Dell UltraSharp 27"', sub: 'Available'},
  {tag: 'IT-NET-0204', label: 'Meraki MR46 AP', sub: 'Maintenance'},
  {tag: 'IT-TOL-0409', label: 'Fluke LinkIQ Tester', sub: 'Missing'},
  {tag: 'IT-ACC-0510', label: 'Cat6A Patch Cables', sub: 'Qty 48'},
];
