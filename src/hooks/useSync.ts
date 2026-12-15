import { useState, useEffect, useCallback, useRef } from 'react';
import type { BabyInfo } from '../types';
import { exchange } from '../db/sync';

export function useSync(info: BabyInfo | null, showToast: (s: string) => void, ready: boolean) {
  const url = info?.syncUrl?.trim().replace(/\/+$/, '') || '';
  const secret = info?.syncSecret || '';
  const isConnected = !!(ready && url && secret);
  const [isSyncing, setBusy] = useState(false);
  const [syncError, setError] = useState<string | null>(null);
  const [lastSync, setLast] = useState<number>();
  const [offline, setOffline] = useState(!navigator.onLine);
  const request = useRef<(download: boolean, silent: boolean) => void>(() => {});
  const fullSync = useCallback((silent = false) => request.current(false, silent), []);
  const forceFullSync = useCallback(() => request.current(true, false), []);
  useEffect(() => {
    let stopped = false,
      running = false,
      queued = false,
      attempts = 0;
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController | undefined;
    async function run(download: boolean, silent: boolean) {
      if (!isConnected || stopped || !navigator.onLine) return;
      if (running) {
        queued = true;
        return;
      }
      clearTimeout(timer);
      running = true;
      setBusy(true);
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 30000);
      try {
        const at = await exchange(url, secret, download, controller.signal);
        if (stopped) return;
        attempts = 0;
        setError(null);
        setLast(at);
        if (!silent) showToast(download ? '已下載，保留本機待上傳紀錄' : '同步完成');
      } catch (err) {
        if (stopped) return;
        const denied = err instanceof Error && err.message === 'HTTP 401';
        setError(denied ? '請檢查同步密碼' : '同步失敗');
        if (!silent) showToast('同步失敗，本機紀錄仍保留');
        if (!denied && !download && attempts++ < 3) timer = setTimeout(auto, 3000 * 2 ** attempts);
      } finally {
        clearTimeout(timeout);
        running = false;
        if (!stopped) {
          setBusy(false);
          if (queued) {
            queued = false;
            auto();
          }
        }
      }
    }
    function auto() {
      void run(false, true);
    }
    function visible() {
      if (document.visibilityState === 'visible') auto();
    }
    function network() {
      setOffline(!navigator.onLine);
      auto();
    }
    request.current = run;
    timer = setTimeout(() => {
      setLast(undefined);
      setError(null);
      setBusy(false);
      auto();
    }, 400);
    const poll = setInterval(visible, 60000);
    window.addEventListener('online', network);
    window.addEventListener('offline', network);
    document.addEventListener('visibilitychange', visible);
    return () => {
      stopped = true;
      controller?.abort();
      clearTimeout(timer);
      clearInterval(poll);
      window.removeEventListener('online', network);
      window.removeEventListener('offline', network);
      document.removeEventListener('visibilitychange', visible);
    };
  }, [url, secret, isConnected, showToast]);
  return { isConnected, isSyncing, syncError, fullSync, forceFullSync, lastSync, offline };
}
