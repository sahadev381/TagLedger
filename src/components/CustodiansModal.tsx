import React, {useMemo, useState} from 'react';
import {AlertTriangle, ArrowRight, FileText, Search, Users} from 'lucide-react';
import {formatCurrency, generateReferenceNo, getDueState} from '../lib/format';
import {AssetFinancialRecord, AssetRecord, SlipData} from '../types';
import {ModalShell} from './UI';

interface CustodiansModalProps {
  open: boolean;
  onClose: () => void;
  assets: AssetRecord[];
  financials: Map<string, AssetFinancialRecord>;
  isAdmin: boolean;
  actorName: string;
  onFilterByCustodian: (custodian: string) => void;
  onOpenSlip: (slip: SlipData) => void;
}

export const CustodiansModal: React.FC<CustodiansModalProps> = ({
  open,
  onClose,
  assets,
  financials,
  isAdmin,
  actorName,
  onFilterByCustodian,
  onOpenSlip,
}) => {
  const [search, setSearch] = useState('');

  const custodians = useMemo(() => {
    const map = new Map<
      string,
      {name: string; items: AssetRecord[]; overdueCount: number; totalValue: number}
    >();
    for (const a of assets) {
      const name = a.assignedTo.trim();
      if (!name || a.status === 'retired') continue;
      const fin = financials.get(a.id);
      const val = fin ? fin.unitCost * (a.isSerialized ? 1 : a.quantity) : 0;
      const overdue = getDueState(a.expectedReturnDate, a.status).isOverdue ? 1 : 0;
      const existing = map.get(name);
      if (existing) {
        existing.items.push(a);
        existing.overdueCount += overdue;
        existing.totalValue += val;
      } else {
        map.set(name, {name, items: [a], overdueCount: overdue, totalValue: val});
      }
    }
    const q = search.trim().toLowerCase();
    return Array.from(map.values())
      .filter(
        (c) =>
          !q ||
          c.name.toLowerCase().includes(q) ||
          c.items.some((i) => i.assetTag.toLowerCase().includes(q) || i.name.toLowerCase().includes(q))
      )
      .sort((a, b) => b.overdueCount - a.overdueCount || b.items.length - a.items.length);
  }, [assets, financials, search]);

  if (!open) return null;

  const openCustodySlip = (c: {name: string; items: AssetRecord[]}) => {
    onOpenSlip({
      referenceNo: generateReferenceNo('audit'),
      type: 'audit',
      createdAtIso: new Date().toISOString(),
      actorName,
      fromLocationName: 'TagLedger Registry',
      toLocationName: 'Custody Summary',
      custodianName: c.name,
      notes: `Active equipment custody summary for ${c.name} (${c.items.length} item${c.items.length === 1 ? '' : 's'})`,
      items: c.items.map((a) => ({
        assetTag: a.assetTag,
        name: a.name,
        serialNumber: a.serialNumber,
        quantityDelta: a.isSerialized ? 1 : a.quantity,
      })),
    });
    onClose();
  };

  return (
    <ModalShell
      title="Custodian Directory"
      subtitle={`${custodians.length} active ${custodians.length === 1 ? 'custodian' : 'custodians'} holding assigned hardware`}
      onClose={onClose}
      wide
    >
      <div className="space-y-4">
        <div className="relative">
          <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search custodian name, asset tag, or device…"
            className="w-full min-h-[40px] pl-9 pr-3 text-sm bg-surface-subtle border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:ring-2 focus:ring-accent/30"
          />
        </div>

        {custodians.length === 0 ? (
          <div className="py-10 text-center border border-dashed border-line-strong rounded-xl">
            <Users className="w-6 h-6 text-ink-subtle mx-auto mb-2" />
            <p className="text-sm font-medium text-ink">No active custodians found</p>
            <p className="text-xs text-ink-muted mt-0.5">
              Assign equipment to team members from the QR Scanner to track holdings here.
            </p>
          </div>
        ) : (
          <div className="divide-y divide-line border border-line rounded-xl overflow-hidden">
            {custodians.map((c) => (
              <div key={c.name} className="p-4 hover:bg-surface-subtle/40 transition-colors space-y-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-semibold text-ink">{c.name}</h3>
                      <span className="text-xs text-ink-subtle tabular-nums">
                        {c.items.length} {c.items.length === 1 ? 'item' : 'items'}
                      </span>
                      {c.overdueCount > 0 && (
                        <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide rounded-md border bg-alert/10 text-alert border-alert/30">
                          <AlertTriangle className="w-2.5 h-2.5" />
                          {c.overdueCount} Overdue
                        </span>
                      )}
                    </div>
                    {isAdmin && c.totalValue > 0 && (
                      <p className="text-[11px] font-mono text-ink-muted mt-0.5 tabular-nums">
                        Assigned value: {formatCurrency(c.totalValue, 'USD')}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => openCustodySlip(c)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium border border-line rounded-lg text-ink hover:bg-surface-subtle"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Slip
                    </button>
                    <button
                      onClick={() => {
                        onFilterByCustodian(c.name);
                        onClose();
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium bg-accent/10 text-accent rounded-lg hover:bg-accent/15"
                    >
                      View
                      <ArrowRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  {c.items.slice(0, 5).map((item) => {
                    const due = getDueState(item.expectedReturnDate, item.status);
                    return (
                      <span
                        key={item.id}
                        className="text-[11px] font-mono text-ink-muted bg-surface-subtle border border-line rounded px-2 py-0.5"
                      >
                        {item.assetTag}{' '}
                        <span className="font-sans text-ink-subtle">· {item.name.slice(0, 24)}</span>
                        {due.isOverdue && <span className="text-alert font-semibold"> ({due.label})</span>}
                      </span>
                    );
                  })}
                  {c.items.length > 5 && (
                    <span className="text-[11px] text-ink-subtle py-0.5">+{c.items.length - 5} more</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </ModalShell>
  );
};
