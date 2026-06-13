/**
 * S4 房間等待：房號大字（Young Serif）、分享連結、對手加入動畫、陣營顯示。
 * resolve 於收到 matched；連線中斷 reject。
 */

import type { ServerMsg, TopTypeKey } from '../../../shared/protocol';
import type { RoomClient } from '../../net/room';
import { tuning } from '../../engine/tuning';

export interface MatchedInfo {
  seed: number;
  opponentTop: TopTypeKey;
  youAre: 0 | 1;
}

export function showRoom(
  root: HTMLElement,
  room: RoomClient,
  status: string = '等待對手加入...',
): Promise<MatchedInfo> {
  return new Promise((resolve, reject) => {
    const shareUrl = `${location.origin}/r/${room.code}`;
    const inviteText = `來打陀螺！房號 ${room.code} —— 點連結加入，甩手機對戰 🌀`;
    root.innerHTML = `
      <div class="screen room-screen">
        <header class="screen-header"><h2>等待對手</h2></header>
        <div class="room-code-box">
          <div class="room-code">${room.code.slice(0, 3)} ${room.code.slice(3)}</div>
          <button class="btn-ghost share-btn" data-action="share">分享連結</button>
        </div>
        <div class="room-waiting">
          <div class="waiting-ring"></div>
          <p class="waiting-status">${status}</p>
        </div>
        <p class="room-side">你的陣營：Player ${room.youAre + 1}</p>
      </div>
    `;
    const statusEl = root.querySelector<HTMLElement>('.waiting-status')!;

    root.querySelector('[data-action="share"]')!.addEventListener('click', () => {
      if (navigator.share) {
        navigator.share({ title: '鬥干樂 對戰邀請', text: inviteText, url: shareUrl }).catch(() => {});
      } else {
        navigator.clipboard?.writeText(`${inviteText}\n${shareUrl}`);
        statusEl.textContent = '邀請已複製！';
      }
    });

    const off = room.onMessage((msg: ServerMsg) => {
      if (msg.t === 'matched') {
        off();
        statusEl.textContent = `對手已加入（${tuning.types[msg.opponentTop].label}）`;
        setTimeout(
          () => resolve({ seed: msg.seed, opponentTop: msg.opponentTop, youAre: msg.youAre }),
          600,
        );
      } else if (msg.t === 'peerLeft' && room.closed) {
        off();
        reject(new Error('connection lost'));
      }
    });
  });
}
