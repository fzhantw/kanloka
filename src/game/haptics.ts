/**
 * 震動回饋（Android only）：navigator.vibrate 特徵偵測，iOS 靜默跳過。
 * 受設定頁開關控制。
 */

import { getSettings } from './settings';
import { arTuning } from './ar-tuning';

const supported = typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

function buzz(pattern: number[]): void {
  if (!supported || !getSettings().vibrate) return;
  try {
    navigator.vibrate(pattern);
  } catch {
    /* 某些瀏覽器在背景分頁丟例外，忽略 */
  }
}

export const haptics = {
  hit(impact: number): void {
    buzz(impact >= arTuning.heavyHitImpact ? arTuning.haptics.hitHeavy : arTuning.haptics.hitLight);
  },
  ringOut(): void {
    buzz(arTuning.haptics.ringOut);
  },
  boosted(): void {
    buzz(arTuning.haptics.boosted);
  },
  win(): void {
    buzz(arTuning.haptics.win);
  },
  lose(): void {
    buzz(arTuning.haptics.lose);
  },
};
