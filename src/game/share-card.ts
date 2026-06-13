/**
 * 戰績卡：Canvas 程式繪製 PNG（勝負、紋章、最大力道、時長），
 * Web Share API Level 2 帶檔分享；不支援 files 時 fallback 下載。
 * 無音檔/圖檔資產 —— 全部 canvas 畫。
 */

import { TICK_HZ } from '../engine/fixed';
import type { BattleOutcome } from './battle';

const W = 1080;
const H = 1080;

function drawBadge(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number, win: boolean): void {
  const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.3, r * 0.1, cx, cy, r);
  grad.addColorStop(0, '#9999a1');
  grad.addColorStop(0.45, '#44444f');
  grad.addColorStop(0.8, win ? '#c9a227' : '#2b4b8c');
  grad.addColorStop(1, '#1a1a1e');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = win ? '#ffd700' : '#5b8fe8';
  ctx.lineWidth = 8;
  ctx.stroke();
  ctx.strokeStyle = win ? '#ffd700' : '#5b8fe8';
  ctx.lineWidth = 14;
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const a = -Math.PI / 2 + (i * Math.PI * 2) / 3;
    ctx.beginPath();
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62);
    ctx.stroke();
  }
  ctx.fillStyle = win ? '#ffd700' : '#5b8fe8';
  ctx.beginPath();
  ctx.arc(cx, cy, r * 0.16, 0, Math.PI * 2);
  ctx.fill();
}

export function renderShareCard(outcome: BattleOutcome, playerPower: number, myIndex: 0 | 1): Promise<Blob | null> {
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d')!;
  const myWin = outcome.winner === myIndex + 1;
  const draw = outcome.winner === 0;

  // 底 + 頂緣剪黏飾條
  const bg = ctx.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#1a1a1e');
  bg.addColorStop(1, '#0d0d10');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);
  const strip = ctx.createLinearGradient(0, 0, W, 0);
  strip.addColorStop(0, '#d7402b');
  strip.addColorStop(0.5, '#c9a227');
  strip.addColorStop(1, '#2b4b8c');
  ctx.fillStyle = strip;
  ctx.fillRect(0, 0, W, 16);

  drawBadge(ctx, W / 2, 380, 200, myWin);

  ctx.textAlign = 'center';
  ctx.fillStyle = draw ? '#ffffff' : myWin ? '#ffd700' : '#9999a1';
  ctx.font = '900 150px "Noto Sans TC", sans-serif';
  ctx.fillText(draw ? '平手' : myWin ? '勝利' : '落敗', W / 2, 720);

  // 數據列
  const seconds = Math.round(outcome.ticks / TICK_HZ);
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0');
  const ss = String(seconds % 60).padStart(2, '0');
  const stats: Array<[string, string]> = [
    ['最大力道', `${Math.round(playerPower * 100)}%`],
    ['碰撞', `${outcome.collisions} 次`],
    ['時長', `${mm}:${ss}`],
  ];
  const colW = W / 3;
  stats.forEach(([label, value], i) => {
    const cx = colW * i + colW / 2;
    ctx.fillStyle = '#9999a1';
    ctx.font = '400 36px "Inter", sans-serif';
    ctx.fillText(label, cx, 820);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 64px "Outfit", sans-serif';
    ctx.fillText(value, cx, 890);
  });

  // 品牌
  ctx.fillStyle = '#c9a227';
  ctx.font = '900 70px "Noto Sans TC", sans-serif';
  ctx.fillText('鬥干樂', W / 2, 990);
  ctx.fillStyle = '#9999a1';
  // Gentium 先（含聲調符 lo̍），CJK 落到 Noto Sans TC
  ctx.font = '400 34px "Gentium Plus", "Noto Sans TC", serif';
  ctx.fillText('tàu-kan-lo̍k · 甩手機打陀螺', W / 2, 1040);

  return new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
}

/** 分享戰績：Web Share L2 帶檔，不支援則下載 */
export async function shareCard(
  outcome: BattleOutcome,
  playerPower: number,
  myIndex: 0 | 1,
): Promise<void> {
  const blob = await renderShareCard(outcome, playerPower, myIndex);
  if (!blob) return;
  const file = new File([blob], 'kanloka-result.png', { type: 'image/png' });
  const navAny = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (navAny.canShare && navAny.canShare({ files: [file] })) {
    try {
      await navigator.share({ files: [file], text: '我在鬥干樂的戰績！來打一場 🌀' });
      return;
    } catch {
      /* 使用者取消 → 落到下載 */
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'kanloka-result.png';
  a.click();
  URL.revokeObjectURL(url);
}
