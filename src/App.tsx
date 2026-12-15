import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from 'react';
import type { Record, TabType, RecordType, RecordFormData } from './types';
import { useBabyInfo } from './hooks/useBabyInfo';
import { useRecords } from './hooks/useRecords';
import { useSync } from './hooks/useSync';
import { isSameDay, getYesterdayDateString, getRecordTargetTs, buildSleepNote } from './utils/dateUtils';
import { BackupPanel } from './components/Settings/BackupPanel';
import { QuickRecord, Handoff } from './components/Home/QuickRecord';
import { House, ChartColumn, BookOpen, Settings, Plus, Moon, Sun } from 'lucide-react';
import { SummaryCards } from './components/Stats/SummaryCards';
const StatsTab = lazy(() => import('./components/Stats/StatsTab').then((m) => ({ default: m.StatsTab })));
import { RecordForm } from './components/Records/RecordForm';
import { RecordList } from './components/Records/RecordList';
import { SettingsPanel } from './components/Settings/SettingsPanel';
import { SyncStatus } from './components/Layout/SyncStatus';
import { BottomSheet } from './components/Layout/BottomSheet';
import { SleepBanner } from './components/Layout/SleepBanner';
import { ConfirmDialog } from './components/Layout/ConfirmDialog';

import { FeedCountdown } from './components/Home/FeedCountdown';
import { RecordsPage } from './components/Records/RecordsPage';

const MS_PER_DAY = 86400000;
const MS_PER_MIN = 60000;
const PULL_THRESHOLD = 80; // 下拉超過這個距離才觸發同步

// 表單類型選擇器提供的類型，只記這幾種（疫苗/奶粉罐從別的頁面進來，不在表單裡）
const FORM_TYPES: RecordType[] = ['feeding', 'sleep', 'babyfood', 'temperature', 'growth', 'medication'];
const readLastType = (): RecordType | undefined => {
  const saved = localStorage.getItem('last-record-type') as RecordType | null;
  return saved && FORM_TYPES.includes(saved) ? saved : undefined;
};

function App() {
  // --- States & Hooks ---
  const { babyInfo, setBabyInfo, profileError } = useBabyInfo();
  const { records, isLoading, write, pending, failed } = useRecords();
  const [currentTab, setCurrentTab] = useState<TabType>('home');
  const [toast, setToast] = useState<{ msg: string; undo?: () => void } | null>(null);
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('dark-mode');
    if (saved !== null) return saved === '1';
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  const [filter, setFilter] = useState<'all' | RecordType>('all');
  const [searchDate, setSearchDate] = useState<string>(new Date().toLocaleDateString('en-CA'));
  const activeSleep = useMemo(
    () => records.find((r) => r.type === 'sleep' && !r.endTimestamp && !r.isDeleted && !r.amount) ?? null,
    [records],
  );
  const [isEditing, setIsEditing] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [formDefaultType, setFormDefaultType] = useState<RecordType | undefined>();
  const [lastType, setLastType] = useState<RecordType | undefined>(readLastType);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [showSyncGuide, setShowSyncGuide] = useState(() => !localStorage.getItem('sync-guide-dismissed'));
  const [isPulling, setIsPulling] = useState(false);
  // 下拉刷新：手指還按著時的位移，用來讓指示器跟著手走
  const [pullDistance, setPullDistance] = useState(0);

  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showToast = useCallback((msg: string, undo?: () => void) => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToast({ msg, undo });
    toastTimerRef.current = setTimeout(() => setToast(null), undo ? 8000 : 2500);
  }, []);

  const haptic = useCallback((ms = 10) => {
    try {
      navigator.vibrate?.(ms);
    } catch {
      /* 裝置不支援震動就算了 */
    }
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      localStorage.setItem('dark-mode', darkMode ? '1' : '0');
    } catch {
      showToast('無法儲存顯示偏好');
    }
    // 深色模式是 class 驅動（不跟隨系統），所以狀態列顏色要自己同步，
    // 兩個 theme-color meta 都寫同一值，瀏覽器挑到哪個都對
    document
      .querySelectorAll('meta[name="theme-color"]')
      .forEach((m) => m.setAttribute('content', darkMode ? '#1e293b' : '#ffffff'));
  }, [darkMode, showToast]);

  const { isConnected, isSyncing, syncError, fullSync, forceFullSync, lastSync, offline } = useSync(
    babyInfo,
    showToast,
    !isLoading && !failed,
  );

  const pullYRef = useRef<number | null>(null);
  const pullHapticRef = useRef(false);
  const saving = useRef(false);
  const [busy, setBusy] = useState(false);
  const [duplicate, setDuplicate] = useState<{ row: Record; proceed: () => void }>();
  const dirty = useRef(false);
  const editVersion = useRef<number | undefined>(undefined);
  const closeForm = () => {
    if (saving.current || (dirty.current && !window.confirm('放棄尚未儲存的內容？'))) return;
    dirty.current = false;
    setShowForm(false);
    setIsEditing(null);
    setFormDefaultType(undefined);
  };
  async function persist(rows: Record[], mode: 'add' | 'edit' | 'import' = 'edit') {
    if (saving.current) return false;
    saving.current = true;
    setBusy(true);
    try {
      await write(rows, mode);
      fullSync(true);
      return true;
    } catch {
      showToast('儲存失敗，請確認空間與最新紀錄後重試');
      return false;
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  // --- Derived Data (Stats) ---
  const stats = useMemo(() => {
    const dayRecords = records.filter((r) => !r.isDeleted && isSameDay(getRecordTargetTs(r), searchDate));
    const yesterdayDate = getYesterdayDateString(searchDate);
    const yesterdayRecords = records.filter((r) => !r.isDeleted && isSameDay(getRecordTargetTs(r), yesterdayDate));

    const milkTotal = dayRecords.reduce((acc, curr) => acc + (curr.type === 'feeding' ? curr.amount || 0 : 0), 0);
    const sleepMins = dayRecords.reduce((acc, curr) => acc + (curr.type === 'sleep' ? curr.amount || 0 : 0), 0);
    const maxSleepSession = dayRecords
      .filter((r) => r.type === 'sleep')
      .reduce((max, r) => Math.max(max, r.amount || 0), 0);

    const yMilkTotal = yesterdayRecords.reduce(
      (acc, curr) => acc + (curr.type === 'feeding' ? curr.amount || 0 : 0),
      0,
    );
    const ySleepMins = yesterdayRecords.reduce((acc, curr) => acc + (curr.type === 'sleep' ? curr.amount || 0 : 0), 0);

    const latestGrowth = records.find((r) => !r.isDeleted && r.type === 'growth');
    const daysSinceGrowth = latestGrowth
      ? Math.floor((new Date(searchDate).getTime() - latestGrowth.timestamp) / MS_PER_DAY)
      : null;

    const tempRecords = dayRecords.filter((r) => r.type === 'temperature');
    const maxTemp = tempRecords.length > 0 ? Math.max(...tempRecords.map((r) => r.amount || 0)) : null;

    const dailySolidFoodGrams = dayRecords
      .filter((r) => r.type === 'babyfood')
      .reduce((acc, r) => acc + (r.amount || 0), 0);

    const dailyMedRecords = dayRecords.filter((r) => r.type === 'medication').sort((a, b) => b.timestamp - a.timestamp);

    return {
      milkTotal,
      sleepH: Math.floor(sleepMins / 60),
      sleepM: sleepMins % 60,
      maxSleepSession,
      latestGrowth,
      daysSinceGrowth,
      maxTemp,
      tempCount: tempRecords.length,
      dailySolidFoodGrams,
      dailyMedRecords,
      yesterday: {
        milkTotal: yMilkTotal,
        sleepMins: ySleepMins,
      },
    };
  }, [records, searchDate]);

  const solidFoodLabels = useMemo(() => {
    const seen = new Set<string>();
    return records
      .filter((r) => !r.isDeleted && r.type === 'babyfood' && r.label)
      .sort((a, b) => b.timestamp - a.timestamp)
      .reduce<string[]>((acc, r) => {
        const name = r.label!;
        if (!seen.has(name)) {
          seen.add(name);
          acc.push(name);
        }
        return acc;
      }, []);
  }, [records]);

  const medicationLabels = useMemo(() => {
    const seen = new Set<string>();
    return records
      .filter((r) => !r.isDeleted && r.type === 'medication' && r.label)
      .sort((a, b) => b.timestamp - a.timestamp)
      .reduce<string[]>((acc, r) => {
        const name = r.label!;
        if (!seen.has(name)) {
          seen.add(name);
          acc.push(name);
        }
        return acc;
      }, []);
  }, [records]);

  // --- Actions ---
  const myDevice = babyInfo?.deviceName || '';

  const handleStartSleep = async (time: string) => {
    if (activeSleep) return;
    const st = new Date(time).getTime();
    if (isNaN(st)) return;
    const newRec: Record = {
      id: crypto.randomUUID(),
      type: 'sleep',
      time: new Date(st).toLocaleString('zh-TW'),
      timestamp: st,
      amount: 0,
      note: '睡覺中...',
      updatedAt: Date.now(),
      deviceName: myDevice,
    };
    if (!(await persist([newRec], 'add'))) return;
    dirty.current = false;
    closeForm();
    haptic();
    showToast('開始紀錄睡眠 😴');
  };

  const handleFinishSleep = async () => {
    if (!activeSleep) return;
    const nowTs = Date.now();
    const diffMins = Math.floor((nowTs - activeSleep.timestamp) / MS_PER_MIN);
    const updatedRec: Record = {
      ...activeSleep,
      time: new Date(nowTs).toLocaleString('zh-TW'),
      endTimestamp: nowTs,
      amount: diffMins,
      note: buildSleepNote(activeSleep.timestamp, nowTs, activeSleep.note),
      updatedAt: nowTs,
    };
    if (!(await persist([{ ...updatedRec, deviceName: myDevice }]))) return;
    haptic(20);
    showToast('寶寶起床了 ☀️ 紀錄已存檔');
  };

  const handleSaveRecord = async (recordData: RecordFormData, approved = false) => {
    const ts = new Date(recordData.recordTime).getTime();
    let fAm = recordData.amount;
    const fEnd = recordData.recordEndTime ? new Date(recordData.recordEndTime).getTime() : undefined;
    let fNt = recordData.note;
    let fTime = new Date(ts).toLocaleString('zh-TW');

    if (recordData.type === 'sleep' && fEnd) {
      fAm = Math.max(0, Math.round((fEnd - ts) / MS_PER_MIN));
      fTime = new Date(fEnd).toLocaleString('zh-TW');
      fNt = buildSleepNote(ts, fEnd, recordData.note);
    }

    const base: Partial<Record> = {
      type: recordData.type,
      note: fNt,
      time: fTime,
      timestamp: ts,
      endTimestamp: fEnd,
      milkType: recordData.milkType,
      amount: fAm,
      weight: recordData.weight,
      height: recordData.height,
      subType: recordData.subType,
      label: recordData.label,
      ingredients: recordData.ingredients,
      updatedAt: Date.now(),
      deviceName: myDevice,
    };

    if (!Number.isFinite(ts) || (fEnd !== undefined && (!Number.isFinite(fEnd) || fEnd < ts))) {
      showToast('請確認開始與結束時間');
      return;
    }
    if (recordData.type === 'feeding' && !(Number(recordData.amount) > 0)) {
      showToast('請填寫奶量');
      return;
    }
    if (isEditing) {
      const target = records.find((r) => r.id === isEditing);
      if (!target || target.isDeleted) {
        showToast('此紀錄已刪除');
        return;
      }
      if (target.updatedAt !== editVersion.current) {
        showToast('此紀錄已在別處更新，請重新開啟確認');
        return;
      }
      if (!(await persist([{ ...target, ...base }]))) return;
      showToast('已儲存修改');
    } else {
      const match = records.find(
        (r) =>
          !r.isDeleted &&
          r.type === recordData.type &&
          Math.abs(ts - r.timestamp) <= 5 * MS_PER_MIN &&
          r.amount === base.amount &&
          r.milkType === base.milkType &&
          r.label === base.label &&
          r.subType === base.subType &&
          r.weight === base.weight &&
          r.height === base.height,
      );
      if (!approved && match) {
        setDuplicate({ row: match, proceed: () => void handleSaveRecord(recordData, true) });
        return;
      }
      const row = { ...base, id: crypto.randomUUID() } as Record;
      if (!(await persist([row], 'add'))) return;
      showToast('已儲存至本機', async () => {
        if (await persist([{ ...row, isDeleted: true, updatedAt: Date.now() }])) showToast('已復原');
      });
    }
    if (FORM_TYPES.includes(recordData.type)) {
      setLastType(recordData.type);
      try {
        localStorage.setItem('last-record-type', recordData.type);
      } catch {
        /* preference is optional */
      }
    }
    dirty.current = false;
    closeForm();
    haptic();
  };

  const handleDeleteRecord = (id: string) => {
    setDeleteTarget(id);
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const target = records.find((r) => r.id === deleteTarget);
    if (!target) return;
    const updatedRec = { ...target, isDeleted: true, updatedAt: Date.now() };
    if (!(await persist([updatedRec]))) return;
    haptic(15);
    setDeleteTarget(null);

    const undoDelete = async () => {
      const restored = { ...target, isDeleted: false, updatedAt: Date.now() };
      if (!(await persist([restored]))) return;
      showToast('已復原 ✅');
    };
    showToast('已刪除 🗑️', undoDelete);
  };

  const handleAddVaccine = (items: Omit<Record, 'id' | 'time' | 'updatedAt'>[]) =>
    persist(
      items.map((data) => ({
        ...data,
        id: crypto.randomUUID(),
        time: new Date(data.timestamp).toLocaleString('zh-TW'),
        deviceName: myDevice,
      })),
      'add',
    );

  const handleMarkVaccineDone = async (record: Record, actualDate: number) => {
    const updatedRec = { ...record, endTimestamp: actualDate, updatedAt: Date.now() };
    if (!(await persist([{ ...updatedRec, deviceName: myDevice }]))) return false;
    haptic();
    showToast(`${record.subType} ${record.label} 已施打 ✅`);
    return true;
  };

  const handleEditVaccine = async (
    record: Record,
    newEndTimestamp: number,
    newNote: string,
    newSubType: string,
    newLabel: string,
    newAmount?: number,
  ) => {
    const updatedRec = {
      ...record,
      endTimestamp: newEndTimestamp,
      note: newNote,
      subType: newSubType,
      label: newLabel,
      amount: newAmount,
      updatedAt: Date.now(),
    };
    if (!(await persist([{ ...updatedRec, deviceName: myDevice }]))) return false;
    haptic();
    showToast(`${record.subType} ${record.label} 已更新 ✅`);
    return true;
  };

  const handleEditPendingVaccine = async (
    record: Record,
    newTimestamp: number,
    newNote: string,
    newSubType: string,
    newLabel: string,
  ) => {
    const updatedRec = {
      ...record,
      timestamp: newTimestamp,
      note: newNote,
      subType: newSubType,
      label: newLabel,
      updatedAt: Date.now(),
    };
    if (!(await persist([{ ...updatedRec, deviceName: myDevice }]))) return false;
    haptic();
    showToast(`${record.subType} ${record.label} 預約已更新 ✅`);
    return true;
  };

  const handleUpdateIngredients = async (label: string, newIngredients: string[]) => {
    const now = Date.now();
    const updatedRecords = records.map((r) =>
      r.type === 'babyfood' && !r.isDeleted && r.label === label
        ? { ...r, ingredients: newIngredients, updatedAt: now }
        : r,
    );
    return persist(updatedRecords.filter((r, i) => r !== records[i]));
  };

  const handleRenameFood = async (oldLabel: string, newLabel: string) => {
    if (oldLabel === newLabel) return true;
    const now = Date.now();
    const updatedRecords = records.map((r) =>
      r.type === 'babyfood' && !r.isDeleted && r.label === oldLabel ? { ...r, label: newLabel, updatedAt: now } : r,
    );
    if (!(await persist(updatedRecords.filter((r, i) => r !== records[i])))) return false;

    showToast('名稱已更新 ✅');
    return true;
  };

  const handlePullRefresh = useCallback(() => {
    if (isPulling || !isConnected) return;
    setIsPulling(true);
    fullSync(true);
    setTimeout(() => setIsPulling(false), 1500);
  }, [isPulling, isConnected, fullSync]);

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const rd = new FileReader();
    rd.onload = (ev) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const MAX = 300;
        let w = img.width;
        let h = img.height;
        if (w > h) {
          if (w > MAX) {
            h *= MAX / w;
            w = MAX;
          }
        } else {
          if (h > MAX) {
            w *= MAX / h;
            h = MAX;
          }
        }
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, w, h);
        if (!babyInfo || !setBabyInfo({ ...babyInfo, avatar: canvas.toDataURL('image/jpeg', 0.7) })) return;
        showToast('頭像更換成功 📸');
      };
      img.src = ev.target?.result as string;
    };
    rd.readAsDataURL(f);
  };

  const isTodaySearch = searchDate === new Date().toLocaleDateString('en-CA');

  const [setupName, setSetupName] = useState('');
  const [setupBirthday, setSetupBirthday] = useState('');

  if (failed)
    return (
      <main role="alert" className="panel">
        無法讀取本機資料，請勿清除瀏覽資料。
        <button className="secondary" onClick={() => location.reload()}>
          重新載入
        </button>
      </main>
    );
  if (!babyInfo) {
    return (
      <div className="min-h-screen bg-indigo-50 dark:bg-slate-900 flex items-center justify-center p-6 text-center">
        <div className="max-w-md w-full bg-white dark:bg-slate-800 rounded-3xl shadow-2xl p-8 space-y-8 border border-slate-200 dark:border-slate-700">
          <h1 className="text-3xl font-bold text-slate-900 dark:text-white">育兒助手</h1>
          {profileError && <p role="alert">{profileError}</p>}
          <div className="space-y-5 text-left">
            <input
              type="text"
              value={setupName}
              onChange={(e) => setSetupName(e.target.value)}
              className="w-full p-5 bg-slate-50 dark:bg-slate-700 dark:text-slate-200 border-none rounded-2xl outline-none focus:ring-4 focus:ring-indigo-500/10"
              aria-label="寶寶名字"
              placeholder="請輸入名字"
            />
            <input
              type="date"
              aria-label="出生日期"
              value={setupBirthday}
              onChange={(e) => setSetupBirthday(e.target.value)}
              className="w-full p-5 bg-slate-50 dark:bg-slate-700 dark:text-slate-200 border-none rounded-2xl outline-none focus:ring-4 focus:ring-indigo-500/10"
            />
          </div>
          <button
            onClick={() => {
              if (setupName && setupBirthday) setBabyInfo({ name: setupName, birthday: setupBirthday });
            }}
            className="w-full bg-indigo-600 text-white py-6 rounded-3xl shadow-xl active:scale-95 transition-all text-xl"
          >
            開始使用
          </button>
        </div>
      </div>
    );
  }

  const babyAge = (() => {
    const birth = new Date(babyInfo.birthday);
    const totalDays = Math.floor((Date.now() - birth.getTime()) / MS_PER_DAY);
    const years = Math.floor(totalDays / 365);
    const weeks = Math.floor((totalDays % 365) / 7);
    const days = (totalDays % 365) % 7;
    return {
      text: `${years > 0 ? years + '歲 ' : ''}${weeks > 0 ? weeks + '週 ' : ''}${days}天`,
      days: totalDays,
    };
  })();

  return (
    <div className="min-h-screen bg-[#F8FAFC] dark:bg-slate-900 pb-32 text-slate-800 dark:text-slate-200 transition-colors duration-300">
      {profileError && (
        <p role="alert" className="panel">
          {profileError}
        </p>
      )}
      {toast && (
        <div
          role="status"
          className="fixed bottom-[calc(9rem+env(safe-area-inset-bottom))] left-1/2 -translate-x-1/2 z-[300] w-max max-w-[94vw] animate-in fade-in slide-in-from-bottom-4 duration-300"
        >
          <div className="bg-slate-900/95 backdrop-blur-md text-white px-6 py-3.5 rounded-full shadow-2xl text-[11px] border border-white/10 uppercase flex items-center gap-3">
            <span>{toast.msg}</span>
            {toast.undo && (
              <button
                onClick={() => {
                  toast.undo?.();
                  setToast(null);
                }}
                className="text-indigo-300 underline underline-offset-2 active:text-white transition-colors"
              >
                復原
              </button>
            )}
          </div>
        </div>
      )}
      <header className="bg-white/90 dark:bg-slate-800/90 backdrop-blur-2xl sticky top-0 z-50 border-b border-slate-100 dark:border-slate-700 shadow-sm pt-[env(safe-area-inset-top)]">
        <div className="app-width py-3 flex justify-between items-center">
          <div className="flex items-center gap-2 text-left min-w-0">
            <div className="w-12 h-12 rounded-2xl bg-indigo-50 border-4 border-white shadow-lg overflow-hidden flex-shrink-0 flex items-center justify-center active:scale-95 transition-transform">
              {babyInfo.avatar ? (
                <img alt="" src={babyInfo.avatar} className="w-full h-full object-cover" />
              ) : (
                <span className="text-3xl">👶</span>
              )}
            </div>
            <div className="flex flex-col">
              <h1 className="text-2xl font-bold text-slate-900 dark:text-slate-100 tracking-tighter leading-none mb-1.5">
                {babyInfo.name}
              </h1>
              <div className="flex flex-wrap items-center gap-2">
                <span className="bg-indigo-600 text-white px-2.5 py-1 rounded-lg text-xs shadow-md font-semibold">
                  {babyAge.text}
                </span>
                <span className="text-xs text-slate-400 uppercase tracking-widest">第 {babyAge.days} 天</span>
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-2">
            <button
              onClick={() => setDarkMode(!darkMode)}
              aria-label="切換深色模式"
              className="bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 w-11 h-11 rounded-2xl flex items-center justify-center text-sm shadow-xl active:scale-90 transition-all"
            >
              {darkMode ? <Sun size={20} /> : <Moon size={20} />}
            </button>
            <SyncStatus
              connected={isConnected}
              offline={offline}
              busy={isSyncing}
              error={syncError}
              last={lastSync}
              pending={pending}
              onClick={() => setCurrentTab('settings')}
            />
          </div>
        </div>
      </header>

      <main
        className={currentTab === 'home' ? 'app-width pt-4' : 'mx-auto max-w-xl px-4 pt-4'}
        onTouchStart={(e) => {
          const scrollTop = document.documentElement.scrollTop || document.body.scrollTop;
          // 只有已經在最頂端才算下拉手勢，否則這是普通捲動
          pullYRef.current = scrollTop <= 0 && isConnected && !isPulling ? e.touches[0].clientY : null;
          pullHapticRef.current = false;
        }}
        onTouchMove={(e) => {
          if (pullYRef.current === null) return;
          const delta = e.touches[0].clientY - pullYRef.current;
          setPullDistance(Math.max(0, delta));
          // 跨過門檻震一下，告訴使用者「放手就會刷新」
          if (delta > PULL_THRESHOLD && !pullHapticRef.current) {
            pullHapticRef.current = true;
            haptic();
          }
        }}
        onTouchEnd={() => {
          if (pullYRef.current !== null && pullDistance > PULL_THRESHOLD) handlePullRefresh();
          pullYRef.current = null;
          setPullDistance(0);
        }}
      >
        {(isPulling || pullDistance > 0) && (
          <div
            className="flex justify-center items-end overflow-hidden"
            style={{ height: isPulling ? 44 : Math.min(pullDistance * 0.5, 56) }}
          >
            <div className="pb-2" style={{ opacity: isPulling ? 1 : Math.min(1, pullDistance / PULL_THRESHOLD) }}>
              {isPulling ? (
                <div className="w-6 h-6 border-3 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
              ) : (
                <div
                  className={`w-6 h-6 border-3 rounded-full ${
                    pullDistance > PULL_THRESHOLD
                      ? 'border-indigo-200 border-t-indigo-600'
                      : 'border-slate-200 border-t-slate-400'
                  }`}
                  style={{ transform: `rotate(${(pullDistance / PULL_THRESHOLD) * 270}deg)` }}
                />
              )}
            </div>
          </div>
        )}
        {isLoading ? (
          <div className="flex flex-col items-center justify-center py-20 gap-4">
            <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
            <p className="text-xs text-slate-400 uppercase tracking-widest">載入中...</p>
          </div>
        ) : (
          <>
            <SleepBanner startTime={activeSleep?.timestamp ?? null} onFinish={handleFinishSleep} />
            <div key={currentTab} className="animate-in fade-in duration-300">
              {currentTab === 'home' && (
                <>
                  <div className="home-layout">
                    <div className="home-stack">
                      <FeedCountdown
                        records={records}
                        feedIntervalMs={(babyInfo.feedIntervalHours || 4) * 3600000}
                        quietHourStart={babyInfo.quietHourStart}
                        quietHourEnd={babyInfo.quietHourEnd}
                        quietHourDisabled={babyInfo.quietHourDisabled}
                      />

                      <QuickRecord
                        records={records}
                        sleep={!!activeSleep}
                        feed={(last) => {
                          if (!last?.amount) {
                            setFormDefaultType('feeding');
                            setShowForm(true);
                            return;
                          }
                          void handleSaveRecord({
                            type: 'feeding',
                            amount: last.amount,
                            milkType: last.milkType || 'formula',
                            note: '',
                            recordTime: new Date().toISOString(),
                          });
                        }}
                        toggle={() => (activeSleep ? handleFinishSleep() : handleStartSleep(new Date().toISOString()))}
                        food={() => {
                          setFormDefaultType('babyfood');
                          setShowForm(true);
                        }}
                      />
                      <Handoff records={records} />
                      {showSyncGuide && !isConnected && (
                        <div className="sync-guide">
                          <button onClick={() => setCurrentTab('settings')}>設定家庭同步</button>
                          <button
                            aria-label="關閉同步提示"
                            onClick={() => {
                              setShowSyncGuide(false);
                              localStorage.setItem('sync-guide-dismissed', '1');
                            }}
                          >
                            ×
                          </button>
                        </div>
                      )}
                    </div>
                    <div className="home-stack">
                      <SummaryCards
                        searchDate={searchDate}
                        setSearchDate={setSearchDate}
                        isTodaySearch={isTodaySearch}
                        stats={stats}
                        dailySolidFoodGrams={stats.dailySolidFoodGrams}
                        dailyMedCount={stats.dailyMedRecords.length}
                        dailyMedRecords={stats.dailyMedRecords}
                      />

                      <RecordList
                        records={records}
                        searchDate={searchDate}
                        filter={filter}
                        setFilter={setFilter}
                        onEdit={(r) => {
                          editVersion.current = r.updatedAt;
                          setIsEditing(r.id);
                          setShowForm(true);
                        }}
                        onDelete={handleDeleteRecord}
                      />
                    </div>
                  </div>
                </>
              )}

              {currentTab === 'stats' && (
                <Suspense
                  fallback={
                    <div className="flex justify-center py-20">
                      <div className="w-8 h-8 border-4 border-indigo-200 border-t-indigo-600 rounded-full animate-spin" />
                    </div>
                  }
                >
                  <StatsTab records={records} />
                </Suspense>
              )}

              {currentTab === 'settings' && (
                <SettingsPanel
                  babyInfo={babyInfo}
                  setBabyInfo={setBabyInfo}
                  backupPanel={
                    <BackupPanel
                      info={babyInfo}
                      records={records}
                      dark={darkMode}
                      restore={async (data) => {
                        if (data.records.length && !(await persist(data.records, 'import'))) return false;
                        if (data.baby && !setBabyInfo({ ...babyInfo, ...data.baby })) return false;
                        if (data.dark !== undefined) setDarkMode(data.dark);
                        showToast('已還原 ' + data.records.length + ' 筆紀錄');
                        return true;
                      }}
                    />
                  }
                  clearRecords={() =>
                    void persist(
                      records
                        .filter((r) => !r.isDeleted)
                        .map((r) => ({ ...r, isDeleted: true, updatedAt: Date.now() })),
                    )
                  }
                  isConnected={isConnected}
                  isSyncing={isSyncing}
                  syncError={syncError}
                  onFullSync={() => fullSync()}
                  onForceFullSync={forceFullSync}
                  status={
                    offline
                      ? '離線'
                      : syncError ||
                        (isSyncing
                          ? '同步中'
                          : pending
                            ? '待上傳 ' + pending + ' 筆'
                            : lastSync
                              ? '已同步'
                              : '尚未同步')
                  }
                  onImageUpload={handleImageUpload}
                />
              )}

              {currentTab === 'records' && babyInfo && (
                <RecordsPage
                  records={records}
                  babyInfo={babyInfo}
                  isConnected={isConnected}
                  onUpdateIngredients={handleUpdateIngredients}
                  onRenameFood={handleRenameFood}
                  onAddVaccine={handleAddVaccine}
                  onMarkVaccineDone={handleMarkVaccineDone}
                  onEditVaccine={handleEditVaccine}
                  onEditPendingVaccine={handleEditPendingVaccine}
                  onDeleteVaccine={handleDeleteRecord}
                  onFormulaAdd={(data) => {
                    const nowTs = Date.now();
                    const newRec = {
                      ...data,
                      id: crypto.randomUUID(),
                      time: new Date(data.timestamp).toLocaleString('zh-TW'),
                      updatedAt: nowTs,
                      deviceName: myDevice,
                    };
                    return persist([newRec], 'add');
                  }}
                  onFormulaUpdate={async (record) => {
                    const ok = await persist([{ ...record, deviceName: myDevice, updatedAt: Date.now() }]);
                    if (ok) showToast('已儲存修改');
                    return ok;
                  }}
                  onFormulaDelete={handleDeleteRecord}
                />
              )}
            </div>
          </>
        )}
      </main>

      <nav
        aria-label="主選單"
        className="fixed bottom-0 w-full bg-white/95 dark:bg-slate-800/95 backdrop-blur-xl border-t border-slate-100 dark:border-slate-700 px-6 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-4 z-50 shadow-[0_-10px_25px_-5px_rgba(0,0,0,0.05)]"
      >
        <div className="max-w-md mx-auto flex justify-between items-center relative">
          {[
            { id: 'home', label: '首頁', Icon: House },
            { id: 'stats', label: '統計', Icon: ChartColumn },
            { id: 'add', label: '新增紀錄', Icon: Plus },
            { id: 'records', label: '管理', Icon: BookOpen },
            { id: 'settings', label: '設定', Icon: Settings },
          ].map(({ id, label, Icon }) =>
            id === 'add' ? (
              <button
                key={id}
                className="add-main"
                aria-label={label}
                disabled={busy || isLoading}
                onClick={() => {
                  setIsEditing(null);
                  setFormDefaultType(lastType);
                  setShowForm(true);
                }}
              >
                <Icon size={26} />
              </button>
            ) : (
              <button
                key={id}
                aria-current={currentTab === id ? 'page' : undefined}
                onClick={() => {
                  setCurrentTab(id as TabType);
                  window.scrollTo(0, 0);
                }}
              >
                <Icon size={21} />
                {label}
              </button>
            ),
          )}
        </div>
      </nav>

      {/* 全域表單抽屜 */}
      <BottomSheet isOpen={showForm} onClose={closeForm} title={isEditing ? '修改紀錄' : '新增育兒紀錄'}>
        <div
          onChangeCapture={() => {
            dirty.current = true;
          }}
          onClickCapture={(e) => {
            if ((e.target as HTMLElement).closest('button[type="button"]')) dirty.current = true;
          }}
        >
          <RecordForm
            key={isEditing ?? `new-${formDefaultType ?? ''}`}
            isEditing={isEditing}
            records={records}
            onSave={handleSaveRecord}
            onCancel={closeForm}
            activeSleep={activeSleep}
            onStartSleep={handleStartSleep}
            solidFoodLabels={solidFoodLabels}
            medicationLabels={medicationLabels}
            defaultType={formDefaultType}
            busy={busy}
          />
        </div>
      </BottomSheet>

      <ConfirmDialog
        isOpen={!!duplicate}
        title="可能有重複紀錄"
        message={
          duplicate
            ? (duplicate.row.deviceName || '未命名裝置') +
              ' 於 ' +
              new Date(duplicate.row.timestamp).toLocaleString('zh-TW') +
              ' 已有相同類型與數值的紀錄。' +
              (duplicate.row.type === 'feeding' ? duplicate.row.amount + ' ml。' : '') +
              '仍要新增嗎？'
            : ''
        }
        confirmLabel="仍要新增"
        cancelLabel="返回檢查"
        onCancel={() => setDuplicate(undefined)}
        onConfirm={() => {
          setDuplicate(undefined);
          duplicate?.proceed();
        }}
      />
      <ConfirmDialog
        isOpen={deleteTarget !== null}
        title="刪除紀錄"
        message="確定要刪除這筆紀錄嗎？刪除後可在提示消失前復原。"
        confirmLabel="刪除"
        onConfirm={confirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}

export default App;
