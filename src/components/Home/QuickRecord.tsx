import { Baby, Bed, Sunrise, Utensils, ChevronDown, Users } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { getRecordTargetTs, latestForDay } from '../../utils/dateUtils';
import type { Record } from '../../types';

export function QuickRecord({
  records,
  sleep,
  feed,
  toggle,
  food,
}: {
  records: Record[];
  sleep: boolean;
  feed: (last?: Record) => void;
  toggle: () => void;
  food: () => void;
}) {
  const recent = (type: string) => records.find((r) => !r.isDeleted && r.type === type);
  const last = recent('feeding');
  return (
    <section className="panel quick">
      <h2>快速紀錄</h2>
      <div className="quick-grid">
        <button onClick={() => feed(last)}>
          <Baby />
          {last?.amount ? (last.milkType === 'breast' ? '母奶 ' : '配方 ') + last.amount + ' ml' : '餵奶'}
        </button>
        <button onClick={toggle}>
          {sleep ? <Sunrise /> : <Bed />}
          {sleep ? '起床' : '開始睡眠'}
        </button>
        <button onClick={food}>
          <Utensils />
          副食品
        </button>
      </div>
    </section>
  );
}

const handoffTypes = ['feeding', 'sleep', 'babyfood', 'medication'] as const;
const localMidnight = () => new Date().setHours(0, 0, 0, 0);

export function Handoff({ records }: { records: Record[] }) {
  const [today, setToday] = useState(localMidnight);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const refresh = () => {
      clearTimeout(timer);
      const now = new Date();
      const next = new Date(now).setHours(24, 0, 0, 0);
      setToday(now.setHours(0, 0, 0, 0));
      timer = setTimeout(refresh, Math.max(1, next - Date.now()));
    };
    refresh();
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);
  const latest = useMemo(() => latestForDay(records, today), [records, today]);

  return (
    <details className="panel handoff">
      <summary>
        <Users size={19} />
        照顧交接
        <ChevronDown size={18} />
      </summary>
      {!handoffTypes.some((type) => latest.has(type)) && <p className="helper pb-3">今天尚無交接紀錄</p>}
      {handoffTypes.map((type, i) => {
        const r = latest.get(type);
        if (!r) return null;
        const time = new Date(getRecordTargetTs(r)).toLocaleTimeString('zh-TW', {
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        });
        const detail =
          type === 'feeding'
            ? (r.milkType === 'breast' ? '母奶 ' : '配方 ') + (r.amount ?? '—') + ' ml'
            : type === 'sleep'
              ? r.endTimestamp
                ? '已起床'
                : r.amount
                  ? r.amount + ' 分鐘'
                  : '睡眠中'
              : [r.label, r.amount != null ? r.amount + (type === 'babyfood' ? ' g' : r.subType || '') : ''].join(' ');
        return (
          <div key={type} className="handoff-line">
            <strong>{['餵奶', '睡眠', '副食品', '用藥'][i]}</strong>
            <div>
              {detail}
              <p className="helper">
                {time} · {r.deviceName || '未命名裝置'}
              </p>
            </div>
          </div>
        );
      })}
    </details>
  );
}
