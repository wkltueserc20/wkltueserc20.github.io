import { Baby, Bed, Sunrise, Utensils, ChevronDown, Users } from 'lucide-react';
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

export function Handoff({ records }: { records: Record[] }) {
  return (
    <details className="panel handoff">
      <summary>
        <Users size={19} />
        照顧交接
        <ChevronDown size={18} />
      </summary>
      {(['feeding', 'sleep', 'babyfood', 'medication'] as const).map((type, i) => {
        const r = records.find((x) => x.type === type && !x.isDeleted);
        const time =
          r &&
          new Date(r.endTimestamp || r.timestamp).toLocaleString('zh-TW', {
            month: 'numeric',
            day: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          });
        const detail = !r
          ? '尚無紀錄'
          : type === 'feeding'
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
              {r && (
                <p className="helper">
                  {time} · {r.deviceName || '未命名裝置'}
                </p>
              )}
            </div>
          </div>
        );
      })}
    </details>
  );
}
