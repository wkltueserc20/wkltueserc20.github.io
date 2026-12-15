import React, { useEffect, useEffectEvent, useRef } from 'react';
import { motion, AnimatePresence, useDragControls, type PanInfo } from 'framer-motion';

interface BottomSheetProps {
  isOpen: boolean;
  onClose: () => void;
  children: React.ReactNode;
  title?: string;
}

// 往下拖超過這個距離、或甩得夠快就關閉
const CLOSE_DISTANCE = 120;
const CLOSE_VELOCITY = 500;

export const BottomSheet: React.FC<BottomSheetProps> = ({ isOpen, onClose, children, title }) => {
  // 只從抓手區啟動拖曳（dragListener={false}），否則內容區的捲動會跟拖曳打架
  const dragControls = useDragControls();

  const sheet = useRef<HTMLDivElement>(null);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (!isOpen) return;
    const trigger = document.activeElement as HTMLElement | null;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const key = crypto.randomUUID();
    history.pushState({ sheet: key }, '');
    const back = () => close();
    function keyboard(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      }
      if (e.key !== 'Tab') return;
      const nodes = Array.from(
        sheet.current?.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,textarea:enabled') ??
          [],
      ).filter((n) => n.getClientRects().length);
      const first = nodes[0],
        last = nodes.at(-1);
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first?.focus();
      }
    }
    sheet.current?.querySelector('button')?.focus();
    window.addEventListener('popstate', back);
    document.addEventListener('keydown', keyboard);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener('keydown', keyboard);
      window.removeEventListener('popstate', back);
      if (history.state?.sheet === key) history.back();
      trigger?.focus();
    };
  }, [isOpen]);

  const handleDragEnd = (_: unknown, info: PanInfo) => {
    if (info.offset.y > CLOSE_DISTANCE || info.velocity.y > CLOSE_VELOCITY) onClose();
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div
          ref={sheet}
          role="dialog"
          aria-modal="true"
          aria-label={title}
          data-bottom-sheet
          className="fixed inset-0 z-[100] flex items-end justify-center"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm"
            onClick={onClose}
          />
          <motion.div
            initial={{ y: '100%' }}
            animate={{ y: 0 }}
            exit={{ y: '100%' }}
            transition={{ type: 'spring', stiffness: 400, damping: 40 }}
            drag="y"
            dragListener={false}
            dragControls={dragControls}
            // 上下都約束在 0，往下用 elastic 近似 1:1 跟手，放手沒過門檻會自己彈回
            dragConstraints={{ top: 0, bottom: 0 }}
            dragElastic={{ top: 0, bottom: 0.9 }}
            onDragEnd={handleDragEnd}
            className="relative w-full max-w-md bg-white dark:bg-slate-800 rounded-t-3xl shadow-2xl max-h-[90dvh] overflow-y-auto overscroll-contain flex flex-col"
          >
            <div
              onPointerDown={(e) => dragControls.start(e)}
              // touch-action: none 這塊才抓得動；內容區不設，留給捲動
              style={{ touchAction: 'none' }}
              className="flex flex-col items-center py-4 sticky top-0 bg-white dark:bg-slate-800 z-10 select-none cursor-grab active:cursor-grabbing"
            >
              <div className="w-12 h-1.5 bg-slate-200 dark:bg-slate-600 rounded-full mb-2" />
              <button
                className="sheet-close"
                aria-label="關閉表單"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={onClose}
              >
                ×
              </button>
              {title && <h3 className="text-sm text-slate-400 uppercase tracking-widest">{title}</h3>}
            </div>
            <div className="px-6 pb-[calc(3rem+env(safe-area-inset-bottom))] overflow-y-auto overscroll-contain">
              {children}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
