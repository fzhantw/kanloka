/**
 * S7 結算：勝負 + 戰鬥數據（最大力道、碰撞次數、戰鬥時長）+
 * 再來一場 / 更換陀螺。
 */

import { TICK_HZ } from '../../engine/fixed';
import type { BattleOutcome } from '../battle';
import { shareCard } from '../share-card';

export type ResultChoice = 'again' | 'change';

export function showResult(
  root: HTMLElement,
  outcome: BattleOutcome,
  playerPower: number,
  myIndex: 0 | 1 = 0,
  secondaryLabel = '更換陀螺',
): Promise<ResultChoice> {
  return new Promise((resolve) => {
    const seconds = Math.round(outcome.ticks / TICK_HZ);
    const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    const myWin = outcome.winner === myIndex + 1;
    const oppWin = outcome.winner !== 0 && !myWin;
    // outcome 的 deadBy 是全域 slot；換算成敵我
    const myDeadBy = myIndex === 0 ? outcome.playerDeadBy : outcome.aiDeadBy;
    const oppDeadBy = myIndex === 0 ? outcome.aiDeadBy : outcome.playerDeadBy;
    const title = myWin ? '勝利' : oppWin ? '落敗' : '平手';
    const titleClass = myWin ? 'win' : oppWin ? 'lose' : 'draw';
    const how = myWin
      ? oppDeadBy === 'ringout'
        ? '對手 RING OUT'
        : '對手轉速歸零'
      : oppWin
        ? myDeadBy === 'ringout'
          ? '你被撞出場外'
          : '你的轉速歸零'
        : '雙雙停轉';

    root.innerHTML = `
      <div class="screen result-screen">
        <div class="result-title ${titleClass}">${title}</div>
        <p class="result-how">${how}</p>
        <div class="result-emblem ${titleClass}"><canvas class="emblem-canvas" width="320" height="320"></canvas></div>
        <div class="result-stats">
          <div class="stat-line"><span>最大力道</span><strong>${Math.round(playerPower * 100)}%</strong></div>
          <div class="stat-line"><span>碰撞次數</span><strong>${outcome.collisions} 次</strong></div>
          <div class="stat-line"><span>戰鬥時長</span><strong>${mm}:${ss}</strong></div>
          <div class="stat-line"><span>充能時點</span><strong>${
            outcome.myBoostTick == null ? '未使用' : `${(outcome.myBoostTick / TICK_HZ).toFixed(1)}s`
          }</strong></div>
        </div>
        <div class="screen-footer">
          <button class="btn-primary" data-action="again">再來一場</button>
          <button class="btn-secondary" data-action="change">${secondaryLabel}</button>
          <button class="btn-ghost" data-action="share">分享戰績</button>
        </div>
      </div>
    `;
    drawEmblem(root.querySelector<HTMLCanvasElement>('.emblem-canvas')!, myWin, myIndex);
    root.querySelector('[data-action="again"]')!.addEventListener('click', () => resolve('again'));
    root
      .querySelector('[data-action="change"]')!
      .addEventListener('click', () => resolve('change'));
    root.querySelector('[data-action="share"]')!.addEventListener('click', () => {
      void shareCard(outcome, playerPower, myIndex);
    });
  });
}

/** 結算徽章：金屬陀螺，勝利鍍金、落敗用陣營色 */
function drawEmblem(canvas: HTMLCanvasElement, win: boolean, myIndex: 0 | 1): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const c = canvas.width / 2;
  const r = c * 0.78;
  const faction = myIndex === 0 ? '#d7402b' : '#2b4b8c';
  const accent = win ? '#ffd700' : myIndex === 0 ? '#ff6b50' : '#5b8fe8';
  const rim = win ? '#ffd700' : faction;

  const grad = ctx.createRadialGradient(c - r * 0.3, c - r * 0.3, r * 0.1, c, c, r);
  grad.addColorStop(0, '#9999a1');
  grad.addColorStop(0.45, '#44444f');
  grad.addColorStop(0.8, win ? '#c9a227' : faction);
  grad.addColorStop(1, '#1a1a1e');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(c, c, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = rim;
  ctx.lineWidth = 6;
  ctx.stroke();

  ctx.strokeStyle = accent;
  ctx.lineWidth = 12;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(c, c);
    ctx.lineTo(c + Math.cos(a) * r * 0.62, c + Math.sin(a) * r * 0.62);
    ctx.stroke();
  }
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.arc(c, c, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}
