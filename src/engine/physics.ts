/**
 * 確定性 2D 物理：圓形剛體 ×2、碗型場地、彈性碰撞 + spin 互扣。
 * 此檔是 M3 lockstep 的同步路徑：
 *   - 只允許 + - * / sqrt floor min max abs（IEEE 754 跨平台一致）
 *   - 超越函數一律用 detSin/detCos（多項式近似，無平台差異）
 *   - 禁止 Math.random / Date.now / performance.now
 */

import { TICK_DT } from './fixed';
import type { Tuning, TopTypeKey } from './tuning';

const PI = 3.141592653589793;
const TWO_PI = PI * 2;

/**
 * 確定性 sin：範圍縮減到 [-π/2, π/2] 後用 7 階 Taylor（誤差 < 2e-4）。
 * 只用加減乘與 Math.floor，跨平台 bit-exact。
 */
export function detSin(x: number): number {
  let r = x - TWO_PI * Math.floor((x + PI) / TWO_PI); // [-π, π)
  if (r > PI / 2) r = PI - r;
  else if (r < -PI / 2) r = -PI - r;
  const r2 = r * r;
  return r * (1 - r2 / 6 + (r2 * r2) / 120 - (r2 * r2 * r2) / 5040);
}

export function detCos(x: number): number {
  return detSin(x + PI / 2);
}

export interface Top {
  type: TopTypeKey;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** 渲染插值用：本 tick 開始前的位置 */
  px: number;
  py: number;
  spin: number;
  spinMax: number;
  /** 常駐攻擊倍率（由 twist 決定，建立時算定） */
  attackBase: number;
  /** 充能剩餘 tick（>0 期間攻擊倍率再乘 boostAttackBonus） */
  boostTicksLeft: number;
  boostUsed: boolean;
  alive: boolean;
  /** 死因：'spin' 轉速歸零 / 'ringout' 完全出世界 / null 存活 */
  deadBy: 'spin' | 'ringout' | null;
}

export interface HitEvent {
  x: number;
  y: number;
  /** 撞擊強度（法向相對速度），渲染火花用 */
  impact: number;
  /** 各自受到的傷害 */
  damageA: number;
  damageB: number;
}

function attackMultiplier(t: Top, tuning: Tuning): number {
  const boost = t.boostTicksLeft > 0 ? tuning.boostAttackBonus : 1;
  return t.attackBase * boost;
}

/** 推進單一 tick 的運動 + 衰減 + 出界判定（不含碰撞） */
export function integrateTop(t: Top, tuning: Tuning): void {
  if (!t.alive) return;
  t.px = t.x;
  t.py = t.y;

  // 碗型場地：兩段式向心力。內圈緩（陀螺能在中心區纏鬥不黏死），
  // 外圈陡——有效剛度隨離中心距離增長（force ∝ 距離² 量級），
  // 被撞飛後快速殺回中心再撞。但向心加速度有上限：速度夠快的
  // 重擊能突破上限飛出界（Ring Out）。只用 sqrt/mul/min，維持確定性。
  const r = Math.sqrt(t.x * t.x + t.y * t.y);
  let k =
    r < tuning.bowlInnerR
      ? tuning.bowlKInner
      : tuning.bowlKInner + tuning.bowlKOuter * (r - tuning.bowlInnerR);
  const accelMag = k * r;
  if (accelMag > tuning.bowlMaxAccel && accelMag > 0) {
    k = (tuning.bowlMaxAccel / accelMag) * k; // 等比壓到上限
  }
  t.vx += -k * t.x * TICK_DT;
  t.vy += -k * t.y * TICK_DT;
  const keep = 1 - tuning.dragPerTick;
  t.vx *= keep;
  t.vy *= keep;
  t.x += t.vx * TICK_DT;
  t.y += t.vy * TICK_DT;

  // 自然衰減
  t.spin -= tuning.types[t.type].decayPerTick;
  if (t.boostTicksLeft > 0) t.boostTicksLeft--;

  if (t.spin <= 0) {
    t.spin = 0;
    t.alive = false;
    t.deadBy = 'spin';
    return;
  }
  // 完全出世界邊界（3×3 viewport）才判 Ring Out；出 viewport 不算
  if (
    Math.abs(t.x) > tuning.worldHalf ||
    Math.abs(t.y) > tuning.worldHalf
  ) {
    t.alive = false;
    t.deadBy = 'ringout';
  }
}

/** 碰撞解算：彈性碰撞（質量加權）+ 依攻防屬性互扣 spin。回傳事件或 null。 */
export function resolveCollision(a: Top, b: Top, tuning: Tuning): HitEvent | null {
  if (!a.alive || !b.alive) return null;
  const ta = tuning.types[a.type];
  const tb = tuning.types[b.type];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const minDist = ta.radius + tb.radius;
  const distSq = dx * dx + dy * dy;
  if (distSq >= minDist * minDist || distSq === 0) return null;

  const dist = Math.sqrt(distSq);
  const nx = dx / dist;
  const ny = dy / dist;

  // 分離重疊（依質量比例推開）
  const overlap = minDist - dist;
  const totalMass = ta.mass + tb.mass;
  a.x -= nx * overlap * (tb.mass / totalMass);
  a.y -= ny * overlap * (tb.mass / totalMass);
  b.x += nx * overlap * (ta.mass / totalMass);
  b.y += ny * overlap * (ta.mass / totalMass);

  // 法向相對速度（接近中才解算）
  const rvx = b.vx - a.vx;
  const rvy = b.vy - a.vy;
  const relNormal = rvx * nx + rvy * ny;
  if (relNormal >= 0) return null;

  const impulse = (-(1 + tuning.restitution) * relNormal) / (1 / ta.mass + 1 / tb.mass);
  a.vx -= (impulse / ta.mass) * nx;
  a.vy -= (impulse / ta.mass) * ny;
  b.vx += (impulse / tb.mass) * nx;
  b.vy += (impulse / tb.mass) * ny;

  // spin 互扣：撞擊強度 × 攻擊倍率 ÷ 對方護甲；輸出傷害的一部分自損
  const impact = -relNormal;
  const dmgToB = (tuning.collisionDamageK * impact * ta.attackFactor * attackMultiplier(a, tuning)) / tb.armorFactor;
  const dmgToA = (tuning.collisionDamageK * impact * tb.attackFactor * attackMultiplier(b, tuning)) / ta.armorFactor;
  const damageA = dmgToA + dmgToB * tuning.collisionSelfDamageFrac;
  const damageB = dmgToB + dmgToA * tuning.collisionSelfDamageFrac;
  a.spin -= damageA;
  b.spin -= damageB;
  if (a.spin <= 0) {
    a.spin = 0;
    a.alive = false;
    a.deadBy = 'spin';
  }
  if (b.spin <= 0) {
    b.spin = 0;
    b.alive = false;
    b.deadBy = 'spin';
  }

  return {
    x: a.x + nx * ta.radius,
    y: a.y + ny * ta.radius,
    impact,
    damageA,
    damageB,
  };
}
