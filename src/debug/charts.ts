/**
 * Canvas 2D 圖表：即時捲動曲線 + powerRaw 直方圖。
 * 顏色直接讀 tokens.css 的 CSS variables，跟遊戲視覺一致。
 */

import type { MotionSample } from '../sensor/sampler';
import { BUFFER_MS } from '../sensor/sampler';
import { percentile } from '../analysis/normalize';

function cssVar(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function setupCanvas(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
  const ctx = canvas.getContext('2d')!;
  ctx.scale(dpr, dpr);
  return ctx;
}

export interface ChartOverlay {
  /** 偵測窗（開啟中或剛結束都畫），null = 不畫 */
  window: { start: number; end: number; active: boolean } | null;
  /** 峰值區間高亮 */
  peak: { start: number; end: number } | null;
}

const ACCEL_MAX = 40; // m/s²，曲線縱軸上限
const ROT_MAX = 1200; // deg/s

export class RealtimeChart {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = setupCanvas(canvas);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private resize(): void {
    this.ctx = setupCanvas(this.canvas);
    const rect = this.canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
  }

  draw(samples: MotionSample[], overlay: ChartOverlay): void {
    const { ctx, w, h } = this;
    const now = performance.now();
    const t0 = now - BUFFER_MS;
    const x = (t: number): number => ((t - t0) / BUFFER_MS) * w;

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cssVar('--klk-black');
    ctx.fillRect(0, 0, w, h);

    // 偵測窗背景變色
    if (overlay.window) {
      const { start, end, active } = overlay.window;
      ctx.fillStyle = active ? 'rgba(201, 162, 39, 0.14)' : 'rgba(201, 162, 39, 0.06)';
      ctx.fillRect(x(start), 0, x(end) - x(start), h);
    }

    // 峰值區間高亮
    if (overlay.peak) {
      ctx.fillStyle = 'rgba(255, 138, 0, 0.22)';
      ctx.fillRect(x(overlay.peak.start), 0, x(overlay.peak.end) - x(overlay.peak.start), h);
    }

    // 格線（每 0.5s 一條 + 縱軸 1/2、1/4 參考線）
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (let t = Math.ceil(t0 / 500) * 500; t <= now; t += 500) {
      ctx.beginPath();
      ctx.moveTo(x(t), 0);
      ctx.lineTo(x(t), h);
      ctx.stroke();
    }
    for (const f of [0.25, 0.5, 0.75]) {
      ctx.beginPath();
      ctx.moveTo(0, h * f);
      ctx.lineTo(w, h * f);
      ctx.stroke();
    }

    this.drawLine(samples, (s) => s.accelMag / ACCEL_MAX, cssVar('--klk-vermilion-bright'), x);
    this.drawLine(samples, (s) => s.rotMag / ROT_MAX, cssVar('--klk-indigo-bright'), x);

    // 軸標
    ctx.fillStyle = cssVar('--klk-gray-2');
    ctx.font = '9px Inter, sans-serif';
    ctx.fillText(`${ACCEL_MAX} m/s² · ${ROT_MAX} °/s`, 6, 12);
  }

  private drawLine(
    samples: MotionSample[],
    value: (s: MotionSample) => number,
    color: string,
    x: (t: number) => number,
  ): void {
    if (samples.length < 2) return;
    const { ctx, h } = this;
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    let started = false;
    for (const s of samples) {
      const px = x(s.t);
      const py = h - Math.min(1, Math.max(0, value(s))) * h;
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();
  }
}

const HISTOGRAM_PERCENTILES = [5, 25, 50, 75, 95];
const BIN_COUNT = 24;

export class Histogram {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = setupCanvas(canvas);
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private resize(): void {
    this.ctx = setupCanvas(this.canvas);
    const rect = this.canvas.getBoundingClientRect();
    this.w = rect.width;
    this.h = rect.height;
  }

  /** values：歷史 powerRaw（含無效甩動，分布左端那群就是 noise） */
  draw(values: number[]): void {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = cssVar('--klk-black');
    ctx.fillRect(0, 0, w, h);

    if (values.length === 0) {
      ctx.fillStyle = cssVar('--klk-gray-3');
      ctx.font = '12px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('尚無資料', w / 2, h / 2);
      ctx.textAlign = 'left';
      return;
    }

    const max = Math.max(...values);
    const min = 0;
    const range = max - min || 1;
    const bins = new Array<number>(BIN_COUNT).fill(0);
    for (const v of values) {
      const i = Math.min(BIN_COUNT - 1, Math.floor(((v - min) / range) * BIN_COUNT));
      bins[i]++;
    }
    const maxBin = Math.max(...bins);
    const padBottom = 16;
    const barW = w / BIN_COUNT;

    ctx.fillStyle = cssVar('--klk-vermilion');
    for (let i = 0; i < BIN_COUNT; i++) {
      const bh = (bins[i] / maxBin) * (h - padBottom - 8);
      ctx.fillRect(i * barW + 1, h - padBottom - bh, barW - 2, bh);
    }

    // 百分位數標線
    ctx.font = '9px Inter, sans-serif';
    for (const p of HISTOGRAM_PERCENTILES) {
      const v = percentile(values, p);
      const px = ((v - min) / range) * w;
      ctx.strokeStyle = cssVar('--klk-gold');
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h - padBottom);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = cssVar('--klk-gold');
      ctx.fillText(`p${p}`, Math.min(px + 2, w - 20), 10);
    }

    // 橫軸刻度
    ctx.fillStyle = cssVar('--klk-gray-2');
    ctx.fillText('0', 2, h - 4);
    ctx.textAlign = 'right';
    ctx.fillText(max.toFixed(2), w - 2, h - 4);
    ctx.textAlign = 'left';
  }
}
