import { useRef, useState } from 'react';
import { Download, FileSpreadsheet, Upload } from 'lucide-react';
import { backup, generateCSVString, readImport, planImport, type ImportData } from '../../utils/csvUtils';
import type { BabyInfo, Record } from '../../types';

export function BackupPanel({
  info,
  records,
  dark,
  restore,
}: {
  info: BabyInfo;
  records: Record[];
  dark: boolean;
  restore: (data: ImportData) => Promise<boolean>;
}) {
  const [data, setData] = useState<ImportData>();
  const [error, setError] = useState('');
  const [profile, setProfile] = useState(false);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const plan = planImport(records, data?.records ?? []);
  function download(json: boolean) {
    try {
      const content = json ? backup(records, info, dark) : generateCSVString(records);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([content], { type: json ? 'application/json' : 'text/csv;charset=utf-8' }));
      a.download = 'baby_' + new Date().toISOString().slice(0, 10) + (json ? '.json' : '.csv');
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      setError('');
    } catch {
      setError('無法匯出，請先檢查寶寶資料');
    }
  }
  async function preview(file: File) {
    setError('');
    try {
      const decoded = readImport(await file.text());
      setData(decoded);
      setProfile(false);
      dialog.current?.showModal();
    } catch {
      setError('無法讀取，請使用本程式匯出的 JSON 或 CSV');
    }
  }
  return (
    <section className="space-y-3">
      <h2>備份與還原</h2>
      <p className="helper">JSON 含寶寶資料、偏好及已刪除紀錄，不含同步連線與密碼。請妥善保管檔案。</p>
      <button className="primary w-full" onClick={() => download(true)}>
        <Download />
        完整備份 JSON
      </button>
      <div className="flex gap-2">
        <button className="secondary flex-1" onClick={() => download(false)}>
          <FileSpreadsheet />
          匯出 CSV
        </button>
        <button className="secondary flex-1" onClick={() => input.current?.click()}>
          <Upload />
          匯入檔案
        </button>
      </div>
      <input
        type="file"
        hidden
        ref={input}
        accept=".json,.csv"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void preview(file);
        }}
      />
      {error && <p role="alert">{error}</p>}
      <dialog ref={dialog} aria-label="還原預覽" className="review">
        {data && (
          <div className="space-y-4">
            <h2>還原預覽</h2>
            <p>
              新增 {plan.added} 筆 · 更新 {plan.updated} 筆
            </p>
            <p>
              略過 {plan.skipped} 筆 · 異常 {data.invalid} 筆
            </p>
            <p className="helper">
              依紀錄 ID 合併，只更新較新的版本。含 {plan.changes.filter((r) => r.isDeleted).length}{' '}
              筆刪除標記。若已設定同步，變更也會上傳。
            </p>
            {data.baby && (
              <label className="flex gap-2">
                <input type="checkbox" checked={profile} onChange={(e) => setProfile(e.target.checked)} />
                套用「{data.baby.name}」的寶寶資料與偏好
              </label>
            )}
            {data.invalid > 0 && <p role="alert">檔案含無效或重複資料，請修正後再匯入。</p>}
            <div className="flex gap-3">
              <button className="secondary flex-1" onClick={() => dialog.current?.close()}>
                取消
              </button>
              <button
                className="primary flex-1"
                disabled={busy || !!data.invalid || (!plan.changes.length && !profile)}
                onClick={async () => {
                  setBusy(true);
                  const ok = await restore({
                    records: plan.changes,
                    invalid: 0,
                    baby: profile ? data.baby : undefined,
                    dark: profile ? data.dark : undefined,
                  });
                  setBusy(false);
                  if (!ok) setError('還原失敗，請確認本機資料後重試');
                  dialog.current?.close();
                }}
              >
                確認還原
              </button>
            </div>
          </div>
        )}
      </dialog>
    </section>
  );
}
