/**
 * S6 戰鬥畫面：固定 60Hz logic（FixedTimestep）+ rAF 插值渲染。
 * AI 充能由 seeded rng 決定；玩家充能 = 戰鬥中再甩一次（每場限一次）。
 * 重播：同 BattleConfig（含 seed）重跑，調手感不用重甩。
 */

import { FixedTimestep } from '../engine/fixed';
import { mulberry32 } from '../engine/rng';
import {
  createBattle,
  stepBattle,
  type BattleState,
  type BoostInput,
  type LaunchParams,
} from '../engine/state';
import { aiWantsBoost } from '../engine/ai';
import { tuning, type Tuning } from '../engine/tuning';
import { BattleRenderer } from './render';
import { BattleHud } from './hud';
import { captureSwing } from './shared';
import type { DebugPanel } from './debug-panel';

export interface BattleConfig {
  seed: number;
  p0: LaunchParams;
  p1: LaunchParams;
  aiLevel: 'easy' | 'normal' | 'hard';
}

export interface BattleOutcome {
  /** 0 平手 / 1 玩家勝 / 2 AI 勝 */
  winner: 0 | 1 | 2;
  ticks: number;
  collisions: number;
  maxImpact: number;
  playerDeadBy: 'spin' | 'ringout' | null;
  aiDeadBy: 'spin' | 'ringout' | null;
}

export function runBattle(
  root: HTMLElement,
  cfg: BattleConfig,
  debugPanel: DebugPanel | null,
): Promise<BattleOutcome> {
  return new Promise((resolve) => {
    root.innerHTML = `<div class="battle-screen"><canvas class="battle-canvas"></canvas></div>`;
    const screen = root.querySelector<HTMLElement>('.battle-screen')!;
    const canvas = root.querySelector<HTMLCanvasElement>('.battle-canvas')!;
    const renderer = new BattleRenderer(canvas);
    const hud = new BattleHud(screen);

    let state: BattleState;
    let aiRng: () => number;
    let pendingBoosts: BoostInput[];
    let collisions: number;
    let maxImpact: number;
    let playerBoostState: 'ready' | 'detecting' | 'used';
    let endedAt = 0;
    const loop = new FixedTimestep();

    function start(): void {
      screen.querySelectorAll('.end-stamp').forEach((el) => el.remove());
      endedAt = 0;
      // AI 行為 rng 與 launch 參數的 rng 分流（seed+1），launch 已在 cfg 內定案
      aiRng = mulberry32((cfg.seed + 1) >>> 0);
      state = createBattle(cfg.p0, cfg.p1, tuning);
      renderer.topTypes = [cfg.p0.type, cfg.p1.type];
      pendingBoosts = [];
      collisions = 0;
      maxImpact = 0;
      playerBoostState = 'ready';
      hud.setBoost('ready');
      loop.reset();
      debugPanel?.startBattle();
    }
    start();

    hud.onBoost(() => {
      if (playerBoostState !== 'ready' || state.phase !== 'running') return;
      playerBoostState = 'detecting';
      hud.setBoost('detecting');
      captureSwing().then((swing) => {
        if (state.phase !== 'running') return;
        if (swing.valid) {
          pendingBoosts.push({ tick: state.tick, player: 0 });
          playerBoostState = 'used';
          hud.setBoost('used');
        } else {
          playerBoostState = 'ready';
          hud.setBoost('invalid');
          setTimeout(() => {
            if (playerBoostState === 'ready') hud.setBoost('ready');
          }, 1200);
        }
      });
    });

    if (debugPanel) {
      debugPanel.onReplay = () => start();
    }

    let raf = 0;
    let last = performance.now();

    function frame(now: number): void {
      const dt = now - last;
      last = now;

      const alpha = loop.advance(dt, () => {
        if (state.phase !== 'running') return;
        const diff = (tuning as Tuning).ai[cfg.aiLevel];
        if (aiWantsBoost(state, 1, diff, aiRng)) {
          pendingBoosts.push({ tick: state.tick, player: 1 });
        }
        const dueBoosts = pendingBoosts.filter((b) => b.tick === state.tick);
        stepBattle(state, dueBoosts, tuning);
        if (state.events.length) {
          renderer.addHits(state.events);
          collisions += state.events.length;
          for (const e of state.events) {
            if (e.impact > maxImpact) maxImpact = e.impact;
          }
        }
        debugPanel?.record(state);
      });

      renderer.draw(state, state.phase === 'running' ? alpha : 1, now);
      hud.update(state);
      debugPanel?.drawChart();

      if (state.phase === 'ended') {
        if (!endedAt) {
          endedAt = now;
          showEndStamp(screen, state);
        }
        // 結束畫面停留 2.2 秒（給「轉速歸零 / RING OUT」印章戲劇時間）
        if (now - endedAt > 2200) {
          cancelAnimationFrame(raf);
          hud.destroy();
          if (debugPanel) debugPanel.onReplay = null;
          resolve({
            winner: state.winner === -1 ? 0 : state.winner,
            ticks: state.tick,
            collisions,
            maxImpact,
            playerDeadBy: state.tops[0].deadBy,
            aiDeadBy: state.tops[1].deadBy,
          });
          return;
        }
      } else {
        endedAt = 0;
      }
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);
  });
}

/** 終局印章（對齊 Figma S6b victory-stamp 的傾斜印章感） */
function showEndStamp(screen: HTMLElement, state: BattleState): void {
  const loser = state.winner === 1 ? state.tops[1] : state.tops[0];
  const text =
    state.winner === 0 ? '雙雙停轉' : loser.deadBy === 'ringout' ? 'RING OUT' : '轉速歸零';
  const stamp = document.createElement('div');
  stamp.className = 'end-stamp';
  stamp.textContent = text;
  screen.appendChild(stamp);
}
