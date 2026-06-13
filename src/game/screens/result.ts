/**
 * S7 結算：勝負 + 戰鬥數據（最大力道、碰撞次數、戰鬥時長）+
 * 再來一場 / 更換陀螺。
 */

import { TICK_HZ } from '../../engine/fixed';
import type { BattleOutcome } from '../battle';

export type ResultChoice = 'again' | 'change';

export function showResult(
  root: HTMLElement,
  outcome: BattleOutcome,
  playerPower: number,
): Promise<ResultChoice> {
  return new Promise((resolve) => {
    const seconds = Math.round(outcome.ticks / TICK_HZ);
    const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
    const ss = String(seconds % 60).padStart(2, '0');
    const title = outcome.winner === 1 ? '勝利' : outcome.winner === 2 ? '落敗' : '平手';
    const titleClass = outcome.winner === 1 ? 'win' : outcome.winner === 2 ? 'lose' : 'draw';
    const how =
      outcome.winner === 1
        ? outcome.aiDeadBy === 'ringout'
          ? '對手 RING OUT'
          : '對手轉速歸零'
        : outcome.winner === 2
          ? outcome.playerDeadBy === 'ringout'
            ? '你被撞出場外'
            : '你的轉速歸零'
          : '雙雙停轉';

    root.innerHTML = `
      <div class="screen result-screen">
        <div class="result-title ${titleClass}">${title}</div>
        <p class="result-how">${how}</p>
        <div class="result-emblem ${titleClass}"></div>
        <div class="result-stats">
          <div class="stat-line"><span>最大力道</span><strong>${Math.round(playerPower * 100)}%</strong></div>
          <div class="stat-line"><span>碰撞次數</span><strong>${outcome.collisions} 次</strong></div>
          <div class="stat-line"><span>戰鬥時長</span><strong>${mm}:${ss}</strong></div>
        </div>
        <div class="screen-footer">
          <button class="btn-primary" data-action="again">再來一場</button>
          <button class="btn-secondary" data-action="change">更換陀螺</button>
        </div>
      </div>
    `;
    root.querySelector('[data-action="again"]')!.addEventListener('click', () => resolve('again'));
    root
      .querySelector('[data-action="change"]')!
      .addEventListener('click', () => resolve('change'));
  });
}
