/**
 * 轉頭找陀螺：DeviceOrientation 的 yaw 相對偏移 → viewport 平移。
 * 戰鬥開跑記基準 yaw；之後偏移量經 lerp 平滑、clamp 在世界邊界內。
 * orientAlpha 為 null（桌機 / 無感測器）→ 功能靜默停用，viewport 維持置中。
 *
 * 站立姿勢下 yaw 對應手機左右轉：向右轉 → 看世界右側 → viewport 往左移
 * （內容相對螢幕右移），符合「轉頭朝向哪、就看到那一側」。軸向待實機確認。
 */

import { latestYaw, signedAngleDiffDeg } from './shared';
import { arTuning } from './ar-tuning';

export class HeadViewport {
  /** 基準 yaw（deg），null = 尚未取得（功能停用） */
  private baseYaw: number | null = null;
  /** 當前平移量（世界單位），x 為主（左右轉），已 lerp 平滑 */
  panX = 0;
  panY = 0;
  private targetX = 0;
  private targetY = 0;

  /** 戰鬥開跑時呼叫：鎖定基準朝向 */
  reset(): void {
    this.baseYaw = latestYaw();
    this.panX = 0;
    this.panY = 0;
    this.targetX = 0;
    this.targetY = 0;
  }

  get active(): boolean {
    return this.baseYaw != null;
  }

  /** 每 frame 呼叫：更新平移目標並 lerp。scaleUnitsToWorld：viewport 半寬=1 的座標系 */
  update(): void {
    if (this.baseYaw == null) return;
    const yaw = latestYaw();
    if (yaw == null) return;

    // 向右轉（yaw 正向）→ 看右側 → 內容往左 → panX 為負
    const deltaDeg = signedAngleDiffDeg(yaw, this.baseYaw);
    const max = arTuning.panMaxUnits;
    // px/deg 換算成「世界單位/deg」需要 scale，但 renderer 以世界單位平移，
    // 這裡先以 panPxPerDeg 當「每度的世界單位 × 基準 scale」近似常數，
    // renderer 端再不需 scale（見下方 unitsPerDeg 推導註解）。
    const unitsPerDeg = arTuning.panPxPerDeg / 200; // 200px≈半寬的經驗基準，實機微調
    this.targetX = Math.max(-max, Math.min(max, -deltaDeg * unitsPerDeg));

    this.panX += (this.targetX - this.panX) * arTuning.panLerp;
    this.panY += (this.targetY - this.panY) * arTuning.panLerp;
  }
}
