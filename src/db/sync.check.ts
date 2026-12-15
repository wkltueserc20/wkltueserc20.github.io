import 'fake-indexeddb/auto';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import worker from '../../worker/src/index.ts';
import { db } from './db.ts';
import { exchange } from './sync.ts';

const sql = new DatabaseSync(':memory:');
const schema = readFileSync('worker/schema.sql', 'utf8');
sql.exec(schema);
sql.exec(schema);
const DB = {
  prepare(query: string) {
    const stmt = sql.prepare(query);
    let params = [];
    return {
      bind(...args) {
        params = args;
        return this;
      },
      all() {
        return { results: stmt.all(...params) };
      },
    };
  },
  batch(items) {
    return items.map((i) => i.all());
  },
};
const url = 'https://mock.invalid';
const signal = new AbortController().signal;
const row = { id: 'one', type: 'feeding', amount: 150, timestamp: 12345, time: '08:00', updatedAt: 20 };
const call = (changes, revision) =>
  worker.fetch(
    new Request(url + '/api/sync', {
      method: 'POST',
      body: JSON.stringify({ syncSecret: 'test', lastSyncAt: 0, changes, revision }),
    }),
    { DB, SYNC_SECRET: 'test' },
  );
let during = async () => {};
let outgoing;
globalThis.fetch = async (url, init) => {
  outgoing = JSON.parse(init.body);
  const response = await call(outgoing.changes, outgoing.revision);
  await during();
  return response;
};
await db.records.put(row);
await exchange(url, 'test', false, signal);
assert.equal(outgoing.changes.length, 1);
await exchange(url, 'test', false, signal);
assert.equal(outgoing.changes.length, 0);
assert.ok(outgoing.revision > 0);
await call([{ ...row, id: 'two', updatedAt: 1 }], 0);
await exchange(url, 'test', false, signal);
assert.ok(await db.records.get('two'), 'clock-skewed new row');
await call([{ ...row, amount: 180, updatedAt: 30 }], 0);
await exchange(url, 'test', true, signal);
assert.deepEqual(outgoing.changes, []);
assert.equal((await db.records.get('one')).amount, 180);
await db.pending.put({ id: 'one', token: 'initial' });
during = async () => {
  await db.records.put({ ...row, amount: 220, updatedAt: 50 });
  await db.pending.put({ id: 'one', token: 'changed' });
};
await call([{ ...row, amount: 200, updatedAt: 40 }], 0);
await exchange(url, 'test', false, signal);
assert.equal((await db.records.get('one')).amount, 220);
assert.equal((await db.pending.get('one')).token, 'changed');
during = async () => {};
await exchange(url, 'test', true, signal);
assert.equal(await db.pending.count(), 1);
const realFetch = globalThis.fetch;
globalThis.fetch = async () => new Response('', { status: 503 });
const before = await db.cursors.get(url);
await assert.rejects(exchange(url, 'test', false, signal));
assert.deepEqual(await db.cursors.get(url), before);
assert.equal(await db.pending.count(), 1);
globalThis.fetch = realFetch;
await exchange(url, 'test', false, signal);
assert.equal(await db.pending.count(), 0);
const legacy = await (await call([], undefined)).json();
assert.equal(legacy.records.find((r) => r.id === 'one').amount, 220);
globalThis.fetch = async () => Response.json(legacy);
await exchange(url, 'test', false, signal);
assert.equal((await db.cursors.get(url)).revision, 0);
legacy.records.push({ ...row, id: 'legacy-sleep', type: 'sleep', milkType: '' });
globalThis.fetch = async (_url, init) => {
  assert.deepEqual(JSON.parse(init.body).changes, [], 'unchanged devices should not re-upload the entire history');
  return Response.json(legacy);
};
await db.cursors.clear();
await exchange(url, 'test', false, signal);
assert.equal((await db.records.get('legacy-sleep')).milkType, undefined);
db.close();
sql.close();
console.log('sync.check: ok');
