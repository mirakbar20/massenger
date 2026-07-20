// ============================================================
// useReduceMotion — single source of truth for "should we animate?"
// ============================================================
//
// Combines the explicit "Уменьшить анимацию" toggle with "Режим энергосбережения"
// so both settings actually suppress motion. Components should gate entering
// animations / decorative transitions on this instead of reading the raw flags.

import { useSettingsStore } from '@/store/useSettingsStore';

export function useReduceMotion(): boolean {
  return useSettingsStore((s) => s.reduceAnimations || s.lowPowerMode);
}

export default useReduceMotion;
