/**
 * S8 設定：音效 / 震動開關、甩動靈敏度滑桿、重新校準。
 * 全部 localStorage 持久化；結構對齊 Figma S8。震動在不支援的裝置停用並標註。
 * 回傳 'recalibrate' 表示玩家要求重跑校準（由 flow 接手），'back' 為返回。
 */

import { getSettings, setSetting } from '../settings';

export type SettingsResult = 'back' | 'recalibrate';

const vibrateSupported =
  typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

export function showSettings(root: HTMLElement): Promise<SettingsResult> {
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
          <div class="setting-row column">
            <span class="setting-label">甩動靈敏度 <span class="sens-val">${s.sensitivity.toFixed(2)}×</span></span>
            <input type="range" class="sens-slider" min="0.6" max="1.4" step="0.05" value="${s.sensitivity}" />
          </div>
          <button class="setting-row action" data-action="recalibrate">
            <span class="setting-label">重新校準</span>
            <span class="chevron-right">›</span>
          </button>
        </div>
        <p class="settings-foot">tàu-kan-lo̍k</p>
      </div>
    `;
    root.querySelectorAll<HTMLInputElement>('.toggle').forEach((el) => {
      el.addEventListener('change', () => {
        const key = el.dataset.key as 'sound' | 'vibrate';
        setSetting(key, el.checked);
      });
    });
    const slider = root.querySelector<HTMLInputElement>('.sens-slider')!;
    const sensVal = root.querySelector<HTMLElement>('.sens-val')!;
    slider.addEventListener('input', () => {
      const v = Number(slider.value);
      setSetting('sensitivity', v);
      sensVal.textContent = `${v.toFixed(2)}×`;
    });
    root.querySelector('[data-action="back"]')!.addEventListener('click', () => resolve('back'));
    root
      .querySelector('[data-action="recalibrate"]')!
      .addEventListener('click', () => resolve('recalibrate'));
  });
}
