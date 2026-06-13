/**
 * S6 戰鬥畫面：固定 60Hz logic（FixedTimestep）+ rAF 插值渲染。
 *
 * 單機：AI 充能由 seeded rng 決定；重播 = 同 BattleConfig 重跑。
 * 雙人（remote）：lockstep —— 本地模擬不得超前對方最後 ack + HORIZON，
 * 超前就暫停（薄提示「對手訊號...」，超過 5 秒視為斷線轉 free-run）；
 * boost 排程在 當前 tick + HORIZON，雙方同 tick 套用。
 */

import { FixedTimestep } from '../engine/fixed';
import { mulberry32 } from '../engine/rng';
import {
  createBattle,
  stepBattle,
  checksum,
  type BattleState,
  type BoostInput,
  type LaunchParams,
} from '../engine/state';
import { aiWantsBoost } from '../engine/ai';
import { tuning } from '../engine/tuning';
import { arTuning } from './ar-tuning';
import { BattleRenderer } from './render';
import { BattleHud } from './hud';
import { captureSwing, audio } from './shared';
import { TouchViewport } from './viewport';
import { haptics } from './haptics';
import type { DebugPanel } from './debug-panel';
import type { RoomClient } from '../net/room';

export interface BattleConfig {
  seed: number;
  p0: LaunchParams;
  p1: LaunchParams;
  aiLevel: 'easy' | 'normal' | 'hard';
}

export interface RemoteOptions {
  room: RoomClient;
  /** 自己在模擬中的全域 slot（模擬座標系不翻轉，只翻渲染） */
  myIndex: 0 | 1;
}

export interface BattleOutcome {
  /** 0 平手 / 1 P0 勝 / 2 P1 勝（全域 slot，顯示端再換算敵我） */
  winner: 0 | 1 | 2;
  ticks: number;
  collisions: number;
  maxImpact: number;
  checksum: number;
  playerDeadBy: 'spin' | 'ringout' | null;
  aiDeadBy: 'spin' | 'ringout' | null;
  /** 我方 boost 使用的 tick（render 層側錄；null = 未使用） */
  myBoostTick: number | null;
}

const STALL_DISCONNECT_MS = 5000;
const ACK_INTERVAL_MS = 250;

export function runBattle(
  root: HTMLElement,
  cfg: BattleConfig,
  debugPanel: DebugPanel | null,
  remote?: RemoteOptions,
): Promise<BattleOutcome> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="battle-screen">
        <canvas class="battle-canvas"></canvas>
        <div class="stall-hint" hidden>對手訊號...</div>
      </div>`;
    const screen = root.querySelector<HTMLElement>('.battle-screen')!;
    const canvas = root.querySelector<HTMLCanvasElement>('.battle-canvas')!;
    const stallHint = root.querySelector<HTMLElement>('.stall-hint')!;
    const renderer = new BattleRenderer(canvas);
    renderer.flipped = remote?.myIndex === 1;
    const viewport = new TouchViewport(canvas, () => renderer.pxPerUnit);
    const hud = new BattleHud(screen);
    const myIndex: 0 | 1 = remote?.myIndex ?? 0;
    const oppIndex: 0 | 1 = myIndex === 0 ? 1 : 0;

    let state: BattleState;
    let aiRng: () => number;
    let pendingBoosts: BoostInput[];
    let collisions: number;
    let maxImpact: number;
    let myBoostTick: number | null;
    let playerBoostState: 'ready' | 'detecting' | 'used';
    let endedAt = 0;
    let endChordPlayed = false;
    // 打擊感頓幀：凍結 render 期間把真實 dt 存著（不丟 tick），
    // 恢復時一次餵回 loop.advance 補跑 —— logic tick 數/順序不變，MP 安全
    let hitstopFrames = 0;
    let bankedMs = 0;
    let lastAlpha = 0;
    let finishing = false; // 致勝凍結中（慢動作收尾），結束才蓋印章
    const loop = new FixedTimestep();

    // --- lockstep 狀態（單機不 gating，這些不會被讀到） ---
    let oppAckTick = 0;
    let peerGone = false;
    let stalledSince = 0;

    function start(): void {
      screen.querySelectorAll('.end-stamp').forEach((el) => el.remove());
      endedAt = 0;
      aiRng = mulberry32((cfg.seed + 1) >>> 0);
      state = createBattle(cfg.p0, cfg.p1, tuning);
      renderer.topTypes = [cfg.p0.type, cfg.p1.type];
      pendingBoosts = [];
      collisions = 0;
      maxImpact = 0;
      myBoostTick = null;
      playerBoostState = 'ready';
      endChordPlayed = false;
      hud.setBoost('ready');
      hitstopFrames = 0;
      bankedMs = 0;
      finishing = false;
      renderer.clearEffects();
      loop.reset();
      viewport.reset(); // 鎖定基準朝向（轉頭找陀螺）
      audio.startBattle();
      debugPanel?.startBattle();
    }
    start();

    let offRoom: (() => void) | null = null;
    let ackTimer: ReturnType<typeof setInterval> | null = null;
    if (remote) {
      offRoom = remote.room.onMessage((msg) => {
        if (msg.t === 'opponentBoost') {
          pendingBoosts.push({ tick: msg.tick, player: oppIndex });
          audio.boost();
        } else if (msg.t === 'opponentAck') {
          if (msg.tick > oppAckTick) oppAckTick = msg.tick;
        } else if (msg.t === 'peerLeft') {
          peerGone = true; // spec §6：輸入已交換，本地跑完即可
        }
      });
      ackTimer = setInterval(() => {
        if (state.phase === 'running') remote.room.send({ t: 'ack', tick: state.tick });
      }, ACK_INTERVAL_MS);
    }

    hud.onBoost(() => {
      if (playerBoostState !== 'ready' || state.phase !== 'running') return;
      playerBoostState = 'detecting';
      hud.setBoost('detecting');
      captureSwing().then((swing) => {
        if (state.phase !== 'running') return;
        if (swing.valid) {
          // 雙人：排程在 +HORIZON 讓對方來得及收到同一 tick；單機立即
          const at = remote ? state.tick + tuning.netHorizonTicks : state.tick;
          pendingBoosts.push({ tick: at, player: myIndex });
          remote?.room.send({ t: 'boost', tick: at });
          myBoostTick = at;
          audio.boost();
          haptics.boosted();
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

    if (debugPanel && !remote) {
      debugPanel.onReplay = () => start();
    }

    let raf = 0;
    let last = performance.now();

    function frame(now: number): void {
      const dt = now - last;
      last = now;
      let stalledThisFrame = false;

      // 頓幀：凍結 render，把 dt 存起來不跑 logic（恢復後一次補回）
      if (hitstopFrames > 0) {
        hitstopFrames--;
        bankedMs += dt;
        renderer.draw(state, lastAlpha, now); // 持續播火花/震屏，但畫面定格在撞擊瞬間
        hud.update(state);
        if (hitstopFrames === 0 && finishing) {
          finishing = false;
          endedAt = now; // 慢動作收尾結束 → 蓋印章
          showEndStamp(screen, state);
        }
        raf = requestAnimationFrame(frame);
        return;
      }

      const alpha = loop.advance(dt + bankedMs, () => {
        if (state.phase !== 'running') return;
        // lockstep gate：不得超前對方 ack + HORIZON
        if (remote && !peerGone && state.tick >= oppAckTick + tuning.netHorizonTicks) {
          stalledThisFrame = true;
          return; // 丟棄這個 tick 的時間，等 ack 進來
        }
        if (!remote) {
          const diff = tuning.ai[cfg.aiLevel];
          if (aiWantsBoost(state, 1, diff, aiRng)) {
            pendingBoosts.push({ tick: state.tick, player: 1 });
          }
        }
        const aliveBefore = state.tops[0].alive && state.tops[1].alive;
        const dueBoosts = pendingBoosts.filter((b) => b.tick === state.tick);
        stepBattle(state, dueBoosts, tuning);
        if (state.events.length) {
          renderer.addHits(state.events, state);
          collisions += state.events.length;
          for (const e of state.events) {
            if (e.impact > maxImpact) maxImpact = e.impact;
            audio.collision(e.impact, e.x, e.y, viewport.panX, viewport.panY);
            haptics.hit(e.impact);
            hud.flashDamage(0, e.damageA);
            hud.flashDamage(1, e.damageB);
            debugPanel?.logCollision(state.tick, e.impact, e.damageA, e.damageB);
            // 重擊頓幀（render-only）：強度→凍結 frame 數
            if (e.impact >= arTuning.punch.hitstopMinImpact) {
              const f = Math.min(
                arTuning.punch.hitstopMaxFrames,
                Math.round((e.impact / 4) * arTuning.punch.hitstopMaxFrames),
              );
              if (f > hitstopFrames) hitstopFrames = f;
            }
          }
        }
        const justEnded = aliveBefore && (!state.tops[0].alive || !state.tops[1].alive);
        if (justEnded && (state.tops[0].deadBy === 'ringout' || state.tops[1].deadBy === 'ringout')) {
          haptics.ringOut();
        }
        // 致勝一擊 → 慢動作收尾凍結（蓋印章前）；音效/震動在此刻播
        if (justEnded && !endChordPlayed) {
          endChordPlayed = true;
          finishing = true;
          hitstopFrames = arTuning.punch.finishFreezeFrames;
          const myWin = state.winner === myIndex + 1;
          audio.endChord(myWin);
          if (state.winner === 0) {
            /* 平手不震 */
          } else if (myWin) {
            haptics.win();
          } else {
            haptics.lose();
          }
          audio.stopBattle();
        }
        debugPanel?.record(state);
      });
      bankedMs = 0;
      lastAlpha = state.phase === 'running' ? alpha : 1;

      viewport.update();
      renderer.panX = viewport.panX;
      renderer.panY = viewport.panY;
      audio.update(state.tops, viewport.panX, viewport.panY);

      if (stalledThisFrame) {
        if (!stalledSince) stalledSince = now;
        stallHint.hidden = now - stalledSince < 400; // 短暫抖動不閃提示
        if (now - stalledSince > STALL_DISCONNECT_MS) {
          peerGone = true; // 視為斷線，free-run 跑完
          stallHint.hidden = true;
        }
      } else {
        stalledSince = 0;
        stallHint.hidden = true;
      }

      renderer.draw(state, state.phase === 'running' ? alpha : 1, now);
      hud.update(state);
      debugPanel?.drawChart();

      // endedAt 由慢動作收尾結束時設定（見 hitstop 區塊）；finishing 期間先不結算
      if (state.phase === 'ended' && endedAt && !finishing) {
        if (now - endedAt > 2200) {
          cancelAnimationFrame(raf);
          hud.destroy();
          viewport.destroy();
          offRoom?.();
          if (ackTimer) clearInterval(ackTimer);
          if (debugPanel) debugPanel.onReplay = null;
          resolve({
            winner: state.winner === -1 ? 0 : state.winner,
            ticks: state.tick,
            collisions,
            maxImpact,
            checksum: checksum(state),
            playerDeadBy: state.tops[0].deadBy,
            aiDeadBy: state.tops[1].deadBy,
            myBoostTick,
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
