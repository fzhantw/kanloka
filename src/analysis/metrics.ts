/**
 * 從 SwingDetection 計算三個原始輸入參數：
 *   powerRaw = 峰值區間內 |acceleration| 對時間積分（m/s，近似 Δv）
 *   angle    = 甩出朝向 yaw（deg；無資料為 null）。
 *              峰值瞬間的 orientAlpha 會因快速翻腕出現單樣本跳變
 *              （實測 350°→191°→313°），改取峰值後 100–300ms 手穩定後的圓形平均
 *   twistRaw = 偵測窗內 |rotationRate| 峰值（deg/s）
 */

import type { SwingDetection } from '../sensor/swing';

const ANGLE_SETTLE_FROM_MS = 100; // 峰值區間結束後多久開始取朝向
const ANGLE_SETTLE_TO_MS = 300;

/** 角度的圓形平均（處理 359°/1° 跨界），回傳 0–360 */
function circularMeanDeg(angles: number[]): number {
  let sumSin = 0;
  let sumCos = 0;
  for (const a of angles) {
    const rad = (a * Math.PI) / 180;
    sumSin += Math.sin(rad);
    sumCos += Math.cos(rad);
  }
  const deg = (Math.atan2(sumSin, sumCos) * 180) / Math.PI;
  return (deg + 360) % 360;
}

export interface SwingMetrics {
  powerRaw: number;
  angle: number | null;
  twistRaw: number;
  /** 峰值樣本時刻（|a| 最大的樣本），給高亮與切片用 */
  peakT: number;
}

export function computeMetrics(d: SwingDetection): SwingMetrics {
  const inPeak = d.samples.filter((s) => s.t >= d.peakStart && s.t <= d.peakEnd);

  let powerRaw = 0;
  for (let i = 0; i + 1 < inPeak.length; i++) {
    const dt = (inPeak[i + 1].t - inPeak[i].t) / 1000;
    powerRaw += ((inPeak[i].accelMag + inPeak[i + 1].accelMag) / 2) * dt;
  }

  let peak = inPeak[0] ?? d.samples[0];
  for (const s of inPeak) {
    if (s.accelMag > peak.accelMag) peak = s;
  }

  let twistRaw = 0;
  for (const s of d.samples) {
    if (s.rotMag > twistRaw) twistRaw = s.rotMag;
  }

  const settleAngles = d.samples
    .filter(
      (s) =>
        s.t >= d.peakEnd + ANGLE_SETTLE_FROM_MS &&
        s.t <= d.peakEnd + ANGLE_SETTLE_TO_MS &&
        s.orientAlpha != null,
    )
    .map((s) => s.orientAlpha as number);
  // 峰值落在偵測窗尾端、沒有穩定段可取時，退回峰值樣本的值
  const angle =
    settleAngles.length > 0 ? circularMeanDeg(settleAngles) : (peak?.orientAlpha ?? null);

  return {
    powerRaw,
    angle,
    twistRaw,
    peakT: peak?.t ?? d.peakStart,
  };
}
