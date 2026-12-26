import React, {useMemo, useState} from 'react';
import {AlertCircle, CheckCircle2, Download, Upload} from 'lucide-react';
import {
  downloadCsv,
  generateReferenceNo,
  makeQrPayload,
  normalizeAssetTag,
  parseCsv,
} from '../lib/format';
import {
  AssetCategory,
  AssetCondition,
  AssetRecord,
  CurrencyCode,
  LocationRecord,
  RegisterAssetPayload,
} from '../types';
import {ModalShell} from './UI';

interface CsvImportModalProps {
  existingAssets: AssetRecord[];
  locations: LocationRecord[];
  isAdmin: boolean;
  onClose: () => void;
  onImport: (rows: RegisterAssetPayload[]) => Promise<void>;
}

const VALID_CATEGORIES = new Set<AssetCategory>([
  'laptop',
  'monitor',
  'network',
  'cpe',
  'fiber',
  'ups',
  'peripheral',
  'accessory',
  'tool',
  'other',
]);

const VALID_CONDITIONS = new Set<AssetCondition>(['new', 'good', 'fair', 'damaged']);
const VALID_CURRENCIES = new Set<CurrencyCode>(['NPR', 'USD', 'EUR', 'GBP', 'SGD', 'INR']);

export const CsvImportModal: React.FC<CsvImportModalProps> = ({
  existingAssets,
  locations,
  isAdmin,
  onClose,
  onImport,
}) => {
  const [rawText, setRawText] = useState('');
  const [importing, setImporting] = useState(false);

  const locByCode = useMemo(() => {
    const map = new Map<string, LocationRecord>();
    for (const loc of locations) {
      map.set(loc.code.toUpperCase(), loc);
      map.set(loc.name.toUpperCase(), loc);
    }
    return map;
  }, [locations]);

  const existingTags = useMemo(
    () => new Set(existingAssets.map((a) => a.assetTag.toUpperCase())),
    [existingAssets]
  );

  const parsedPreview = useMemo(() => {
    if (!rawText.trim()) return [];
    const matrix = parseCsv(rawText);
    if (matrix.length < 2) return [];
    const headers = matrix[0].map((h) => h.trim().toLowerCase().replace(/[^a-z0-9]/g, ''));
    const idx = (...keys: string[]) => {
      for (const k of keys) {
        const i = headers.indexOf(k);
        if (i !== -1) return i;
      }
      return -1;
    };

    const refNo = generateReferenceNo('grn');
    const seenTags = new Set<string>();

    return matrix.slice(1, 101).map((cols, rowIndex) => {
      const get = (...keys: string[]) => {
        const i = idx(...keys);
        return i >= 0 ? (cols[i] || '').trim() : '';
      };
      const tag = normalizeAssetTag(get('assettag', 'tag', 'sku'));
      const name = get('name', 'itemname', 'title');
      const rawCat = get('category', 'type').toLowerCase() as AssetCategory;
      const category: AssetCategory = VALID_CATEGORIES.has(rawCat) ? rawCat : 'other';
      const rawCond = get('condition').toLowerCase() as AssetCondition;
      const condition: AssetCondition = VALID_CONDITIONS.has(rawCond) ? rawCond : 'new';
      const locKey = get('locationcode', 'location', 'site').toUpperCase();
      const loc = locByCode.get(locKey) || (locKey === '' ? locations[0] : undefined);
      const isSerStr = get('isserialized', 'serialized').toLowerCase();
      const isSerialized = isSerStr ? !['false', '0', 'no'].includes(isSerStr) : true;
      const qty = Math.max(1, Math.min(100000, Math.round(Number(get('quantity', 'qty')) || 1)));
      const minStockRaw = get('minstock', 'reorderpoint', 'min');
      const minStock = minStockRaw !== '' && !Number.isNaN(Number(minStockRaw))
        ? Math.max(0, Math.round(Number(minStockRaw)))
        : undefined;
      const unitCostRaw = get('unitcost', 'cost', 'price');
      const unitCost = isAdmin && unitCostRaw !== '' && !Number.isNaN(Number(unitCostRaw))
        ? Math.max(0, Number(unitCostRaw))
        : undefined;
      const rawCur = get('currency').toUpperCase() as CurrencyCode;
      const currency: CurrencyCode = VALID_CURRENCIES.has(rawCur) ? rawCur : 'USD';

      const errors: string[] = [];
      if (!tag || tag.length < 2) errors.push('Invalid tag');
      if (!name) errors.push('Missing name');
      if (!loc) errors.push(`Unknown location "${locKey}"`);
      if (tag && existingTags.has(tag)) errors.push('Tag already exists');
      if (tag && seenTags.has(tag)) errors.push('Duplicate in CSV');
      if (tag) seenTags.add(tag);

      const payload: RegisterAssetPayload | null =
        errors.length === 0 && loc
          ? {
              assetTag: tag,
              qrPayload: makeQrPayload(tag),
              name,
              category,
              manufacturer: get('manufacturer', 'mfg', 'brand'),
              model: get('model'),
              serialNumber: get('serialnumber', 'serial', 'sn'),
              isSerialized,
              quantity: isSerialized ? 1 : qty,
              ...(typeof minStock === 'number' && !isSerialized ? {minStock} : {}),
              locationId: loc.id,
              locationName: loc.name,
              condition,
              warrantyEnd: get('warrantyend', 'warranty'),
              notes: get('notes'),
              referenceNo: refNo,
              ...(typeof unitCost === 'number'
                ? {unitCost, currency, vendor: get('vendor'), poNumber: get('ponumber', 'po')}
                : {}),
            }
          : null;

      return {rowNum: rowIndex + 2, tag: tag || '—', name: name || '—', location: loc?.code || locKey || '—', errors, payload};
    });
  }, [rawText, locByCode, locations, existingTags, isAdmin]);

  const validRows = parsedPreview.filter((r) => r.payload !== null).map((r) => r.payload!);
  const invalidCount = parsedPreview.length - validRows.length;

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setRawText(text);
  };

  const handleDownloadTemplate = () => {
    const defaultCode = locations[0]?.code || 'HQ-DEPOT';
    downloadCsv(
      'tagledger-import-template.csv',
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
        'locationCode',
        'condition',
        'warrantyEnd',
        'notes',
        ...(isAdmin ? ['unitCost', 'currency', 'vendor', 'poNumber'] : []),
      ],
      [
        [
          'IT-LPT-0190',
          'MacBook Air 15" M3',
          'laptop',
          'Apple',
          'A3114 (16GB / 512GB)',
          'C02IMP9910',
          'true',
          1,
          '',
          defaultCode,
          'new',
          '2028-06-01',
          'Bulk intake batch',
          ...(isAdmin ? [1499, 'USD', 'Apple Enterprise', 'PO-2026-0210'] : []),
        ],
        [
          'IT-ACC-0690',
          'DisplayPort 1.4 Cables (2m)',
          'accessory',
          'Cable Matters',
          'DP-2M',
          'LOT-2609-DP',
          'false',
          25,
          10,
          defaultCode,
          'new',
          '',
          'Bin B-04',
          ...(isAdmin ? [12.5, 'USD', 'CDW', 'PO-2026-0211'] : []),
        ],
      ]
    );
  };

  return (
    <ModalShell
      title="Bulk CSV Asset Import"
      subtitle="Upload or paste up to 100 IT assets with instant row validation"
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="inline-flex items-center gap-2 px-3.5 py-2 min-h-[40px] text-xs font-medium border border-line bg-surface-subtle hover:bg-line/50 rounded-lg text-ink cursor-pointer">
            <Upload className="w-3.5 h-3.5" />
            Choose .CSV File
            <input type="file" accept=".csv,text/csv" onChange={(e) => void handleFile(e)} className="hidden" />
          </label>
          <button
            type="button"
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[40px] text-xs font-medium text-accent hover:bg-accent/5 rounded-lg"
          >
            <Download className="w-3.5 h-3.5" />
            Download Sample Template
          </button>
        </div>

        <textarea
          value={rawText}
          onChange={(e) => setRawText(e.target.value)}
          rows={5}
          placeholder="Or paste CSV rows including the header line (assetTag,name,category,locationCode,…)"
          className="w-full p-3 text-xs font-mono bg-surface-subtle border border-line rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-accent/30"
        />

        {parsedPreview.length > 0 && (
          <div className="border border-line rounded-lg overflow-hidden">
            <div className="px-3.5 py-2 bg-surface-subtle border-b border-line flex items-center justify-between text-xs">
              <span className="font-medium text-ink tabular-nums">
                Preview ({parsedPreview.length} rows)
              </span>
              <span className="tabular-nums">
                <span className="text-nominal font-medium">{validRows.length} valid</span>
                {invalidCount > 0 && (
                  <>
                    <span className="text-ink-subtle mx-1.5">·</span>
                    <span className="text-alert font-medium">{invalidCount} skipped</span>
                  </>
                )}
              </span>
            </div>
            <div className="max-h-56 overflow-y-auto overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <tbody className="divide-y divide-line">
                  {parsedPreview.map((r) => (
                    <tr key={r.rowNum}>
                      <td className="py-2 pl-3 pr-2 font-mono text-ink-subtle w-10">#{r.rowNum}</td>
                      <td className="py-2 px-2 font-mono font-semibold text-ink whitespace-nowrap">{r.tag}</td>
                      <td className="py-2 px-2 text-ink truncate max-w-[180px]">{r.name}</td>
                      <td className="py-2 px-2 font-mono text-ink-muted">{r.location}</td>
                      <td className="py-2 pl-2 pr-3 text-right whitespace-nowrap">
                        {r.errors.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-nominal font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Ready
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-alert font-medium">
                            <AlertCircle className="w-3.5 h-3.5" /> {r.errors.join(', ')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 text-sm font-medium border border-line rounded-lg text-ink-muted hover:text-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={validRows.length === 0 || importing}
            onClick={async () => {
              setImporting(true);
              try {
                await onImport(validRows);
                onClose();
              } finally {
                setImporting(false);
              }
            }}
            className="min-h-[42px] px-5 text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45"
          >
            {importing ? 'Importing…' : `Import ${validRows.length} Assets`}
          </button>
        </div>
      </div>
    </ModalShell>
  );
};
