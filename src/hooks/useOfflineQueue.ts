import {useCallback, useEffect, useRef, useState} from 'react';
import {createClientId} from '../lib/format';
import {OfflineQueueItem} from '../types';

const QUEUE_KEY = 'tagledger_offline_queue_v1';

function loadQueue(): OfflineQueueItem[] {
  try {
    const raw = localStorage.getItem(QUEUE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function useOfflineQueue() {
  const [items, setItems] = useState<OfflineQueueItem[]>(() => loadQueue());
  const [isSyncing, setIsSyncing] = useState(false);
  // Refs keep an in-flight flush from overwriting newer queue state.
  const itemsRef = useRef(items);
  const syncingRef = useRef(false);

  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  useEffect(() => {
    try {
      localStorage.setItem(QUEUE_KEY, JSON.stringify(items));
    } catch {
      // Ignore storage quota errors
    }
  }, [items]);

  const enqueue = useCallback(
    (entry: Omit<OfflineQueueItem, 'id' | 'queuedAtIso' | 'attempts'>): OfflineQueueItem => {
      const full: OfflineQueueItem = {
        ...entry,
        id: createClientId(),
        queuedAtIso: new Date().toISOString(),
        attempts: 0,
      };
      setItems((prev) => [full, ...prev]);
      return full;
    },
    []
  );

  const removeItem = useCallback((id: string) => {
    setItems((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const clearQueue = useCallback(() => {
    setItems([]);
  }, []);

  const flush = useCallback(
    async (executor: (item: OfflineQueueItem) => Promise<void>): Promise<{synced: number; failed: number}> => {
      if (syncingRef.current) return {synced: 0, failed: 0};
      const snapshot = [...itemsRef.current];
      if (snapshot.length === 0) return {synced: 0, failed: 0};
      syncingRef.current = true;
      setIsSyncing(true);
      let synced = 0;
      let failed = 0;
      // id -> 'done' or the updated item to retry later.
      const results = new Map<string, OfflineQueueItem | 'done'>();

      try {
        for (const item of snapshot.reverse()) {
          // FIFO replay; skip items the user removed while flushing.
          if (!itemsRef.current.some((i) => i.id === item.id)) continue;
          try {
            await executor(item);
            results.set(item.id, 'done');
            synced += 1;
          } catch (error) {
            failed += 1;
            results.set(item.id, {
              ...item,
              attempts: item.attempts + 1,
              lastError: error instanceof Error ? error.message : 'Sync failed',
            });
          }
        }
      } finally {
        // Reconcile functionally with whatever the queue looks like now:
        // items enqueued during the flush survive, synced ones are dropped,
        // failed ones are replaced with their retry state.
        setItems((prev) =>
          prev.flatMap((item) => {
            const result = results.get(item.id);
            if (result === undefined) return [item];
            if (result === 'done') return [];
            return [result];
          })
        );
        syncingRef.current = false;
        setIsSyncing(false);
      }
      return {synced, failed};
    },
    []
  );

  return {
    items,
    pendingCount: items.length,
    isSyncing,
    enqueue,
    removeItem,
    clearQueue,
    flush,
  };
}
