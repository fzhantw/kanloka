/**
 * 桌機首頁：遊戲需要手機感測器，桌機顯示 QR code 引導用手機開，
 * 不露出壞掉的遊戲（?debug=1 例外，給調校用）。
 */

import qrcode from 'qrcode-generator';

/** 桌機判定：無觸控點（手機/平板 maxTouchPoints > 0） */
export function isDesktop(): boolean {
  return (navigator.maxTouchPoints ?? 0) === 0;
}

function qrModules(url: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(url);
  qr.make();
  const n = qr.getModuleCount();
  const grid: boolean[][] = [];
  for (let r = 0; r < n; r++) {
    grid[r] = [];
    for (let c = 0; c < n; c++) grid[r][c] = qr.isDark(r, c);
  }
  return grid;
}

export function showDesktopQR(root: HTMLElement): void {
  const url = location.origin + '/';
  const grid = qrModules(url);
  const n = grid.length;
  const px = 8;
  const pad = 4;
  const size = (n + pad * 2) * px;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#0d0d10';
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if (grid[r][c]) ctx.fillRect((c + pad) * px, (r + pad) * px, px, px);
    }
  }

  root.innerHTML = `
    <div class="screen desktop-screen">
      <header class="home-logo">
        <h1 class="logo-text">鬥干樂</h1>
        <p class="logo-sub">tàu-kan-lo̍k</p>
      </header>
      <div class="qr-box"></div>
      <p class="desktop-hint">這個遊戲要用手機甩 —— 用手機相機掃描上方 QR code 開始</p>
      <p class="desktop-sub">${url}</p>
    </div>
  `;
  root.querySelector('.qr-box')!.appendChild(canvas);
}
