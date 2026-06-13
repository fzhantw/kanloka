/**
 * S1 首頁：logo + 紋章圓環 + 單人對戰 / 建立房間 / 輸入房號加入。
 * URL 帶 ?room=CODE（分享連結）時直接以 join 模式返回，跳過首頁。
 */

import { isValidRoomCode } from '../../../shared/protocol';

export type HomeChoice =
  | { mode: 'single' }
  | { mode: 'create' }
  | { mode: 'join'; code: string }
  | { mode: 'settings' };

export function showHome(root: HTMLElement): Promise<HomeChoice> {
  const params = new URLSearchParams(location.search);
  const roomParam = (params.get('room') ?? '').toUpperCase();
  if (isValidRoomCode(roomParam)) {
    // 從分享連結進來：清掉參數避免重整重複觸發，直接走加入流程
    history.replaceState(null, '', location.pathname + (params.has('debug') ? '?debug=1' : ''));
    return Promise.resolve({ mode: 'join', code: roomParam });
  }

  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen home-screen">
        <button class="settings-gear" data-action="settings" aria-label="設定">⚙</button>
        <header class="home-logo">
          <h1 class="logo-text">干樂仔</h1>
          <p class="logo-sub">KAN-LO̍K-Á</p>
        </header>
        <div class="home-emblem">
          <div class="emblem-ring outer"></div>
          <div class="emblem-ring inner"></div>
          <div class="emblem-core"></div>
        </div>
        <div class="home-actions">
          <button class="btn-primary" data-action="single">單人對戰</button>
          <button class="btn-secondary" data-action="create">建立房間</button>
          <div class="join-row">
            <input class="input-field join-input" placeholder="輸入房號 (6位數)" maxlength="7"
              autocapitalize="characters" autocomplete="off" />
            <button class="btn-secondary join-btn" disabled>加入</button>
          </div>
        </div>
      </div>
    `;
    root.querySelector('[data-action="settings"]')!.addEventListener('click', () =>
      resolve({ mode: 'settings' }),
    );
    root.querySelector('[data-action="single"]')!.addEventListener('click', () =>
      resolve({ mode: 'single' }),
    );
    root.querySelector('[data-action="create"]')!.addEventListener('click', () =>
      resolve({ mode: 'create' }),
    );
    const input = root.querySelector<HTMLInputElement>('.join-input')!;
    const joinBtn = root.querySelector<HTMLButtonElement>('.join-btn')!;
    const normalized = (): string => input.value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    input.addEventListener('input', () => {
      joinBtn.disabled = !isValidRoomCode(normalized());
    });
    joinBtn.addEventListener('click', () => resolve({ mode: 'join', code: normalized() }));
  });
}
