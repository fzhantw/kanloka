/**
 * 固定 60Hz logic tick 的 accumulator。
 * logic 內禁止讀 Date.now / performance.now —— 模擬時間只來自 tick 計數；
 * 牆鐘時間只在這裡（渲染側）消化成 tick 次數與插值 alpha。
 */

export const TICK_HZ = 60;
export const TICK_MS = 1000 / TICK_HZ;
export const TICK_DT = 1 / TICK_HZ; // 秒，物理積分用

/** 單一 frame 允許追趕的 tick 上限，防止背景分頁回來後的死亡螺旋 */
const MAX_TICKS_PER_FRAME = 8;

export class FixedTimestep {
  private accMs = 0;

  /**
   * 餵入 frame 間隔（ms），對齊到的 tick 逐一執行 step。
   * 回傳渲染插值 alpha（0–1：上一 tick 與當前 tick 之間的進度）。
   */
  advance(frameDtMs: number, step: () => void): number {
    this.accMs += Math.min(frameDtMs, 250);
    let ran = 0;
    while (this.accMs >= TICK_MS && ran < MAX_TICKS_PER_FRAME) {
      step();
      this.accMs -= TICK_MS;
      ran++;
    }
    if (ran === MAX_TICKS_PER_FRAME && this.accMs >= TICK_MS) {
      this.accMs = 0; // 落後太多直接丟棄，避免追趕卡頓
    }
    return this.accMs / TICK_MS;
  }

  reset(): void {
    this.accMs = 0;
  }
}
