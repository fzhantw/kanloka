/**
 * S1 首頁：logo + 紋章圓環 + 單人對戰；建房/加入房號為 M3 預留（disabled）。
 */

export function showHome(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen home-screen">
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
          <button class="btn-secondary" disabled>建立房間（M3）</button>
          <input class="input-field" placeholder="輸入房號 (6位數)" disabled />
        </div>
      </div>
    `;
    root.querySelector('[data-action="single"]')!.addEventListener('click', () => resolve());
  });
}
