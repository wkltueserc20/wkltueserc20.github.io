import { useState, useCallback } from 'react';
import type { BabyInfo } from '../types';

export const useBabyInfo = () => {
  const [babyInfo, setBabyInfo] = useState<BabyInfo | null>(() => {
    try {
      return JSON.parse(localStorage.getItem('baby-info') || 'null');
    } catch {
      return null;
    }
  });

  const [profileError, setError] = useState('');
  const updateBabyInfo = useCallback((info: BabyInfo) => {
    try {
      localStorage.setItem('baby-info', JSON.stringify(info));
      setBabyInfo(info);
      setError('');
      return true;
    } catch {
      setError('無法儲存寶寶資料，請確認裝置儲存空間。');
      return false;
    }
  }, []);
  return { babyInfo, setBabyInfo: updateBabyInfo, profileError };
};
