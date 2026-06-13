/**
 * 數值調校層：所有手感常數集中此檔。
 * `tuning` 是執行期共用的可變物件（?debug=1 面板直接改）；
 * 測試與重播用 defaultTuning() 取乾淨副本。
 *
 * 單位約定：長度以「viewport 半寬 = 1」為單位，速度 = 單位/秒，
 * spin 為抽象 HP，tick 固定 60Hz。
 */

export type TopTypeKey = 'attack' | 'defense' | 'stamina';

export interface TopTypeTuning {
  label: string;
  mass: number;
  radius: number;
  /** 每 tick 自然衰減的 spin */
  decayPerTick: number;
  /** 碰撞輸出傷害倍率 */
  attackFactor: number;
  /** 承受傷害除數（越大越硬） */
  armorFactor: number;
}

export interface AiDifficultyTuning {
  label: string;
  powerMin: number;
  powerMax: number;
  twistMin: number;
  twistMax: number;
  /** 入場角擾動（弧度，±） */
  angleJitter: number;
  /** 自身 spin 比例低於此值後開始擲骰充能 */
  boostSpinThreshold: number;
  boostChancePerTick: number;
}

export interface Tuning {
  // --- 場地 / 運動 ---
  bowlK: number; // 向心加速度 = -bowlK * 離心位置
  dragPerTick: number; // 線性阻尼（每 tick 速度保留 1 - drag）
  restitution: number; // 碰撞彈性係數
  worldHalf: number; // 世界半寬 = viewport 的 3 倍
  // --- 甩出 → 初始狀態 ---
  spinMin: number; // power = 0 的初始 spin
  spinMax: number; // power = 1 的初始 spin
  powerCurveBias: number; // spin 映射曲線：0 = 線性、1 = 平方（高力道段拉開）
  launchSpeedMin: number;
  launchSpeedMax: number;
  twistSpiralK: number; // 入場切向速度 = K * twist
  angleClampDeg: number; // 入場角偏移上限（±度）
  // --- 戰鬥 ---
  collisionDamageK: number; // 互扣 = K * 法向相對速度 * attack / armor
  collisionSelfDamageFrac: number; // 撞擊輸出傷害的自損比例（攻擊型自衰快的來源）
  twistAttackK: number; // 常駐攻擊加成 = 1 + K * twist
  maxBattleTicks: number; // 超時比剩餘 spin
  // --- 充能（每場限一次） ---
  boostRestoreFrac: number; // 回復 spinMax 的比例
  boostAttackBonus: number; // 充能期間攻擊倍率
  boostDurationTicks: number;
  // --- 網路（M3 lockstep） ---
  netHorizonTicks: number; // 本地模擬不得超前對方最後 ack 的 tick 數；boost 也排程在 +HORIZON
  // --- 類型 / AI ---
  types: Record<TopTypeKey, TopTypeTuning>;
  ai: Record<'easy' | 'normal' | 'hard', AiDifficultyTuning>;
}

export function defaultTuning(): Tuning {
  return {
    bowlK: 2.0,
    dragPerTick: 0.0015,
    restitution: 0.95,
    worldHalf: 3.0,

    spinMin: 420,
    spinMax: 1000,
    powerCurveBias: 0.4,
    launchSpeedMin: 1.0,
    launchSpeedMax: 3.4,
    twistSpiralK: 1.2,
    angleClampDeg: 60,

    collisionDamageK: 12,
    collisionSelfDamageFrac: 0.2,
    twistAttackK: 0.5,
    maxBattleTicks: 90 * 60,

    boostRestoreFrac: 0.18,
    boostAttackBonus: 1.6,
    boostDurationTicks: 4 * 60,

    netHorizonTicks: 45,

    types: {
      attack: {
        label: '攻擊型',
        mass: 1.0,
        radius: 0.13,
        decayPerTick: 0.34,
        attackFactor: 2.6,
        armorFactor: 1.0,
      },
      defense: {
        label: '防禦型',
        mass: 1.7,
        radius: 0.16,
        decayPerTick: 0.27,
        attackFactor: 0.9,
        armorFactor: 1.7,
      },
      stamina: {
        label: '耐力型',
        mass: 1.15,
        radius: 0.14,
        decayPerTick: 0.2,
        attackFactor: 0.75,
        armorFactor: 1.15,
      },
    },

    ai: {
      easy: {
        label: '簡單',
        powerMin: 0.25,
        powerMax: 0.55,
        twistMin: 0.2,
        twistMax: 0.5,
        angleJitter: 0.5,
        boostSpinThreshold: 0.2,
        boostChancePerTick: 0.003,
      },
      normal: {
        label: '普通',
        powerMin: 0.45,
        powerMax: 0.8,
        twistMin: 0.35,
        twistMax: 0.75,
        angleJitter: 0.35,
        boostSpinThreshold: 0.3,
        boostChancePerTick: 0.008,
      },
      hard: {
        label: '困難',
        powerMin: 0.7,
        powerMax: 0.98,
        twistMin: 0.6,
        twistMax: 0.95,
        angleJitter: 0.2,
        boostSpinThreshold: 0.45,
        boostChancePerTick: 0.02,
      },
    },
  };
}

/** 執行期共用實例：engine 每 tick 讀它，debug 面板直接改它 */
export const tuning: Tuning = defaultTuning();
