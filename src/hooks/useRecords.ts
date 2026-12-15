import { useState, useCallback, useEffect } from 'react';
import type { Record } from '../types';
import { db } from '../db/db';
import { validRecord } from '../utils/csvUtils';
import { liveQuery } from 'dexie';

export const useRecords = () => {
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(0);
  const [records, setRecords] = useState<Record[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  // Load records from IndexedDB on mount
  useEffect(() => {
    let disposed = false;
    let stop: (() => void) | undefined;
    const loadAndMigrate = async () => {
      try {
        // 1. Check if we need to migrate from LocalStorage
        const savedRecords = localStorage.getItem('baby-records');
        const isMigrated = localStorage.getItem('baby-records-migrated');
        if (savedRecords && !isMigrated) {
          await db.transaction('rw', db.records, async () => {
            if (disposed || (await db.records.count())) return;
            const parsed: Record[] = JSON.parse(savedRecords);
            await db.records.bulkAdd(parsed.filter((r) => String(r.type) !== 'diaper'));
          });
          if (!disposed) localStorage.setItem('baby-records-migrated', 'true');
        }

        if (disposed) return;
        const listener = liveQuery(async () => ({
          items: await db.records.orderBy('timestamp').reverse().toArray(),
          count: await db.pending.count(),
        })).subscribe({
          next: ({ items, count }) => {
            setRecords(items);
            setPending(count);
            setIsLoading(false);
          },
          error: () => setFailed(true),
        });
        stop = () => listener.unsubscribe();
      } catch {
        if (!disposed) setFailed(true);
      }
    };
    void loadAndMigrate();
    return () => {
      disposed = true;
      stop?.();
    };
  }, []);

  const write = useCallback(async (items: Record[], mode: 'add' | 'edit' | 'import' = 'edit') => {
    await db.transaction('rw', db.records, db.pending, async () => {
      const old = await db.records.bulkGet(items.map((r) => r.id));
      const changes = items.map((r, i) => {
        if (!validRecord(r)) throw Error('Invalid record');
        const prior = old[i];
        if (mode === 'add' && prior) throw Error('ID already exists');
        if (mode === 'import' && prior && (prior.updatedAt ?? 0) >= (r.updatedAt ?? 0)) throw Error('Preview expired');
        if (mode === 'edit' && (!prior || (prior.updatedAt ?? 0) > (r.updatedAt ?? 0))) throw Error('Stale edit');
        return {
          ...r,
          updatedAt: mode === 'import' ? r.updatedAt || 1 : Math.max(Date.now(), (prior?.updatedAt ?? 0) + 1),
        };
      });
      await db.records.bulkPut(changes);
      await db.pending.bulkPut(changes.map((r) => ({ id: r.id, token: crypto.randomUUID() })));
    });
  }, []);
  return { records, isLoading, pending, failed, write };
};
