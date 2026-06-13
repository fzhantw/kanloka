/**
 * AR 感（轉頭 / 音效 / 震動）的可調常數。
 * 刻意獨立於 src/engine/tuning.ts —— 這些只影響渲染與回饋，
 * 不進 lockstep 同步路徑，放這裡確保 engine 的確定性層零改動。
 */

export const arTuning = {
  /** viewport 拖曳平移的每 frame lerp 係數（越小越平滑） */
  panLerp: 0.22,
  /** 單側平移上限，以 viewport 半寬為單位（世界是 3×，留餘裕看到出界陀螺） */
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

  // --- 打擊感（純渲染，logic 不受影響） ---
  punch: {
    /** 頓幀觸發門檻與最大凍結 frame 數（重擊才頓） */
    hitstopMinImpact: 2.0,
    hitstopMaxFrames: 5,
    /** 致勝一擊的結束凍結（frame），當作慢動作收尾 */
    finishFreezeFrames: 30,
    /** 震屏：每單位 impact 的位移（px）與彈簧回正係數 */
    shakePxPerImpact: 7,
    shakeMaxPx: 26,
    shakeStiffness: 0.35,
    shakeDamping: 0.78,
    /** 粒子上限（iPhone 60fps 保險）；火花壽命 frame */
    maxSparks: 120,
    sparkLifeFrames: 16,
    /** 拖尾：速度→殘影段數的比例與上限 */
    trailMaxSegments: 4,
    trailSpeedRef: 3.0,
  },
};
