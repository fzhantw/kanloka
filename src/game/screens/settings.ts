/**
 * S8 設定：音效 / 震動開關（localStorage 持久化）。
 * 結構對齊 Figma S8（toggle 列），震動開關在不支援震動的裝置上停用並標註。
 * 重新校準 / 靈敏度為 P2，此處僅放音效與震動兩個 M4 要求接上的開關。
 */

import { getSettings, setSetting } from '../settings';

const vibrateSupported =
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export function showSettings(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    const s = getSettings();
    root.innerHTML = `
      <div class="screen settings-screen">
        <header class="screen-header with-back">
          <button class="chevron-back" data-action="back" aria-label="返回">‹</button>
          <h2>設定</h2>
        </header>
        <div class="settings-list">
          <label class="setting-row">
            <span class="setting-label">音效</span>
            <input type="checkbox" class="toggle" data-key="sound" ${s.sound ? 'checked' : ''} />
          </label>
          <label class="setting-row ${vibrateSupported ? '' : 'disabled'}">
            <span class="setting-label">震動${vibrateSupported ? '' : '（此裝置不支援）'}</span>
            <input type="checkbox" class="toggle" data-key="vibrate"
              ${s.vibrate ? 'checked' : ''} ${vibrateSupported ? '' : 'disabled'} />
          </label>
        </div>
        <p class="settings-foot">KAN-LO̍K-Á</p>
      </div>
    `;
    root.querySelectorAll<HTMLInputElement>('.toggle').forEach((el) => {
      el.addEventListener('change', () => {
        const key = el.dataset.key as 'sound' | 'vibrate';
        setSetting(key, el.checked);
      });
    });
    root.querySelector('[data-action="back"]')!.addEventListener('click', () => resolve());
  });
}
