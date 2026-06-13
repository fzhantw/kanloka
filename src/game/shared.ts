/**
 * 遊戲層共用：Sampler / SwingHistory 全 app 單例 + 甩動擷取流程。
 * 直接複用 M1 模組，不改既有介面。
 */

import { Sampler } from '../sensor/sampler';
import { SwingDetector } from '../sensor/swing';
import { computeMetrics } from '../analysis/metrics';
import { normalizeSwing } from '../analysis/normalize';
import { SwingHistory, makeSampleSlice } from '../store/history';
import { BattleAudio } from './audio';
import { getSettings } from './settings';

export const sampler = new Sampler();
/** 與 Swing Lab 同一個 storage key —— Lab 累積的歷史就是遊戲的個人校準 */
export const history = new SwingHistory();
/** 全 app 單例：iOS 需在 user gesture 內 unlock（calibrate / launch 點擊） */
export const audio = new BattleAudio();

export const isDebug = new URLSearchParams(location.search).has('debug');

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

export interface CapturedSwing {
  valid: boolean;
  /** 正規化 0–1 */
  power: number;
  twist: number;
  /** yaw 絕對值（deg），可能為 null */
  angle: number | null;
  powerRaw: number;
  twistRaw: number;
  calibrated: boolean;
}

/**
 * 開 1.5s 偵測窗擷取一次甩動，結果照樣寫入歷史（含無效甩動）。
 * 回傳前不做保底 —— 保底參數是 launch 階段的職責。
 */
export function captureSwing(): Promise<CapturedSwing> {
  return new Promise((resolve) => {
    const detector = new SwingDetector(sampler);
    detector.arm((d) => {
      const m = computeMetrics(d);
      const n = normalizeSwing(
        m.powerRaw,
        m.twistRaw,
        history.validPowerRaws(),
        history.validTwistRaws(),
      );
      history.add({
        valid: d.valid,
        powerRaw: r3(m.powerRaw),
        angle: m.angle == null ? null : r3(m.angle),
        twistRaw: r3(m.twistRaw),
        power: r3(n.power),
        twist: r3(n.twist),
        calibrated: n.calibrated,
        peakMeanAccel: r3(d.peakMeanAccel),
        sampleRateHz: sampler.measuredHz(),
        peakDurationMs: d.peakEnd - d.peakStart,
        samples: makeSampleSlice(d.samples, d.peakStart, d.peakEnd),
      });
      // 靈敏度只套在「用於入場」的輸出，不動歷史記錄的正規化值
      const sens = getSettings().sensitivity;
      const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
      resolve({
        valid: d.valid,
        power: clamp01(n.power * sens),
        twist: clamp01(n.twist * sens),
        angle: m.angle,
        powerRaw: m.powerRaw,
        twistRaw: m.twistRaw,
        calibrated: n.calibrated,
      });
    });
  });
}

/** 最近一筆樣本的 yaw（deg），無資料為 null —— 倒數開始時記基準用 */
export function latestYaw(): number | null {
  const recent = sampler.getRecent(500);
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i].orientAlpha != null) return recent[i].orientAlpha;
  }
  return null;
}

/** 圓形角度差：a - b，回傳 [-180, 180) */
export function signedAngleDiffDeg(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

/** 倒數工具：每秒回呼一次（n, n-1, ..., 1），結束後 resolve */
export function countdown(seconds: number, onTick: (remaining: number) => void): Promise<void> {
  return new Promise((resolve) => {
    let remaining = seconds;
    onTick(remaining);
    const timer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(timer);
        resolve();
      } else {
        onTick(remaining);
      }
    }, 1000);
  });
}
