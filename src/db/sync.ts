import { db } from './db.ts';
import type { Record } from '../types.ts';
import { validRecord } from '../utils/csvUtils.ts';

function decode(row: Record): Record {
  // The legacy Worker sends null for absent optional values.
  const r = Object.fromEntries(Object.entries(row).filter(([, v]) => v != null)) as unknown as Record;
  // Older non-feeding entries stored a blank milk type.
  if (r.type !== 'feeding' && String(r.milkType) === '') delete r.milkType;
  if (!validRecord(r)) throw Error('Invalid server row');
  return r;
}

export async function exchange(url: string, syncSecret: string, download: boolean, signal: AbortSignal) {
  const { cursor, tickets, changes } = await db.transaction('r', db.records, db.pending, db.cursors, async () => {
    const cursor = await db.cursors.get(url);
    const tickets = await db.pending.toArray();
    const rows = download
      ? []
      : cursor
        ? await db.records.bulkGet(tickets.map((t) => t.id))
        : await db.records.toArray();
    return {
      cursor,
      tickets,
      changes: rows.filter((r): r is Record => !!r).map((r) => ({ ...r, updatedAt: r.updatedAt || 1 })),
    };
  });
  // Upgrade existing devices without writing thousands of identical rows back to D1.
  // Keep revision zero on both initial requests so changes during the comparison are included.
  async function request(batch: Record[]) {
    const response = await fetch(url + '/api/sync', {
      method: 'POST',
      signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ syncSecret, lastSyncAt: 0, revision: download ? 0 : (cursor?.revision ?? 0), changes: batch }),
    });
    if (!response.ok) throw Error('HTTP ' + response.status);
    const payload = await response.json();
    if (!payload.ok || !Array.isArray(payload.records) || !Number.isFinite(payload.syncedAt))
      throw Error('Invalid response');
    const remote: Record[] = payload.records.map(decode);
    return { payload, remote };
  }
  const compare = !cursor && changes.length > 0;
  let result = await request(compare ? [] : changes);
  if (compare) {
    const versions = new Map(result.remote.map((r) => [r.id, r.updatedAt ?? 0]));
    const newer = changes.filter((r) => r.updatedAt > (versions.get(r.id) ?? 0));
    if (newer.length) result = await request(newer);
  }
  const { payload, remote } = result;
  const revision = Number.isSafeInteger(payload.revision) && payload.revision >= 0 ? payload.revision : 0;
  const sent = new Map(tickets.map((t) => [t.id, t.token]));
  signal.throwIfAborted();
  return db.transaction('rw', db.records, db.pending, db.cursors, async () => {
    const current = await db.cursors.get(url);
    if (current?.at !== cursor?.at) throw Error('Concurrent sync');
    const dirty = await db.pending.toArray();
    const protectedIds = new Set(dirty.filter((t) => download || sent.get(t.id) !== t.token).map((t) => t.id));
    const local = await db.records.bulkGet(remote.map((r) => r.id));
    const updates = remote.filter(
      (r, i) => !protectedIds.has(r.id) && (!local[i] || (r.updatedAt ?? 0) > (local[i]?.updatedAt ?? 0)),
    );
    signal.throwIfAborted();
    await db.records.bulkPut(updates);
    if (!download) await db.pending.bulkDelete(dirty.filter((t) => !protectedIds.has(t.id)).map((t) => t.id));
    // Download alone must not mark initial, never-uploaded local data as sent.
    if (!download || cursor) await db.cursors.put({ url, revision, at: payload.syncedAt });
    return payload.syncedAt as number;
  });
}
