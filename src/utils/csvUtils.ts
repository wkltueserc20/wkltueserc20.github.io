import Papa from 'papaparse';
import type { BabyInfo, Record } from '../types.ts';

const types = [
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
const header = [
  'ID',
  '時間',
  '類別',
  '奶種',
  '數值',
  '狀態',
  '體重',
  '身高',
  '開始時間戳',
  '結束時間戳',
  '備註',
  '最後修改時間戳',
  '裝置',
  '子類別',
  '名稱',
  '食材',
];
const validDate = (n: unknown) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
export function validRecord(r: Record) {
  return (
    !!r &&
    typeof r.id === 'string' &&
    !!r.id.trim() &&
    types.includes(r.type) &&
    validDate(r.timestamp) &&
    typeof r.time === 'string' &&
    [r.note, r.subType, r.label, r.deviceName].every((v) => v === undefined || typeof v === 'string') &&
    [r.amount, r.weight, r.height].every((v) => v === undefined || Number.isFinite(v)) &&
    (r.updatedAt === undefined || r.updatedAt === 0 || validDate(r.updatedAt)) &&
    (r.endTimestamp === undefined || validDate(r.endTimestamp)) &&
    (r.isDeleted === undefined || typeof r.isDeleted === 'boolean') &&
    (r.milkType === undefined || ['formula', 'breast'].includes(r.milkType)) &&
    (r.ingredients === undefined || (Array.isArray(r.ingredients) && r.ingredients.every((v) => typeof v === 'string')))
  );
}

// Prefix spreadsheet formulas and literal leading apostrophes reversibly in v2 CSV.
const escapeCell = (x: unknown) => (typeof x === 'string' && /^[=+@'\t\r-]/.test(x) ? "'" + x : x);
export function generateCSVString(records: Record[]) {
  return (
    '\uFEFF' +
    Papa.unparse(
      [
        header,
        ...records.map((r) =>
          [
            r.id,
            r.time,
            r.type,
            r.milkType,
            r.amount,
            r.isDeleted ? 'deleted' : '',
            r.weight,
            r.height,
            r.timestamp,
            r.endTimestamp,
            r.note,
            r.updatedAt,
            r.deviceName,
            r.subType,
            r.label,
            r.ingredients && JSON.stringify(r.ingredients),
          ].map(escapeCell),
        ),
      ],
      { quotes: true },
    )
  );
}

function profile(info: BabyInfo): BabyInfo {
  const { name, birthday, avatar, feedIntervalHours, quietHourStart, quietHourEnd, quietHourDisabled } = info;
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    typeof birthday !== 'string' ||
    !/^\d{4}-\d\d-\d\d$/.test(birthday) ||
    !Number.isFinite(Date.parse(birthday)) ||
    (avatar !== undefined && (typeof avatar !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(avatar))) ||
    [feedIntervalHours, quietHourStart, quietHourEnd].some((v) => v !== undefined && !Number.isFinite(v)) ||
    (quietHourDisabled !== undefined && typeof quietHourDisabled !== 'boolean')
  )
    throw Error('寶寶資料格式錯誤');
  return { name, birthday, avatar, feedIntervalHours, quietHourStart, quietHourEnd, quietHourDisabled };
}

export function backup(records: Record[], info: BabyInfo, dark: boolean) {
  return JSON.stringify({
    format: 'baby-tracker',
    version: 1,
    createdAt: new Date().toISOString(),
    baby: profile(info),
    dark,
    records,
  });
}

export interface ImportData {
  records: Record[];
  baby?: BabyInfo;
  dark?: boolean;
  invalid: number;
}
export function readImport(text: string): ImportData {
  const result: ImportData = { records: [], invalid: 0 };
  const seen = new Set<string>();
  function add(r: Record) {
    if (!validRecord(r) || seen.has(r.id)) {
      result.invalid++;
      return;
    }
    seen.add(r.id);
    result.records.push(r);
  }
  if (text.trimStart().startsWith('{')) {
    const data = JSON.parse(text);
    if (
      data.format !== 'baby-tracker' ||
      data.version !== 1 ||
      !Array.isArray(data.records) ||
      typeof data.dark !== 'boolean'
    )
      throw Error('不支援的備份');
    result.baby = profile(data.baby);
    result.dark = data.dark;
    data.records.forEach(add);
  } else {
    const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), { skipEmptyLines: true, delimiter: ',' });
    const columns = parsed.data.shift();
    if (
      parsed.errors.length ||
      !columns ||
      ![12, 16].includes(columns.length) ||
      columns.some((s, i) => s !== header[i])
    )
      throw Error('無法辨識 CSV');
    const num = (s: string) => (s ? Number(s) : undefined);
    for (const row of parsed.data) {
      if (row.length !== columns.length || !['', 'deleted'].includes(row[5])) {
        result.invalid++;
        continue;
      }
      const c = row.length === 16 ? row.map((v) => v.replace(/^'(?=[=+@'\t\r-])/, '')) : row;
      try {
        add({
          id: c[0],
          time: c[1],
          type: c[2] as Record['type'],
          milkType: (c[3] || undefined) as Record['milkType'],
          amount: num(c[4]),
          isDeleted: c[5] === 'deleted',
          weight: num(c[6]),
          height: num(c[7]),
          timestamp: Number(c[8]),
          endTimestamp: num(c[9]),
          note: c[10],
          updatedAt: num(c[11]),
          deviceName: c[12],
          subType: c[13],
          label: c[14],
          ingredients: c[15] ? JSON.parse(c[15]) : undefined,
        });
      } catch {
        result.invalid++;
      }
    }
  }
  return result;
}

export function planImport(local: Record[], incoming: Record[]) {
  const byId = new Map(local.map((r) => [r.id, r]));
  let added = 0,
    updated = 0;
  const changes = incoming.filter((r) => {
    const old = byId.get(r.id);
    if (!old) {
      added++;
      return true;
    }
    if ((r.updatedAt ?? 0) > (old.updatedAt ?? 0)) {
      updated++;
      return true;
    }
    return false;
  });
  return { changes, added, updated, skipped: incoming.length - changes.length };
}
