/**
 * AR 感（轉頭 / 音效 / 震動）的可調常數。
 * 刻意獨立於 src/engine/tuning.ts —— 這些只影響渲染與回饋，
 * 不進 lockstep 同步路徑，放這裡確保 engine 的確定性層零改動。
 */

export const arTuning = {
  /** yaw 偏移 → viewport 平移：每度多少像素（站立左右轉手機） */
  panPxPerDeg: 8,
  /** viewport 平移的每 frame lerp 係數（越小越平滑、越不跟手抖） */
  panLerp: 0.15,
  /** 單側平移上限，以 viewport 半寬為單位（世界是 3×，留些餘裕看到出界陀螺） */
  panMaxUnits: 2.0,

  // --- 音效（Web Audio 合成，無音檔） ---
  audio: {
    masterGain: 0.5,
    humBaseFreq: 70, // 運轉低頻 hum 基頻（spin 比例調變）
    humMaxGain: 0.12,
    collisionPingMinFreq: 320,
    collisionPingMaxFreq: 1400,
    boostSweepFrom: 220,
    boostSweepTo: 880,
  },

  // --- 震動 pattern（ms，Android only） ---
  haptics: {
    hitLight: [15] as number[],
    hitHeavy: [40] as number[],
    ringOut: [80, 40, 80] as number[],
    boosted: [25, 30, 25] as number[],
    win: [60, 40, 120] as number[],
    lose: [120] as number[],
  },

  /** 撞擊強度分級門檻（render 層的 HitEvent.impact） */
  heavyHitImpact: 2.5,
};
