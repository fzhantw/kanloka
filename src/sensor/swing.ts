/**
 * 甩動偵測狀態機：idle → armed（開窗 1.5s）→ done（產出 SwingDetection）。
 * 偵測窗內以 120ms 滑動窗對 |acceleration| 做時間積分取峰值區間，
 * 避免 iOS 60Hz 採樣的單點 aliasing。
 */

import { Sampler, type MotionSample } from './sampler';

export const DETECTION_WINDOW_MS = 1500;
export const PEAK_WINDOW_MS = 120;
/** 峰值區間內平均 |a| 低於此值（m/s²）→ 無效甩動。先抓保守值，靠 debug 數據再調 */
export const NOISE_FLOOR_MEAN_ACCEL = 3;

export type SwingPhase = 'idle' | 'armed' | 'done';

export interface SwingDetection {
  valid: boolean;
  windowStart: number;
  windowEnd: number;
  /** 峰值區間（120ms 滑動窗中積分最大的一段） */
  peakStart: number;
  peakEnd: number;
  /** 峰值區間內平均 |a|，用來跟 noise floor 比較 */
  peakMeanAccel: number;
  /** 偵測窗內全部樣本 */
  samples: MotionSample[];
}

export class SwingDetector {
  phase: SwingPhase = 'idle';
  private windowStart = 0;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private sampler: Sampler) {}

  /** 開啟 1.5s 偵測窗；窗關閉時呼叫 onDone */
  arm(onDone: (d: SwingDetection) => void): void {
    if (this.phase === 'armed') return;
    this.phase = 'armed';
    this.windowStart = performance.now();
    this.timer = setTimeout(() => {
      const detection = this.analyze();
      this.phase = 'done';
      onDone(detection);
    }, DETECTION_WINDOW_MS);
  }

  cancel(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.phase = 'idle';
  }

  reset(): void {
    this.cancel();
  }

  getWindowStart(): number {
    return this.windowStart;
  }

  private analyze(): SwingDetection {
    const windowEnd = this.windowStart + DETECTION_WINDOW_MS;
    const samples = this.sampler.getRange(this.windowStart, windowEnd);

    let bestStart = this.windowStart;
    let bestIntegral = 0;
    let bestMean = 0;

    // 對每個樣本起點開 120ms 窗，梯形法積分 |a| dt
    for (let i = 0; i < samples.length; i++) {
      const t0 = samples[i].t;
      const t1 = t0 + PEAK_WINDOW_MS;
      if (t1 > windowEnd) break;
      let integral = 0;
      let span = 0;
      for (let j = i; j + 1 < samples.length && samples[j + 1].t <= t1; j++) {
        const dt = (samples[j + 1].t - samples[j].t) / 1000;
        integral += ((samples[j].accelMag + samples[j + 1].accelMag) / 2) * dt;
        span += dt;
      }
      if (span > 0 && integral > bestIntegral) {
        bestIntegral = integral;
        bestStart = t0;
        bestMean = integral / span;
      }
    }

    return {
      valid: bestMean >= NOISE_FLOOR_MEAN_ACCEL,
      windowStart: this.windowStart,
      windowEnd,
      peakStart: bestStart,
      peakEnd: bestStart + PEAK_WINDOW_MS,
      peakMeanAccel: bestMean,
      samples,
    };
  }
}
