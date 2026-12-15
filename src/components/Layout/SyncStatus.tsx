import { CloudCheck, CloudOff, RefreshCw, Smartphone } from 'lucide-react';

export function SyncStatus({
  connected,
  offline,
  busy,
  error,
  last,
  pending,
  onClick,
}: {
  connected: boolean;
  offline: boolean;
  busy: boolean;
  error: string | null;
  last?: number;
  pending: number;
  onClick: () => void;
}) {
  const Icon = !connected
    ? Smartphone
    : offline || error
      ? CloudOff
      : busy || pending || !last
        ? RefreshCw
        : CloudCheck;
  const label = !connected
    ? '僅存本機'
    : offline
      ? '離線'
      : busy
        ? '同步中'
        : error ||
          (pending
            ? '待同步'
            : last
              ? '已同步 ' +
                new Date(last).toLocaleTimeString('zh-TW', { hour12: false, hour: '2-digit', minute: '2-digit' })
              : '等待同步');
  return (
    <button className="sync-state" onClick={onClick} aria-live="polite">
      <Icon size={15} />
      {label}
      {connected && pending > 0 && !busy ? ' · ' + pending + ' 筆待傳' : ''}
    </button>
  );
}
