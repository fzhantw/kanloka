/**
 * 戰鬥狀態與推進：createBattle → 每 tick stepBattle(state, inputs)。
 * 輸入只有 boost 事件（launch 參數在建立時就吃進去），對齊 M3 的
 * lockstep 介面：雙方交換 launch + boost{tick}，各自本地模擬。
 * checksum：關鍵浮點量化後 FNV-1a hash，M3 結算驗證模擬一致性。
 */

import { detSin, detCos, integrateTop, resolveCollision, type Top, type HitEvent } from './physics';
import type { Tuning, TopTypeKey } from './tuning';

const PI = 3.141592653589793;

export interface LaunchParams {
  type: TopTypeKey;
  /** 正規化 0–1 */
  power: number;
  /** 入場角偏移（弧度，已含 clamp；來自 yaw 相對值或 AI） */
  angleOffset: number;
  /** 正規化 0–1 */
  twist: number;
}

export interface BoostInput {
  tick: number;
  /** 0 = 玩家（下方入場）, 1 = 對手（上方入場） */
  player: 0 | 1;
}

export type BattlePhase = 'running' | 'ended';

export interface BattleState {
  tick: number;
  phase: BattlePhase;
  /** -1 = 未定, 0 = 平手, 1 = player0 勝, 2 = player1 勝 */
  winner: -1 | 0 | 1 | 2;
  tops: [Top, Top];
  /** 本 tick 的碰撞事件（渲染消化用，不入 checksum） */
  events: HitEvent[];
}

function powerToSpin(power: number, tuning: Tuning): number {
  const p = Math.min(1, Math.max(0, power));
  // 曲線：線性與平方的混合（bias 0 = 線性、1 = 平方，往上偏 = 高力道段拉開差距）。
  // 不用 Math.pow —— pow 跨平台無 bit-exact 保證，混合式只用 + * 確定性運算
  const curved = p * (1 - tuning.powerCurveBias) + p * p * tuning.powerCurveBias;
  return tuning.spinMin + (tuning.spinMax - tuning.spinMin) * curved;
}

function createTop(params: LaunchParams, player: 0 | 1, tuning: Tuning): Top {
  const power = Math.min(1, Math.max(0, params.power));
  const twist = Math.min(1, Math.max(0, params.twist));

  // 玩家自 viewport 下緣入場、對手自上緣，朝中心 ± angleOffset
  const side = player === 0 ? 1 : -1;
  const startX = 0;
  const startY = side * 1.15;
  const speed = tuning.launchSpeedMin + (tuning.launchSpeedMax - tuning.launchSpeedMin) * power;
  // 朝中心方向（player0 朝 -y，player1 朝 +y），偏轉 angleOffset
  const baseAngle = side === 1 ? -PI / 2 : PI / 2;
  const ang = baseAngle + params.angleOffset;
  let vx = speed * detCos(ang);
  let vy = speed * detSin(ang);
  // twist → 入場切向速度（螺旋感）
  vx += -side * tuning.twistSpiralK * twist * detSin(ang) * 0.5;
  vy += side * tuning.twistSpiralK * twist * detCos(ang) * 0.5;

  const spin = powerToSpin(power, tuning);
  return {
    type: params.type,
    x: startX,
    y: startY,
    px: startX,
    py: startY,
    vx,
    vy,
    spin,
    spinMax: spin,
    attackBase: 1 + tuning.twistAttackK * twist,
    boostTicksLeft: 0,
    boostUsed: false,
    alive: true,
    deadBy: null,
  };
}

export function createBattle(p0: LaunchParams, p1: LaunchParams, tuning: Tuning): BattleState {
  return {
    tick: 0,
    phase: 'running',
    winner: -1,
    tops: [createTop(p0, 0, tuning), createTop(p1, 1, tuning)],
    events: [],
  };
}

export function applyBoost(state: BattleState, player: 0 | 1, tuning: Tuning): boolean {
  const t = state.tops[player];
  if (!t.alive || t.boostUsed || state.phase !== 'running') return false;
  t.boostUsed = true;
  t.boostTicksLeft = tuning.boostDurationTicks;
  t.spin = Math.min(t.spinMax, t.spin + tuning.boostRestoreFrac * t.spinMax);
  return true;
}

/**
 * 推進一個 tick。boosts 為「排定在本 tick 生效」的輸入
 * （呼叫端負責只傳 tick 相符的事件）。
 */
export function stepBattle(state: BattleState, boosts: BoostInput[], tuning: Tuning): void {
  if (state.phase !== 'running') return;
  state.events = [];

  // 同 tick 事件固定 P0 先套用（lockstep 決勝排序，與訊息到達順序無關）
  const ordered = [...boosts].sort((a, b) => a.player - b.player);
  for (const b of ordered) {
    if (b.tick === state.tick) applyBoost(state, b.player, tuning);
  }

  integrateTop(state.tops[0], tuning);
  integrateTop(state.tops[1], tuning);
  const hit = resolveCollision(state.tops[0], state.tops[1], tuning);
  if (hit) state.events.push(hit);

  state.tick++;

  const [a, b2] = state.tops;
  if (!a.alive || !b2.alive) {
    state.phase = 'ended';
    if (!a.alive && !b2.alive) state.winner = 0; // 同 tick 雙歸零 = 平手
    else state.winner = a.alive ? 1 : 2;
  } else if (state.tick >= tuning.maxBattleTicks) {
    state.phase = 'ended';
    if (a.spin === b2.spin) state.winner = 0;
    else state.winner = a.spin > b2.spin ? 1 : 2;
  }
}

// ---------- checksum ----------

/** 浮點量化：×4096 取整，容忍渲染端不參與的微量誤差來源為零（理論上 bit 同） */
function q(x: number): number {
  return Math.round(x * 4096) | 0;
}

function fnv1a(h: number, v: number): number {
  // 把 32-bit 整數拆 4 byte 餵進 FNV-1a
  for (let i = 0; i < 4; i++) {
    h ^= (v >>> (i * 8)) & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h;
}

export function checksum(state: BattleState): number {
  let h = 0x811c9dc5;
  h = fnv1a(h, state.tick);
  h = fnv1a(h, state.phase === 'running' ? 0 : 1);
  h = fnv1a(h, state.winner + 1);
  for (const t of state.tops) {
    h = fnv1a(h, q(t.x));
    h = fnv1a(h, q(t.y));
    h = fnv1a(h, q(t.vx));
    h = fnv1a(h, q(t.vy));
    h = fnv1a(h, q(t.spin));
    h = fnv1a(h, (t.alive ? 1 : 0) | (t.boostUsed ? 2 : 0) | (t.boostTicksLeft << 2));
  }
  return h >>> 0;
}

// detSin/detCos re-export 給輸入端換算共用（非同步路徑也可用）
export { detSin, detCos };
