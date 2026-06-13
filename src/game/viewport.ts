/**
 * 滑動找陀螺：手指拖曳螢幕平移 viewport（抓著世界拖的直覺）。
 * 取代 M4 的 DeviceOrientation 轉頭 —— 實測物理轉向軸不直覺，改用觸控。
 *
 * 拖曳量（px）÷ scale = 世界平移量；clamp 在世界邊界內，lerp 平滑。
 * 放開不回彈，方便把飛出畫面的陀螺拖進視野；戰鬥重啟時 reset 歸中。
 * 桌機也可用滑鼠拖曳（pointer 事件統一處理）。
 */

import { arTuning } from './ar-tuning';

export class TouchViewport {
  /** 當前平移量（世界單位），已 lerp 平滑 */
  panX = 0;
  panY = 0;
  private targetX = 0;
  private targetY = 0;

  private dragging = false;
  private lastX = 0;
  private lastY = 0;
  private activePointer: number | null = null;

  constructor(
    private canvas: HTMLCanvasElement,
    private pxPerUnit: () => number,
  ) {
    canvas.addEventListener('pointerdown', this.onDown);
    canvas.addEventListener('pointermove', this.onMove);
    canvas.addEventListener('pointerup', this.onUp);
    canvas.addEventListener('pointercancel', this.onUp);
  }

  private onDown = (e: PointerEvent): void => {
    if (this.dragging) return;
    this.dragging = true;
    this.activePointer = e.pointerId;
    this.lastX = e.clientX;
    this.lastY = e.clientY;
    this.canvas.setPointerCapture(e.pointerId);
  };

  private onMove = (e: PointerEvent): void => {
    if (!this.dragging || e.pointerId !== this.activePointer) return;
    const scale = this.pxPerUnit() || 1;
    // 抓著世界拖：手指右移 → 看左側 → panX 減少
    this.targetX -= (e.clientX - this.lastX) / scale;
    this.targetY -= (e.clientY - this.lastY) / scale;
    const max = arTuning.panMaxUnits;
    this.targetX = Math.max(-max, Math.min(max, this.targetX));
    this.targetY = Math.max(-max, Math.min(max, this.targetY));
    this.lastX = e.clientX;
    this.lastY = e.clientY;
  };

  private onUp = (e: PointerEvent): void => {
    if (e.pointerId !== this.activePointer) return;
    this.dragging = false;
    this.activePointer = null;
  };

  /** 戰鬥開跑 / 重啟時歸中 */
  reset(): void {
    this.panX = 0;
    this.panY = 0;
    this.targetX = 0;
    this.targetY = 0;
  }

  /** 每 frame：lerp 逼近拖曳目標 */
  update(): void {
    this.panX += (this.targetX - this.panX) * arTuning.panLerp;
    this.panY += (this.targetY - this.panY) * arTuning.panLerp;
  }

  destroy(): void {
    this.canvas.removeEventListener('pointerdown', this.onDown);
    this.canvas.removeEventListener('pointermove', this.onMove);
    this.canvas.removeEventListener('pointerup', this.onUp);
    this.canvas.removeEventListener('pointercancel', this.onUp);
  }
}
