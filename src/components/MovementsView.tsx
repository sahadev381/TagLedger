import {localDateIso} from '../lib/format';
import React, {useMemo, useState} from 'react';
import {Download, FileText, History, Search} from 'lucide-react';
import {downloadCsv, formatTimestamp} from '../lib/format';
import {LocationRecord, MOVEMENT_LABELS, MovementRecord, MovementType, SlipData} from '../types';
import {EmptyState} from './UI';

type DateWindow = 'all' | 'today' | '7d' | '30d';

interface MovementsViewProps {
  movements: MovementRecord[];
  locations: LocationRecord[];
  assetNames: Map<string, string>;
  isAdmin: boolean;
  loading: boolean;
  onOpenSlip: (slip: SlipData) => void;
}

export const MovementsView: React.FC<MovementsViewProps> = ({
  movements,
  locations,
  assetNames,
  isAdmin,
  loading,
  onOpenSlip,
}) => {
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | MovementType>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [dateWindow, setDateWindow] = useState<DateWindow>('all');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const cutoff =
      dateWindow === 'today'
        ? startOfToday
        : dateWindow === '7d'
        ? Date.now() - 7 * 86400000
        : dateWindow === '30d'
        ? Date.now() - 30 * 86400000
        : 0;

    return movements.filter((m) => {
      if (typeFilter !== 'all' && m.type !== typeFilter) return false;
      if (locationFilter !== 'all' && m.toLocationId !== locationFilter && m.fromLocationId !== locationFilter) {
        return false;
      }
      if (cutoff > 0) {
        const ms = m.createdAt && typeof m.createdAt.toDate === 'function' ? m.createdAt.toDate().getTime() : 0;
        if (ms > 0 && ms < cutoff) return false;
      }
      if (!q) return true;
      return (
        m.assetTag.toLowerCase().includes(q) ||
        m.referenceNo.toLowerCase().includes(q) ||
        m.actorName.toLowerCase().includes(q) ||
        m.custodianName.toLowerCase().includes(q) ||
        m.toLocationName.toLowerCase().includes(q) ||
        m.fromLocationName.toLowerCase().includes(q) ||
        m.notes.toLowerCase().includes(q)
      );
    });
  }, [movements, search, typeFilter, locationFilter, dateWindow]);

  const stats = useMemo(() => {
    let receipts = 0;
    let issues = 0;
    let transfers = 0;
    let audits = 0;
    for (const m of filtered) {
      if (m.type === 'grn') receipts += 1;
      else if (m.type === 'issue') issues += 1;
      else if (m.type === 'transfer') transfers += 1;
      else if (m.type === 'audit') audits += 1;
    }
    return {total: filtered.length, receipts, issues, transfers, audits};
  }, [filtered]);

  const openMovementSlip = (m: MovementRecord) => {
    const grouped = m.batchId
      ? movements.filter((x) => x.batchId === m.batchId && x.referenceNo === m.referenceNo)
      : [m];
    onOpenSlip({
      referenceNo: m.referenceNo,
      type: m.type,
      createdAtIso:
        m.createdAt && typeof m.createdAt.toDate === 'function'
          ? m.createdAt.toDate().toISOString()
          : new Date().toISOString(),
      actorName: m.actorName,
      fromLocationName: m.fromLocationName || 'External Receiving',
      toLocationName: m.toLocationName,
      custodianName: m.custodianName,
      notes: m.notes,
      items: grouped.map((g) => ({
        assetTag: g.assetTag,
        name: assetNames.get(g.assetId) || g.assetTag,
        serialNumber: g.serialNumber,
        quantityDelta: g.quantityDelta,
      })),
    });
  };

  const handleExportCsv = () => {
    downloadCsv(
      `tagledger-movements-${localDateIso()}.csv`,
      ['Reference', 'Type', 'Asset Tag', 'Serial', 'Qty Delta', 'From', 'To', 'Custodian', 'Actor', 'Timestamp', 'Notes'],
      filtered.map((m) => [
        m.referenceNo,
        MOVEMENT_LABELS[m.type].label,
        m.assetTag,
        m.serialNumber,
        m.quantityDelta,
        m.fromLocationName,
        m.toLocationName,
        m.custodianName,
        m.actorName,
        formatTimestamp(m.createdAt),
        m.notes,
      ])
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-ink tracking-tight">Movements & Audit Trail</h1>
          <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
            Immutable append-only ledger · {movements.length} logged {movements.length === 1 ? 'event' : 'events'}
          </p>
        </div>

        {isAdmin && movements.length > 0 && (
          <button
            onClick={handleExportCsv}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 min-h-[40px] text-xs font-medium bg-surface border border-line text-ink rounded-lg hover:bg-surface-subtle transition-colors self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
        )}
      </div>

      {/* Compact Activity Summary Bar */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        {[
          {label: 'Matching Events', value: stats.total, color: 'text-ink'},
          {label: 'GRN Receipts', value: stats.receipts, color: 'text-nominal'},
          {label: 'Issues', value: stats.issues, color: 'text-accent'},
          {label: 'Transfers', value: stats.transfers, color: 'text-accent'},
          {label: 'Audits', value: stats.audits, color: 'text-ink'},
        ].map((s) => (
          <div key={s.label} className="bg-surface border border-line rounded-xl px-3.5 py-2.5">
            <p className="text-[11px] text-ink-subtle">{s.label}</p>
            <p className={`font-mono text-lg font-bold tabular-nums mt-0.5 ${s.color}`}>{s.value}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col lg:flex-row lg:items-center gap-3 bg-surface border border-line rounded-xl p-3">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by reference #, asset tag, location, custodian, or actor…"
            className="w-full min-h-[40px] pl-9 pr-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/30"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={dateWindow}
            onChange={(e) => setDateWindow(e.target.value as DateWindow)}
            aria-label="Filter by date range"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Time</option>
            <option value="today">Today</option>
            <option value="7d">Last 7 Days</option>
            <option value="30d">Last 30 Days</option>
          </select>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as 'all' | MovementType)}
            aria-label="Filter movement type"
            className="min-h-[40px] px-3 text-xs font-medium bg-surface-subtle border border-line rounded-lg text-ink"
          >
            <option value="all">All Event Types</option>
            {Object.entries(MOVEMENT_LABELS).map(([k, v]) => (
              <option key={k} value={k}>
                {v.label}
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
        </div>
      </div>

      {loading ? (
        <div className="bg-surface border border-line rounded-xl p-4 space-y-2.5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-10 bg-surface-subtle rounded animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<History className="w-5 h-5" />}
          title={movements.length === 0 ? 'No movement records yet' : 'No matching movements'}
          description={
            movements.length === 0
              ? 'Every GRN intake, checkout, return, transfer, repair, and audit verification appears here permanently.'
              : 'Adjust the date range, location, or event type filter to see more records.'
          }
          action={
            movements.length > 0 ? (
              <button
                onClick={() => {
                  setSearch('');
                  setTypeFilter('all');
                  setLocationFilter('all');
                  setDateWindow('all');
                }}
                className="px-4 py-2 text-xs font-medium border border-line text-ink rounded-lg hover:bg-surface-subtle"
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
                  <th className="py-2.5 pl-4 pr-3 font-medium whitespace-nowrap">Reference</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Type</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Asset</th>
                  <th className="py-2.5 px-3 font-medium">Route / Custodian</th>
                  <th className="py-2.5 px-3 font-medium text-right whitespace-nowrap">Qty</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Logged By</th>
                  <th className="py-2.5 px-3 font-medium whitespace-nowrap">Timestamp</th>
                  <th className="py-2.5 pl-3 pr-4 font-medium text-right whitespace-nowrap">Slip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line text-xs">
                {filtered.map((m) => {
                  const meta = MOVEMENT_LABELS[m.type];
                  return (
                    <tr key={m.id} className="hover:bg-surface-subtle/40 transition-colors">
                      <td className="py-2.5 pl-4 pr-3 font-mono font-semibold text-ink whitespace-nowrap">
                        {m.referenceNo}
                      </td>
                      <td className={`py-2.5 px-3 font-medium whitespace-nowrap ${meta.colorClass}`}>
                        {meta.short}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span className="font-mono font-medium text-ink">{m.assetTag}</span>
                        {assetNames.get(m.assetId) && (
                          <span className="text-ink-subtle block truncate max-w-[180px]">
                            {assetNames.get(m.assetId)}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 min-w-[200px]">
                        <span className="text-ink">
                          {m.fromLocationName || 'External'} → {m.toLocationName || '—'}
                        </span>
                        {(m.custodianName || m.notes) && (
                          <span className="text-ink-subtle block truncate max-w-[260px]">
                            {[m.custodianName, m.notes].filter(Boolean).join(' · ')}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 font-mono text-right text-ink tabular-nums whitespace-nowrap">
                        {m.quantityDelta > 0 ? `+${m.quantityDelta}` : m.quantityDelta}
                      </td>
                      <td className="py-2.5 px-3 text-ink-muted whitespace-nowrap">{m.actorName}</td>
                      <td className="py-2.5 px-3 font-mono text-ink-subtle tabular-nums whitespace-nowrap">
                        {formatTimestamp(m.createdAt)}
                      </td>
                      <td className="py-2.5 pl-3 pr-4 text-right whitespace-nowrap">
                        <button
                          onClick={() => openMovementSlip(m)}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-accent hover:bg-accent/5 border border-line rounded-md transition-colors"
                        >
                          <FileText className="w-3.5 h-3.5" />
                          Slip
                        </button>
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
  );
};
