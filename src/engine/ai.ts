/**
 * AI 對手：甩出參數 = 難度檔位基準 + rng 擾動；
 * 充能時機 = 自身 spin 低於門檻後逐 tick 擲骰。
 * 所有隨機都來自呼叫端注入的 seeded rng —— 單機模式 AI 在本地跑，
 * M3 時同一 rng 流可在雙端重現。
 */

import { randRange, type Rng } from './rng';
import type { LaunchParams, BattleState } from './state';
import type { TopTypeKey, AiDifficultyTuning } from './tuning';

export type AiLevel = 'easy' | 'normal' | 'hard';

const TYPE_POOL: TopTypeKey[] = ['attack', 'defense', 'stamina'];

export function aiPickType(rng: Rng): TopTypeKey {
  return TYPE_POOL[Math.floor(rng() * TYPE_POOL.length)];
}

export function aiLaunchParams(
  type: TopTypeKey,
  diff: AiDifficultyTuning,
  rng: Rng,
): LaunchParams {
  return {
    type,
    power: randRange(rng, diff.powerMin, diff.powerMax),
    twist: randRange(rng, diff.twistMin, diff.twistMax),
    angleOffset: randRange(rng, -diff.angleJitter, diff.angleJitter),
  };
}

/** 每 tick 呼叫一次；回 true 表示 AI 在本 tick 充能（呼叫端排入 boost 輸入） */
export function aiWantsBoost(
  state: BattleState,
  player: 0 | 1,
  diff: AiDifficultyTuning,
  rng: Rng,
): boolean {
  const t = state.tops[player];
  if (!t.alive || t.boostUsed) return false;
  if (t.spin / t.spinMax > diff.boostSpinThreshold) return false;
  return rng() < diff.boostChancePerTick;
}
