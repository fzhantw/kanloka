/**
 * 百分位數正規化：對玩家歷史 powerRaw / twistRaw 取 p5–p95，
 * 線性映射到 0–1 並 clamp。歷史不足 10 筆時用預設曲線常數。
 * 預設常數先放這裡，之後拿 debug 頁的實測分布來調。
 */

export const MIN_HISTORY_FOR_CALIBRATION = 10;

// 預設曲線：依 2026-06-12 iPhone 實測初步定錨 —— 大力甩 powerRaw ≈ 8.3–10.5 m/s、
// twistRaw ≈ 1170–1310 °/s（單軸在 ±8g 飽和，頂端天生壓縮）。
// 低端（輕甩）還沒有實測資料，p5 先用估值，等輕甩 10 次的分布再修。
export const DEFAULT_POWER_P5 = 1.5; // m/s
export const DEFAULT_POWER_P95 = 10.0;
export const DEFAULT_TWIST_P5 = 100; // deg/s
export const DEFAULT_TWIST_P95 = 2000; // 實測大力甩 twistRaw 1010–2110

/**
 * 個人校準的最小跨度：歷史全是同力道時，p5–p95 跨度會縮到只剩感測雜訊，
 * 同樣的甩法會被拉成 0–1 滿幅亂跳（實測 powerRaw 7.79 被映成 0.51、5.80 成 0）。
 * 跨度不足時從 p95 往下展開 —— 保持「玩家的大力甩 ≈ 1.0」，輕甩留在低段。
 */
export const MIN_POWER_SPAN = 4.0; // m/s（約預設曲線跨度的一半）
export const MIN_TWIST_SPAN = 800; // deg/s

const PERCENTILE_LOW = 5;
const PERCENTILE_HIGH = 95;

/** 線性插值百分位數，values 不需預排序 */
export function percentile(values: number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = (p / 100) * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

function clamp01(x: number): number {
  return Math.min(1, Math.max(0, x));
}

function mapRange(value: number, p5: number, p95: number): number {
  if (p95 <= p5) return value >= p95 ? 1 : 0;
  return clamp01((value - p5) / (p95 - p5));
}

export interface NormalizedSwing {
  power: number;
  twist: number;
  /** 本次是否用了個人歷史校準（false = 預設曲線） */
  calibrated: boolean;
}

export function normalizeSwing(
  powerRaw: number,
  twistRaw: number,
  historyPowerRaw: number[],
  historyTwistRaw: number[],
): NormalizedSwing {
  const calibrated = historyPowerRaw.length >= MIN_HISTORY_FOR_CALIBRATION;

  let pLo = DEFAULT_POWER_P5;
  let pHi = DEFAULT_POWER_P95;
  if (calibrated) {
    pHi = percentile(historyPowerRaw, PERCENTILE_HIGH);
    pLo = Math.min(percentile(historyPowerRaw, PERCENTILE_LOW), pHi - MIN_POWER_SPAN);
  }

  let tLo = DEFAULT_TWIST_P5;
  let tHi = DEFAULT_TWIST_P95;
  if (historyTwistRaw.length >= MIN_HISTORY_FOR_CALIBRATION) {
    tHi = percentile(historyTwistRaw, PERCENTILE_HIGH);
    tLo = Math.min(percentile(historyTwistRaw, PERCENTILE_LOW), tHi - MIN_TWIST_SPAN);
  }

  return {
    power: mapRange(powerRaw, pLo, pHi),
    twist: mapRange(twistRaw, tLo, tHi),
    calibrated,
  };
}
