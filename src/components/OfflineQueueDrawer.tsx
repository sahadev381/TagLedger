import React from 'react';
import {CloudOff, RefreshCw, Trash2, Wifi, WifiOff, X} from 'lucide-react';
import {formatTimestamp} from '../lib/format';
import {OfflineQueueItem} from '../types';

interface OfflineQueueDrawerProps {
  open: boolean;
  onClose: () => void;
  isOnline: boolean;
  browserOnline: boolean;
  simulatedOffline: boolean;
  onToggleSimulatedOffline: (next?: boolean) => void;
  items: OfflineQueueItem[];
  isSyncing: boolean;
  onSyncNow: () => Promise<void>;
  onRemoveItem: (id: string) => void;
  onClearAll: () => void;
}

export const OfflineQueueDrawer: React.FC<OfflineQueueDrawerProps> = ({
  open,
  onClose,
  isOnline,
  browserOnline,
  simulatedOffline,
  onToggleSimulatedOffline,
  items,
  isSyncing,
  onSyncNow,
  onRemoveItem,
  onClearAll,
}) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-ink/40 backdrop-blur-[2px] no-print"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full max-w-md bg-surface border-l border-line h-full flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-line">
          <div>
            <h2 className="text-base font-semibold text-ink">Sync & Offline Queue</h2>
            <p className="text-xs text-ink-muted mt-0.5 tabular-nums">
              {items.length} pending {items.length === 1 ? 'operation' : 'operations'}
            </p>
          </div>
          <button
            onClick={onClose}
            aria-label="Close sync drawer"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-ink-muted hover:text-ink hover:bg-surface-subtle transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 border-b border-line space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {isOnline ? (
                <Wifi className="w-4 h-4 text-nominal shrink-0" />
              ) : (
                <WifiOff className="w-4 h-4 text-caution shrink-0" />
              )}
              <div>
                <p className="text-sm font-medium text-ink">
                  {isOnline ? 'Connected to Cloud' : simulatedOffline ? 'Simulated Offline Mode' : 'No Network Connection'}
                </p>
                <p className="text-xs text-ink-muted">
                  {isOnline
                    ? 'Scans and movements write straight to Firestore.'
                    : 'Actions queue locally and sync automatically once online.'}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 pt-3 border-t border-line">
            <div>
              <p className="text-xs font-medium text-ink">Simulate Field Offline Mode</p>
              <p className="text-xs text-ink-subtle">Test local queuing without disabling Wi-Fi</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={simulatedOffline}
              disabled={!browserOnline}
              onClick={() => onToggleSimulatedOffline()}
              className={`relative w-11 h-6 rounded-full transition-colors shrink-0 ${
                simulatedOffline ? 'bg-caution' : 'bg-line-strong'
              } disabled:opacity-50`}
            >
              <span
                className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                  simulatedOffline ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {items.length === 0 ? (
            <div className="py-12 text-center">
              <CloudOff className="w-7 h-7 text-ink-subtle mx-auto mb-2.5" />
              <p className="text-sm font-medium text-ink">Queue is clear</p>
              <p className="text-xs text-ink-muted mt-1 max-w-xs mx-auto">
                All scans, stock movements, and registrations are synced with cloud storage.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line border border-line rounded-lg overflow-hidden">
              {items.map((item) => (
                <li key={item.id} className="p-3.5 bg-surface flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-xs text-ink-subtle mb-1">
                      <span className="font-mono font-medium text-caution">
                        {item.kind.replace('_', ' ')}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">{formatTimestamp(item.queuedAtIso)}</span>
                    </div>
                    <p className="text-sm font-medium text-ink">{item.summary}</p>
                    {item.lastError && (
                      <p className="text-xs text-alert mt-1 break-words">Retry failed: {item.lastError}</p>
                    )}
                  </div>
                  <button
                    onClick={() => onRemoveItem(item.id)}
                    aria-label="Discard queued action"
                    className="p-1.5 text-ink-subtle hover:text-alert rounded-md transition-colors shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="p-4 border-t border-line bg-surface-subtle flex items-center gap-2.5">
          <button
            disabled={!isOnline || items.length === 0 || isSyncing}
            onClick={() => void onSyncNow()}
            className="flex-1 inline-flex items-center justify-center gap-2 min-h-[42px] px-4 py-2 text-sm font-medium bg-accent text-white rounded-lg hover:bg-accent-hover disabled:opacity-45 disabled:cursor-not-allowed transition-colors"
          >
            <RefreshCw className={`w-4 h-4 ${isSyncing ? 'animate-spin' : ''}`} />
            {isSyncing ? 'Syncing…' : 'Sync Now'}
          </button>
          {items.length > 0 && (
            <button
              onClick={onClearAll}
              className="px-3.5 py-2 min-h-[42px] text-xs font-medium text-ink-muted hover:text-alert border border-line bg-surface rounded-lg transition-colors"
            >
              Clear
            </button>
          )}
        </div>
      </aside>
    </div>
  );
};
