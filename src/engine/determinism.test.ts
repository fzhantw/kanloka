import { describe, expect, test } from 'vitest';
import { mulberry32 } from './rng';
import { createBattle, stepBattle, checksum, type BoostInput, type LaunchParams } from './state';
import { aiLaunchParams, aiWantsBoost, aiPickType } from './ai';
import { defaultTuning } from './tuning';

const P0: LaunchParams = { type: 'attack', power: 0.82, angleOffset: 0.31, twist: 0.7 };
const P1: LaunchParams = { type: 'defense', power: 0.6, angleOffset: -0.18, twist: 0.45 };

/** 跑一場固定輸入的戰鬥，回傳逐 tick checksum */
function runScripted(boosts: BoostInput[], ticks: number): number[] {
  const tuning = defaultTuning();
  const state = createBattle(P0, P1, tuning);
  const sums: number[] = [];
  for (let i = 0; i < ticks && state.phase === 'running'; i++) {
    stepBattle(state, boosts.filter((b) => b.tick === state.tick), tuning);
    sums.push(checksum(state));
  }
  return sums;
}

describe('確定性模擬', () => {
  test('同輸入序列跑兩次，逐 tick checksum 相等（1000 tick）', () => {
    const boosts: BoostInput[] = [
      { tick: 120, player: 0 },
      { tick: 300, player: 1 },
    ];
    const a = runScripted(boosts, 1000);
    const b = runScripted(boosts, 1000);
    expect(a.length).toBeGreaterThan(100); // 戰鬥至少要打一陣子
    expect(b).toEqual(a);
  });

  test('不同輸入 → checksum 分岔', () => {
    const a = runScripted([{ tick: 120, player: 0 }], 600);
    const b = runScripted([{ tick: 121, player: 0 }], 600);
    expect(b).not.toEqual(a);
  });

  test('同 seed 的 AI 對局（含 AI 隨機甩出與充能）完整重現', () => {
    const run = (): number[] => {
      const tuning = defaultTuning();
      const rng = mulberry32(0xc0ffee);
      const aiType = aiPickType(rng);
      const p0: LaunchParams = { type: 'stamina', power: 0.75, angleOffset: 0.1, twist: 0.6 };
      const p1 = aiLaunchParams(aiType, tuning.ai.normal, rng);
      const state = createBattle(p0, p1, tuning);
      const sums: number[] = [];
      for (let i = 0; i < 3000 && state.phase === 'running'; i++) {
        const boosts: BoostInput[] = [];
        if (aiWantsBoost(state, 1, tuning.ai.normal, rng)) {
          boosts.push({ tick: state.tick, player: 1 });
        }
        stepBattle(state, boosts, tuning);
        sums.push(checksum(state));
      }
      return sums;
    };
    expect(run()).toEqual(run());
  });

  test('mulberry32 同 seed 同序列、不同 seed 不同序列', () => {
    const a = mulberry32(42);
    const b = mulberry32(42);
    const c = mulberry32(43);
    const seqA = Array.from({ length: 100 }, () => a());
    const seqB = Array.from({ length: 100 }, () => b());
    const seqC = Array.from({ length: 100 }, () => c());
    expect(seqB).toEqual(seqA);
    expect(seqC).not.toEqual(seqA);
    for (const v of seqA) {
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
  });

  test('雙方同場 boost（含同 tick、不同到達順序）兩端結果一致', () => {
    // 模擬 M3 雙端：各自收到的 boost 陣列順序不同，checksum 必須仍逐 tick 相等
    const sideA: BoostInput[] = [
      { tick: 200, player: 0 },
      { tick: 200, player: 1 },
      { tick: 500, player: 1 },
    ];
    const sideB: BoostInput[] = [
      { tick: 200, player: 1 },
      { tick: 200, player: 0 },
      { tick: 500, player: 1 },
    ];
    expect(runScripted(sideB, 1500)).toEqual(runScripted(sideA, 1500));
  });

  test('戰鬥會正常結束且有勝負', () => {
    const tuning = defaultTuning();
    const state = createBattle(P0, P1, tuning);
    while (state.phase === 'running') {
      stepBattle(state, [], tuning);
    }
    expect(state.winner).toBeGreaterThanOrEqual(0);
    expect(state.tick).toBeLessThanOrEqual(tuning.maxBattleTicks);
  });
});
