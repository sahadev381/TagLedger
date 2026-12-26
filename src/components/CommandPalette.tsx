import React, {useEffect, useMemo, useRef, useState} from 'react';
import {
  AlertTriangle,
  ArrowRight,
  History,
  Keyboard,
  MapPin,
  Package,
  Printer,
  QrCode,
  Router,
  Search,
  Shield,
  Users,
} from 'lucide-react';
import {getDueState, isLowStock} from '../lib/format';
import {AppView, AssetRecord, LocationRecord} from '../types';
import {ModalShell} from './UI';

interface CommandItem {
  id: string;
  group: 'Navigation' | 'Quick Filters' | 'Assets' | 'Locations';
  label: string;
  subtitle?: string;
  icon: React.ReactNode;
  accent?: 'caution' | 'alert' | 'default';
  onSelect: () => void;
}

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  assets: AssetRecord[];
  locations: LocationRecord[];
  isAdmin: boolean;
  onNavigate: (view: AppView) => void;
  onOpenAssetFilter: (opts: {search?: string; alert?: 'none' | 'in_transit' | 'low_stock' | 'overdue' | 'warranty'; locationId?: string}) => void;
  onOpenCustodians: () => void;
  onOpenShortcuts: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  open,
  onClose,
  assets,
  locations,
  isAdmin,
  onNavigate,
  onOpenAssetFilter,
  onOpenCustodians,
  onOpenShortcuts,
}) => {
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setActiveIndex(0);
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const items = useMemo<CommandItem[]>(() => {
    const q = query.trim().toLowerCase();
    const lowCount = assets.filter((a) => isLowStock(a)).length;
    const overdueCount = assets.filter((a) => getDueState(a.expectedReturnDate, a.status).isOverdue).length;
    const transitCount = assets.filter((a) => a.status === 'in_transit').length;

    const all: CommandItem[] = [
      {
        id: 'nav-scan',
        group: 'Navigation',
        label: 'QR Scanner',
        subtitle: 'Single scan, batch GRN, and cycle audits',
        icon: <QrCode className="w-4 h-4" />,
        onSelect: () => {
          onNavigate('scan');
          onClose();
        },
      },
      {
        id: 'nav-isp',
        group: 'Navigation',
        label: 'ISP & Shop Operations',
        subtitle: 'Subscribers, CPE swap, fiber drums, BOM kits, RMA, quotes',
        icon: <Router className="w-4 h-4" />,
        onSelect: () => {
          onNavigate('isp');
          onClose();
        },
      },
      {
        id: 'nav-assets',
        group: 'Navigation',
        label: 'Asset Ledger',
        subtitle: `${assets.length} tracked records`,
        icon: <Package className="w-4 h-4" />,
        onSelect: () => {
          onOpenAssetFilter({alert: 'none', search: '', locationId: 'all'});
          onClose();
        },
      },
      {
        id: 'nav-movements',
        group: 'Navigation',
        label: 'Movements & Audit Trail',
        subtitle: 'Immutable ledger and printable slips',
        icon: <History className="w-4 h-4" />,
        onSelect: () => {
          onNavigate('movements');
          onClose();
        },
      },
      {
        id: 'nav-labels',
        group: 'Navigation',
        label: 'Thermal Label Studio',
        subtitle: 'Print asset tags and location shelf signs',
        icon: <Printer className="w-4 h-4" />,
        onSelect: () => {
          onNavigate('labels');
          onClose();
        },
      },
      ...(isAdmin
        ? [
            {
              id: 'nav-admin',
              group: 'Navigation' as const,
              label: 'Admin Portal',
              subtitle: 'Valuation, approvals, locations, roles',
              icon: <Shield className="w-4 h-4" />,
              onSelect: () => {
                onNavigate('admin');
                onClose();
              },
            },
          ]
        : []),
      {
        id: 'nav-custodians',
        group: 'Navigation',
        label: 'Custodian Directory',
        subtitle: 'Inspect assigned hardware by person',
        icon: <Users className="w-4 h-4" />,
        onSelect: () => {
          onOpenCustodians();
          onClose();
        },
      },
      {
        id: 'nav-shortcuts',
        group: 'Navigation',
        label: 'Keyboard Shortcuts & Tips',
        subtitle: 'Fast navigation & offline guide',
        icon: <Keyboard className="w-4 h-4" />,
        onSelect: () => {
          onOpenShortcuts();
          onClose();
        },
      },
      {
        id: 'flt-low',
        group: 'Quick Filters',
        label: `Low Stock Alerts (${lowCount})`,
        subtitle: 'Consumables at or below minimum threshold',
        icon: <AlertTriangle className="w-4 h-4" />,
        accent: lowCount > 0 ? 'caution' : 'default',
        onSelect: () => {
          onOpenAssetFilter({alert: 'low_stock', search: '', locationId: 'all'});
          onClose();
        },
      },
      {
        id: 'flt-overdue',
        group: 'Quick Filters',
        label: `Overdue Loaners (${overdueCount})`,
        subtitle: 'Assigned items past expected return date',
        icon: <AlertTriangle className="w-4 h-4" />,
        accent: overdueCount > 0 ? 'alert' : 'default',
        onSelect: () => {
          onOpenAssetFilter({alert: 'overdue', search: '', locationId: 'all'});
          onClose();
        },
      },
      {
        id: 'flt-transit',
        group: 'Quick Filters',
        label: `In Transit Shipments (${transitCount})`,
        subtitle: 'Pending receipt confirmation at destination',
        icon: <ArrowRight className="w-4 h-4" />,
        onSelect: () => {
          onOpenAssetFilter({alert: 'in_transit', search: '', locationId: 'all'});
          onClose();
        },
      },
      {
        id: 'flt-warranty',
        group: 'Quick Filters',
        label: 'Expiring / Expired Warranties',
        subtitle: 'Hardware due for renewal within 60 days',
        icon: <AlertTriangle className="w-4 h-4" />,
        onSelect: () => {
          onOpenAssetFilter({alert: 'warranty', search: '', locationId: 'all'});
          onClose();
        },
      },
    ];

    const assetMatches = assets
      .filter(
        (a) =>
          !q ||
          a.assetTag.toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          a.serialNumber.toLowerCase().includes(q) ||
          a.assignedTo.toLowerCase().includes(q) ||
          a.locationName.toLowerCase().includes(q)
      )
      .slice(0, q ? 8 : 5)
      .map<CommandItem>((a) => ({
        id: `ast-${a.id}`,
        group: 'Assets',
        label: `${a.assetTag} · ${a.name}`,
        subtitle: `${a.locationName}${a.assignedTo ? ` · ${a.assignedTo}` : ''}${isLowStock(a) ? ' · Low Stock' : ''}`,
        icon: <Package className="w-4 h-4" />,
        accent: isLowStock(a) ? 'caution' : 'default',
        onSelect: () => {
          onOpenAssetFilter({search: a.assetTag, alert: 'none', locationId: 'all'});
          onClose();
        },
      }));

    const locMatches = locations
      .filter((l) => !q || l.name.toLowerCase().includes(q) || l.code.toLowerCase().includes(q))
      .slice(0, 5)
      .map<CommandItem>((l) => ({
        id: `loc-${l.id}`,
        group: 'Locations',
        label: `${l.name} (${l.code})`,
        subtitle: `${assets.filter((a) => a.locationId === l.id).length} SKUs at this site`,
        icon: <MapPin className="w-4 h-4" />,
        onSelect: () => {
          onOpenAssetFilter({locationId: l.id, alert: 'none', search: ''});
          onClose();
        },
      }));

    const filteredBase = q
      ? all.filter(
          (i) =>
            i.label.toLowerCase().includes(q) ||
            (i.subtitle || '').toLowerCase().includes(q)
        )
      : all;

    return [...filteredBase, ...assetMatches, ...locMatches];
  }, [query, assets, locations, isAdmin, onNavigate, onOpenAssetFilter, onOpenCustodians, onOpenShortcuts, onClose]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  if (!open) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev + 1) % items.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => (items.length ? (prev - 1 + items.length) % items.length : 0));
    } else if (e.key === 'Enter' && items[activeIndex]) {
      e.preventDefault();
      items[activeIndex].onSelect();
    }
  };

  let lastGroup = '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[10vh] bg-ink/45 backdrop-blur-[2px] px-4 no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-xl bg-surface border border-line rounded-xl overflow-hidden shadow-xl"
        onKeyDown={handleKeyDown}
      >
        <div className="flex items-center gap-3 px-4 py-3 border-b border-line">
          <Search className="w-4 h-4 text-ink-subtle shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to asset tag, location, filter, or view…"
            className="flex-1 text-sm bg-transparent text-ink placeholder:text-ink-subtle focus:outline-none"
          />
          <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono text-ink-subtle bg-surface-subtle border border-line rounded">
            ESC
          </kbd>
        </div>

        <ul className="max-h-[55vh] overflow-y-auto py-2">
          {items.length === 0 ? (
            <li className="px-4 py-8 text-center text-xs text-ink-muted">
              No matching assets, locations, or actions.
            </li>
          ) : (
            items.map((item, idx) => {
              const showHeader = item.group !== lastGroup;
              lastGroup = item.group;
              const active = idx === activeIndex;
              return (
                <React.Fragment key={item.id}>
                  {showHeader && (
                    <li className="px-4 pt-2.5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-ink-subtle">
                      {item.group}
                    </li>
                  )}
                  <li>
                    <button
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={item.onSelect}
                      className={`w-full px-4 py-2.5 flex items-center gap-3 text-left transition-colors ${
                        active ? 'bg-accent/8 text-ink' : 'text-ink-muted hover:bg-surface-subtle'
                      }`}
                    >
                      <span
                        className={`shrink-0 ${
                          item.accent === 'alert'
                            ? 'text-alert'
                            : item.accent === 'caution'
                            ? 'text-caution'
                            : active
                            ? 'text-accent'
                            : 'text-ink-subtle'
                        }`}
                      >
                        {item.icon}
                      </span>
                      <div className="flex-1 min-w-0">
                        <p className="text-xs font-semibold text-ink truncate">{item.label}</p>
                        {item.subtitle && (
                          <p className="text-[11px] text-ink-subtle truncate">{item.subtitle}</p>
                        )}
                      </div>
                      {active && <ArrowRight className="w-3.5 h-3.5 text-accent shrink-0" />}
                    </button>
                  </li>
                </React.Fragment>
              );
            })
          )}
        </ul>

        <div className="px-4 py-2 border-t border-line bg-surface-subtle/60 flex items-center justify-between text-[10px] text-ink-subtle font-mono">
          <span>↑↓ Navigate · ↵ Open</span>
          <span>Ctrl / ⌘ + K</span>
        </div>
      </div>
    </div>
  );
};

export const ShortcutsModal: React.FC<{open: boolean; onClose: () => void; isAdmin: boolean}> = ({
  open,
  onClose,
  isAdmin,
}) => {
  if (!open) return null;

  const shortcuts: {keys: string[]; desc: string}[] = [
    {keys: ['⌘', 'K'], desc: 'Open Quick Command Palette'},
    {keys: ['?'], desc: 'Open this Shortcuts & Tips guide'},
    {keys: ['Alt', '1'], desc: 'Jump to QR Scanner'},
    {keys: ['Alt', '2'], desc: 'Jump to ISP & Shop Operations'},
    {keys: ['Alt', '3'], desc: 'Jump to Asset Ledger'},
    {keys: ['Alt', '4'], desc: 'Jump to Movements & Audit Trail'},
    {keys: ['Alt', '5'], desc: 'Jump to Thermal Label Studio'},
    ...(isAdmin ? [{keys: ['Alt', '6'], desc: 'Jump to Admin Portal'}] : []),
  ];

  return (
    <ModalShell
      title="Keyboard Shortcuts & Field Tips"
      subtitle="Speed up warehouse and deskside operations"
      onClose={onClose}
    >
      <div className="space-y-4">
        <ul className="divide-y divide-line border border-line rounded-lg overflow-hidden">
          {shortcuts.map((s) => (
            <li key={s.desc} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
              <span className="text-ink">{s.desc}</span>
              <span className="flex items-center gap-1 shrink-0">
                {s.keys.map((k) => (
                  <kbd
                    key={k}
                    className="px-1.5 py-0.5 font-mono text-[10px] font-semibold bg-surface-subtle border border-line rounded text-ink-muted"
                  >
                    {k}
                  </kbd>
                ))}
              </span>
            </li>
          ))}
        </ul>

        <div className="p-3.5 rounded-lg bg-surface-subtle border border-line text-xs space-y-1.5 text-ink-muted">
          <p className="font-semibold text-ink">Offline Field Tip</p>
          <p>
            Scans, checkouts, transfers, and new asset registrations automatically queue locally if Wi-Fi drops and sync in FIFO order when you reconnect. Open the top-bar <strong className="text-ink">Synced / Offline</strong> button to test offline mode or inspect queued items.
          </p>
        </div>
      </div>
    </ModalShell>
  );
};
