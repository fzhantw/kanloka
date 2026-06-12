/**
 * 訂閱 devicemotion + deviceorientation，ring buffer 保存最近 3 秒原始樣本。
 * iOS 約 60Hz、Android 頻率不定，所有後續計算一律用樣本的 timestamp dt，
 * 不能假設樣本數。
 */

export interface MotionSample {
  /** performance.now() 時間戳（ms） */
  t: number;
  /** 加速度（不含重力；裝置不支援時 fallback 含重力），m/s² */
  ax: number;
  ay: number;
  az: number;
  accelMag: number;
  /** rotationRate，deg/s */
  rotAlpha: number;
  rotBeta: number;
  rotGamma: number;
  rotMag: number;
  /** 該時刻最近一次 deviceorientation 的 alpha（yaw），可能為 null */
  orientAlpha: number | null;
}

export const BUFFER_MS = 3000;
const CAPACITY = 1024; // 3s @ 最高 ~200Hz 也夠

export class Sampler {
  private buf: MotionSample[] = [];
  private head = 0; // 下一個寫入位置（buf 滿了之後循環覆蓋）
  private latestOrientAlpha: number | null = null;
  private sampleListeners: Array<(s: MotionSample) => void> = [];
  private motionHandler = (e: DeviceMotionEvent) => this.onMotion(e);
  private orientHandler = (e: DeviceOrientationEvent) => {
    if (e.alpha != null) this.latestOrientAlpha = e.alpha;
  };
  running = false;

  start(): void {
    if (this.running) return;
    window.addEventListener('devicemotion', this.motionHandler);
    window.addEventListener('deviceorientation', this.orientHandler);
    this.running = true;
  }

  stop(): void {
    if (!this.running) return;
    window.removeEventListener('devicemotion', this.motionHandler);
    window.removeEventListener('deviceorientation', this.orientHandler);
    this.running = false;
  }

  onSample(fn: (s: MotionSample) => void): void {
    this.sampleListeners.push(fn);
  }

  private onMotion(e: DeviceMotionEvent): void {
    // 優先用不含重力的 acceleration；部分 Android 裝置只給 includingGravity
    const a =
      e.acceleration && e.acceleration.x != null
        ? e.acceleration
        : e.accelerationIncludingGravity;
    const r = e.rotationRate;
    const ax = a?.x ?? 0;
    const ay = a?.y ?? 0;
    const az = a?.z ?? 0;
    const rotAlpha = r?.alpha ?? 0;
    const rotBeta = r?.beta ?? 0;
    const rotGamma = r?.gamma ?? 0;
    const sample: MotionSample = {
      t: performance.now(),
      ax,
      ay,
      az,
      accelMag: Math.hypot(ax, ay, az),
      rotAlpha,
      rotBeta,
      rotGamma,
      rotMag: Math.hypot(rotAlpha, rotBeta, rotGamma),
      orientAlpha: this.latestOrientAlpha,
    };
    if (this.buf.length < CAPACITY) {
      this.buf.push(sample);
    } else {
      this.buf[this.head] = sample;
    }
    this.head = (this.head + 1) % CAPACITY;
    for (const fn of this.sampleListeners) fn(sample);
  }

  /** 依時間排序取出 [t0, t1] 區間的樣本 */
  getRange(t0: number, t1: number): MotionSample[] {
    return this.ordered().filter((s) => s.t >= t0 && s.t <= t1);
  }

  /** 最近 durationMs 的樣本（預設整個 buffer 視窗 3 秒） */
  getRecent(durationMs: number = BUFFER_MS): MotionSample[] {
    const cutoff = performance.now() - durationMs;
    return this.ordered().filter((s) => s.t >= cutoff);
  }

  /** 實測採樣率：最近 1 秒收到的樣本數 */
  measuredHz(): number {
    const cutoff = performance.now() - 1000;
    let n = 0;
    for (const s of this.buf) if (s.t >= cutoff) n++;
    return n;
  }

  private ordered(): MotionSample[] {
    if (this.buf.length < CAPACITY) return this.buf;
    return [...this.buf.slice(this.head), ...this.buf.slice(0, this.head)];
  }
}
