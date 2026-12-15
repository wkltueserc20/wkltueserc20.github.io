import assert from 'node:assert/strict';
import { backup, readImport, generateCSVString, planImport } from './csvUtils.ts';
import type { Record } from '../types.ts';

const kinds: Record['type'][] = [
  'feeding',
  'sleep',
  'growth',
  'babyfood',
  'temperature',
  'vaccine',
  'formula_can',
  'formula_price',
  'medication',
];
const rows = kinds.map((type, i) => ({
  id: String(i),
  time: '10:00',
  timestamp: 123456,
  type,
  updatedAt: 5,
  amount: 0,
  note: '=A1,"備註"\n第二行',
  label: "'test",
  ingredients: ['南瓜', '牛肉'],
  isDeleted: i === 1,
}));
const json = backup(
  rows,
  { name: '測試', birthday: '2025-05-16', syncSecret: 'excluded', syncUrl: 'https://excluded' },
  false,
);
assert(!json.includes('excluded'));
assert.deepEqual(readImport(json).records, rows);
const csv = readImport(generateCSVString(rows));
assert.equal(csv.invalid, 0);
assert.equal(csv.records.length, 9);
assert.equal(csv.records[1].isDeleted, true);
for (const [i, r] of rows.entries()) {
  for (const k of Object.keys(r)) assert.deepEqual(csv.records[i][k], r[k]);
}
assert.equal(planImport(rows, csv.records).changes.length, 0);
assert.equal(planImport(rows, [{ ...rows[0], updatedAt: 6 }]).updated, 1);
assert.equal(readImport(json.replace('"amount":0', '"amount":"invalid"')).invalid, 1);
assert.throws(() => readImport(json.replace('"version":1', '"version":99')));
const old =
  'ID,時間,類別,奶種,數值,狀態,體重,身高,開始時間戳,結束時間戳,備註,最後修改時間戳\na,10:00,medication,,2,deleted,,,1234,,test,1234';
assert.equal(readImport(old).records[0].isDeleted, true);
console.log('backup.check: ok');
