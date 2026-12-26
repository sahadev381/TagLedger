import React, {useMemo, useState} from 'react';
import {Check, Languages, MapPin, Package, Printer, QrCode, Search} from 'lucide-react';
import {AssetCategory, AssetRecord, CATEGORY_LABELS, LOCATION_TYPE_LABELS, LocationRecord} from '../types';
import {EmptyState, QRCodeCanvas} from './UI';

type LabelMode = 'assets' | 'locations';
type LabelPreset = 'thermal_50x30' | 'thermal_4x2' | 'sheet_grid';

interface LabelsViewProps {
  assets: AssetRecord[];
  locations: LocationRecord[];
  selectedIds: string[];
  onChangeSelectedIds: (ids: string[]) => void;
}

export const LabelsView: React.FC<LabelsViewProps> = ({
  assets,
  locations,
  selectedIds,
  onChangeSelectedIds,
}) => {
  const [mode, setMode] = useState<LabelMode>('assets');
  const [preset, setPreset] = useState<LabelPreset>('thermal_50x30');
  const [copies, setCopies] = useState<1 | 2 | 4>(1);
  const [showSerial, setShowSerial] = useState(true);
  const [showLocation, setShowLocation] = useState(true);
  const [showModel, setShowModel] = useState(true);
  const [pickerSearch, setPickerSearch] = useState('');
  const [pickerCategory, setPickerCategory] = useState<'all' | AssetCategory>('all');
  const [selectedLocIds, setSelectedLocIds] = useState<string[]>([]);
  const [labelLang, setLabelLang] = useState<'en' | 'ne'>(() => {
    try {
      return localStorage.getItem('tagledger_print_lang') === 'ne' ? 'ne' : 'en';
    } catch {
      return 'en';
    }
  });

  const filteredPickerAssets = useMemo(() => {
    const q = pickerSearch.trim().toLowerCase();
    return assets.filter((a) => {
      if (pickerCategory !== 'all' && a.category !== pickerCategory) return false;
      if (!q) return true;
      return (
        a.assetTag.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.locationName.toLowerCase().includes(q)
      );
    });
  }, [assets, pickerSearch, pickerCategory]);

  const activeAssets = useMemo(() => {
    const base = assets.filter((a) => selectedIds.includes(a.id));
    if (copies === 1) return base.map((a, idx) => ({asset: a, key: `${a.id}-${idx}`}));
    const expanded: {asset: AssetRecord; key: string}[] = [];
    for (const a of base) {
      for (let c = 0; c < copies; c++) expanded.push({asset: a, key: `${a.id}-${c}`});
    }
    return expanded;
  }, [assets, selectedIds, copies]);

  const activeLocations = useMemo(() => {
    const base =
      locations.filter((l) => selectedLocIds.includes(l.id));
    if (copies === 1) return base.map((l) => ({loc: l, key: l.id}));
    const expanded: {loc: LocationRecord; key: string}[] = [];
    for (const l of base) {
      for (let c = 0; c < copies; c++) expanded.push({loc: l, key: `${l.id}-${c}`});
    }
    return expanded;
  }, [locations, selectedLocIds, copies]);

  const toggleAsset = (id: string) => {
    if (selectedIds.includes(id)) {
      onChangeSelectedIds(selectedIds.filter((x) => x !== id));
    } else {
      onChangeSelectedIds([...selectedIds, id]);
    }
  };

  const toggleLocation = (id: string) => {
    setSelectedLocIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const totalLabels = mode === 'assets' ? activeAssets.length : activeLocations.length;

  if (mode === 'assets' && assets.length === 0 && locations.length === 0) {
    return (
      <div className="space-y-4">
        <h1 className="text-xl font-bold text-ink tracking-tight">Thermal Label Studio</h1>
        <EmptyState
          icon={<QrCode className="w-5 h-5" />}
          title="No assets to label yet"
          description="Register hardware assets or load sample inventory from the Admin Portal to generate printable thermal QR stickers."
        />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 no-print">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">Thermal Label Studio</h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            {totalLabels} scannable QR {totalLabels === 1 ? 'label' : 'labels'} ready to print
            {copies > 1 ? ` (${copies}× copies each)` : ''}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <div className="inline-flex items-center p-1 bg-surface-subtle border border-line rounded-lg">
            <button
              onClick={() => setMode('assets')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md transition-colors ${
                mode === 'assets' ? 'bg-surface text-ink border border-line shadow-xs' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <Package className="w-3.5 h-3.5" />
              Asset Tags
            </button>
            <button
              onClick={() => setMode('locations')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 min-h-[34px] text-xs font-medium rounded-md transition-colors ${
                mode === 'locations' ? 'bg-surface text-ink border border-line shadow-xs' : 'text-ink-muted hover:text-ink'
              }`}
            >
              <MapPin className="w-3.5 h-3.5" />
              Shelf / Site Signs
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              const next = labelLang === 'en' ? 'ne' : 'en';
              setLabelLang(next);
              try {
                localStorage.setItem('tagledger_print_lang', next);
              } catch {
                // ignore
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2 min-h-[42px] text-xs font-medium bg-surface border border-line text-ink rounded-lg hover:bg-surface-subtle transition-colors"
          >
            <Languages className="w-3.5 h-3.5" />
            {labelLang === 'en' ? 'EN / नेपाली' : 'नेपाली / EN'}
          </button>

          <button
            disabled={totalLabels === 0}
            onClick={() => window.print()}
            className="inline-flex items-center gap-2 px-4 py-2 min-h-[42px] text-sm font-semibold bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45 transition-colors"
          >
            <Printer className="w-4 h-4" />
            Print ({totalLabels})
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Controls & Picker */}
        <div className="lg:col-span-4 space-y-4 no-print">
          <div className="bg-surface border border-line rounded-xl p-4 space-y-3">
            <h2 className="text-sm font-semibold text-ink">Label Format</h2>
            <div className="space-y-2">
              {[
                {id: 'thermal_50x30' as LabelPreset, name: '50 × 30 mm Thermal Roll', desc: 'Compact asset tag sticker'},
                {id: 'thermal_4x2' as LabelPreset, name: '4 × 2 in Shipping / Asset', desc: 'High-visibility depot label'},
                {id: 'sheet_grid' as LabelPreset, name: 'A4 / Letter Sheet Grid', desc: 'Batch sheet for office printers'},
              ].map((opt) => (
                <button
                  key={opt.id}
                  onClick={() => setPreset(opt.id)}
                  className={`w-full text-left p-3 rounded-lg border transition-colors ${
                    preset === opt.id ? 'border-accent bg-accent/5' : 'border-line hover:bg-surface-subtle'
                  }`}
                >
                  <p className="text-xs font-semibold text-ink">{opt.name}</p>
                  <p className="text-[11px] text-ink-muted mt-0.5">{opt.desc}</p>
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-line">
              <p className="text-xs font-semibold text-ink mb-2">Copies per Label</p>
              <div className="grid grid-cols-3 gap-2">
                {([1, 2, 4] as const).map((n) => (
                  <button
                    key={n}
                    onClick={() => setCopies(n)}
                    className={`py-1.5 text-xs font-mono font-semibold rounded-lg border transition-colors ${
                      copies === n
                        ? 'bg-ink text-white border-ink'
                        : 'bg-surface-subtle border-line text-ink-muted hover:text-ink'
                    }`}
                  >
                    {n}×
                  </button>
                ))}
              </div>
            </div>

            {mode === 'assets' && (
              <div className="pt-3 border-t border-line space-y-2">
                <p className="text-xs font-semibold text-ink">Visible Fields</p>
                <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                  <input type="checkbox" checked={showModel} onChange={(e) => setShowModel(e.target.checked)} className="accent-accent w-4 h-4" />
                  Manufacturer / Model
                </label>
                <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                  <input type="checkbox" checked={showSerial} onChange={(e) => setShowSerial(e.target.checked)} className="accent-accent w-4 h-4" />
                  Serial / Lot Number
                </label>
                <label className="flex items-center gap-2 text-xs text-ink-muted cursor-pointer">
                  <input type="checkbox" checked={showLocation} onChange={(e) => setShowLocation(e.target.checked)} className="accent-accent w-4 h-4" />
                  Assigned Location
                </label>
              </div>
            )}
          </div>

          {mode === 'assets' ? (
            <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Select Assets</h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    onClick={() => onChangeSelectedIds(filteredPickerAssets.map((a) => a.id))}
                    className="text-accent font-medium hover:underline"
                  >
                    All ({filteredPickerAssets.length})
                  </button>
                  <span className="text-ink-subtle">·</span>
                  <button
                    onClick={() => onChangeSelectedIds([])}
                    className="text-ink-muted hover:text-ink"
                  >
                    Reset
                  </button>
                </div>
              </div>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-ink-subtle absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={pickerSearch}
                  onChange={(e) => setPickerSearch(e.target.value)}
                  placeholder="Filter asset picker…"
                  className="w-full min-h-[36px] pl-8 pr-2.5 text-xs bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle"
                />
              </div>

              <select
                value={pickerCategory}
                onChange={(e) => setPickerCategory(e.target.value as 'all' | AssetCategory)}
                aria-label="Filter label picker by category"
                className="w-full min-h-[36px] px-2.5 text-xs bg-surface-subtle border border-line rounded-lg text-ink"
              >
                <option value="all">All Categories</option>
                {Object.entries(CATEGORY_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>

              <ul className="max-h-64 overflow-y-auto divide-y divide-line border border-line rounded-lg">
                {filteredPickerAssets.map((a) => {
                  const picked = selectedIds.includes(a.id);
                  return (
                    <li key={a.id}>
                      <button
                        onClick={() => toggleAsset(a.id)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-surface-subtle transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-semibold text-ink">{a.assetTag}</p>
                          <p className="text-xs text-ink-muted truncate">{a.name}</p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                            picked ? 'bg-accent border-accent text-white' : 'border-line-strong bg-surface'
                          }`}
                        >
                          {picked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink">Select Locations</h2>
                <div className="flex items-center gap-2 text-xs">
                  <button
                    onClick={() => setSelectedLocIds(locations.map((l) => l.id))}
                    className="text-accent font-medium hover:underline"
                  >
                    All
                  </button>
                  <span className="text-ink-subtle">·</span>
                  <button
                    onClick={() => setSelectedLocIds([])}
                    className="text-ink-muted hover:text-ink"
                  >
                    Reset
                  </button>
                </div>
              </div>
              <ul className="max-h-64 overflow-y-auto divide-y divide-line border border-line rounded-lg">
                {locations.map((loc) => {
                  const picked = selectedLocIds.includes(loc.id);
                  return (
                    <li key={loc.id}>
                      <button
                        onClick={() => toggleLocation(loc.id)}
                        className="w-full px-3 py-2.5 flex items-center justify-between gap-2 text-left hover:bg-surface-subtle transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-mono text-xs font-semibold text-ink">{loc.code}</p>
                          <p className="text-xs text-ink-muted truncate">{loc.name}</p>
                        </div>
                        <span
                          className={`w-5 h-5 rounded flex items-center justify-center border shrink-0 ${
                            picked ? 'bg-accent border-accent text-white' : 'border-line-strong bg-surface'
                          }`}
                        >
                          {picked && <Check className="w-3.5 h-3.5" />}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>

        {/* Printable Sheet Preview */}
        <div className="lg:col-span-8 print-surface">
          <div className="bg-surface border border-line rounded-xl p-5 print:border-none print:p-0">
            <div className="flex items-center justify-between mb-4 pb-3 border-b border-line no-print">
              <span className="text-xs font-medium text-ink-muted">
                {mode === 'assets' ? 'Asset Tag Preview' : 'Shelf / Location Signage Preview'}
              </span>
              <span className="text-xs font-mono text-ink-subtle">
                {preset === 'thermal_50x30'
                  ? '50×30mm'
                  : preset === 'thermal_4x2'
                  ? '4×2 in'
                  : 'Sheet Grid'}
              </span>
            </div>

            {mode === 'assets' ? (
              <div
                className={`grid gap-4 ${
                  preset === 'sheet_grid'
                    ? 'grid-cols-1 sm:grid-cols-2'
                    : preset === 'thermal_4x2'
                    ? 'grid-cols-1'
                    : 'grid-cols-1 sm:grid-cols-2 xl:grid-cols-3'
                }`}
              >
                {activeAssets.map(({asset, key}) => (
                  <div
                    key={key}
                    className={`label-print-item border border-ink/80 rounded-md bg-white flex items-center gap-3.5 ${
                      preset === 'thermal_4x2' ? 'p-5' : 'p-3'
                    }`}
                  >
                    <div className="shrink-0 bg-white">
                      <QRCodeCanvas
                        value={asset.qrPayload}
                        size={preset === 'thermal_4x2' ? 108 : preset === 'sheet_grid' ? 88 : 74}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-[10px] font-medium text-ink-subtle tracking-wide">
                        {labelLang === 'ne' ? 'ट्यागलेजर सम्पत्ति ट्याग' : 'TagLedger Property'}
                      </p>
                      <p
                        className={`font-mono font-bold text-ink leading-tight mt-0.5 ${
                          preset === 'thermal_4x2' ? 'text-lg' : 'text-sm'
                        }`}
                      >
                        {asset.assetTag}
                      </p>
                      <p className="text-xs font-medium text-ink truncate mt-0.5">{asset.name}</p>
                      {showModel && (asset.manufacturer || asset.model) && (
                        <p className="text-[10px] text-ink-muted truncate">
                          {[asset.manufacturer, asset.model].filter(Boolean).join(' ')}
                        </p>
                      )}
                      {showSerial && asset.serialNumber && (
                        <p className="font-mono text-[10px] text-ink-muted truncate mt-0.5">
                          {labelLang === 'ne' ? 'सि.नं.: ' : 'S/N: '}{asset.serialNumber}
                        </p>
                      )}
                      {showLocation && (
                        <p className="text-[10px] font-medium text-ink mt-0.5 truncate">
                          {labelLang === 'ne' ? 'स्थान: ' : ''}{asset.locationName}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div
                className={`grid gap-4 ${
                  preset === 'thermal_4x2' ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'
                }`}
              >
                {activeLocations.map(({loc, key}) => {
                  const skuCount = assets.filter((a) => a.locationId === loc.id).length;
                  return (
                    <div
                      key={key}
                      className="label-print-item border-2 border-ink rounded-lg bg-white p-5 flex items-center gap-4"
                    >
                      <QRCodeCanvas value={`TLG-LOC:${loc.code}`} size={preset === 'thermal_4x2' ? 116 : 92} />
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-semibold uppercase tracking-widest text-ink-subtle">
                          {LOCATION_TYPE_LABELS[loc.type]}
                        </p>
                        <p className="font-mono text-2xl font-bold text-ink leading-tight mt-0.5">
                          {loc.code}
                        </p>
                        <p className="text-sm font-semibold text-ink truncate mt-0.5">{loc.name}</p>
                        {loc.address && <p className="text-[11px] text-ink-muted truncate mt-0.5">{loc.address}</p>}
                        <p className="text-[10px] font-mono text-ink-subtle mt-1.5 tabular-nums">
                          {skuCount} active SKUs assigned
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
