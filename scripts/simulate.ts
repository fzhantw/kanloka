/**
 * 批次模擬器：AI vs AI 跑 N 場（seed 遞增），輸出節奏統計。
 * 不開瀏覽器，純跑 engine（確定性，與實機同一份模擬）。
 *
 *   npm run sim                       # 全 3×3 對局矩陣，各 N 場
 *   npm run sim -- --n 200            # 每組 200 場
 *   npm run sim -- --type-a attack --type-b stamina   # 只跑指定對局
 *
 * 節奏目標（驗收）：碰撞間隔中位數 ≤ 2.5s、開場 10s ≥ 3 次碰撞、
 * 場均時長中位數 30–60s、Ring Out 率 10–20%、單型勝率 ≤ 60%。
 */

import { mulberry32 } from '../src/engine/rng';
import { createBattle, stepBattle, type BoostInput, type LaunchParams } from '../src/engine/state';
import { aiLaunchParams, aiWantsBoost } from '../src/engine/ai';
import { defaultTuning, type TopTypeKey } from '../src/engine/tuning';
import { TICK_HZ } from '../src/engine/fixed';

const TYPES: TopTypeKey[] = ['attack', 'defense', 'stamina'];

interface MatchStat {
  durationSec: number;
  collisions: number;
  intervalsSec: number[];
  first10sCollisions: number;
  ringOut: boolean;
  winner: 0 | 1 | 2 | -1;
}

function parseArgs(argv: string[]): { n: number; typeA?: TopTypeKey; typeB?: TopTypeKey } {
  let n = 100;
  let typeA: TopTypeKey | undefined;
  let typeB: TopTypeKey | undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--n') n = Number(argv[++i]);
    else if (argv[i] === '--type-a') typeA = argv[++i] as TopTypeKey;
    else if (argv[i] === '--type-b') typeB = argv[++i] as TopTypeKey;
  }
  return { n, typeA, typeB };
}

function median(xs: number[]): number {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/** 跑一場 AI vs AI（含 AI 充能），回傳節奏統計 */
function runMatch(typeA: TopTypeKey, typeB: TopTypeKey, seed: number): MatchStat {
  const tuning = defaultTuning();
  const rng = mulberry32(seed);
  const diff = tuning.ai.normal;
  const p0: LaunchParams = aiLaunchParams(typeA, diff, rng);
  const p1: LaunchParams = aiLaunchParams(typeB, diff, rng);
  const state = createBattle(p0, p1, tuning);
  // 兩個 AI 行為各用獨立 rng 流，避免互相干擾節奏
  const rng0 = mulberry32((seed * 2 + 1) >>> 0);
  const rng1 = mulberry32((seed * 2 + 2) >>> 0);

  const collisionTicks: number[] = [];
  while (state.phase === 'running') {
    const boosts: BoostInput[] = [];
    if (aiWantsBoost(state, 0, diff, rng0)) boosts.push({ tick: state.tick, player: 0 });
    if (aiWantsBoost(state, 1, diff, rng1)) boosts.push({ tick: state.tick, player: 1 });
    stepBattle(state, boosts, tuning);
    if (state.events.length) collisionTicks.push(state.tick);
  }

  const intervalsSec: number[] = [];
  for (let i = 1; i < collisionTicks.length; i++) {
    intervalsSec.push((collisionTicks[i] - collisionTicks[i - 1]) / TICK_HZ);
  }
  return {
    durationSec: state.tick / TICK_HZ,
    collisions: collisionTicks.length,
    intervalsSec,
    first10sCollisions: collisionTicks.filter((t) => t <= 10 * TICK_HZ).length,
    ringOut: state.tops[0].deadBy === 'ringout' || state.tops[1].deadBy === 'ringout',
    winner: state.winner,
  };
}

function summarize(label: string, stats: MatchStat[]): void {
  const n = stats.length;
  const durations = stats.map((s) => s.durationSec);
  const allIntervals = stats.flatMap((s) => s.intervalsSec);
  const ringOuts = stats.filter((s) => s.ringOut).length;
  const aWins = stats.filter((s) => s.winner === 1).length;
  const first10 = stats.map((s) => s.first10sCollisions);
  console.log(
    `${label.padEnd(20)} | 場長中位 ${median(durations).toFixed(1)}s` +
      ` | 碰撞間隔中位 ${median(allIntervals).toFixed(2)}s` +
      ` | 開場10s碰撞中位 ${median(first10).toFixed(0)}` +
      ` | RingOut ${((ringOuts / n) * 100).toFixed(0)}%` +
      ` | A勝率 ${((aWins / n) * 100).toFixed(0)}%`,
  );
}

const { n, typeA, typeB } = parseArgs(process.argv.slice(2));

if (typeA && typeB) {
  const stats = Array.from({ length: n }, (_, i) => runMatch(typeA, typeB, i + 1));
  summarize(`${typeA} vs ${typeB}`, stats);
} else {
  console.log(`AI vs AI ×${n} 每組 — 節奏目標：間隔≤2.5s、開場10s≥3、場長30-60s、RingOut 10-20%\n`);
  const winMatrix: Record<string, Record<string, number>> = {};
  for (const a of TYPES) {
    winMatrix[a] = {};
    for (const b of TYPES) {
      const stats = Array.from({ length: n }, (_, i) => runMatch(a, b, i + 1));
      summarize(`${a} vs ${b}`, stats);
      winMatrix[a][b] = stats.filter((s) => s.winner === 1).length / n;
    }
  }
  // 全體聚合
  const all: MatchStat[] = [];
  for (const a of TYPES) for (const b of TYPES) {
    for (let i = 0; i < n; i++) all.push(runMatch(a, b, i + 1));
  }
  console.log('');
  summarize('全體聚合', all);

  console.log('\n勝率矩陣（列 = A 方，看對角外是否成循環）：');
  console.log('          ' + TYPES.map((t) => t.padStart(8)).join(''));
  for (const a of TYPES) {
    console.log(
      a.padEnd(10) + TYPES.map((b) => `${(winMatrix[a][b] * 100).toFixed(0)}%`.padStart(8)).join(''),
    );
  }
}
