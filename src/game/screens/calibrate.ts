/**
 * S3 感測器授權 + 校準：requestPermission 必須在 click handler 內同步呼叫；
 * 3 次練習甩引導「一輕、一中、一重」—— 校準樣本若全是同力道，
 * 百分位數會把雜訊拉滿 0–1（M1 實測踩過的坑）。可跳過用預設曲線。
 */

import { needsPermission, requestSensorPermission } from '../../sensor/permission';
import { sampler, captureSwing, countdown, history, audio } from '../shared';
import { MIN_HISTORY_FOR_CALIBRATION } from '../../analysis/normalize';
import { isInAppBrowser } from '../../net/room';

const PRACTICE_HINTS = ['第 1 甩：輕輕甩', '第 2 甩：中等力道', '第 3 甩：全力甩！'];

/** LINE/FB 等 in-app webview 授權失敗時的引導，避免玩家卡死在無回應的按鈕 */
function deniedMessage(): string {
  if (isInAppBrowser()) {
    return (
      '這個 App 的內建瀏覽器擋住了動作感測器，請改用系統瀏覽器開啟：\n' +
      '・LINE：點右下角「≡」→「在預設瀏覽器開啟」\n' +
      '・Messenger：點右上角「⋯」→「在瀏覽器開啟」\n' +
      '開啟後重新點「啟用感測器」即可。'
    );
  }
  return '授權被拒：請關閉分頁重開，或在 設定 > Safari 重置權限';
}

/** in-app webview 的引導要保留換行排版 */
function applyHint(el: HTMLElement, msg: string): void {
  el.textContent = msg;
  el.classList.toggle('guide', isInAppBrowser());
}

export function showCalibrate(root: HTMLElement): Promise<void> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen calibrate-screen">
        <header class="screen-header"><h2>感測器校準</h2></header>
        <div class="calibrate-hero">
          <div class="phone-glyph">📳</div>
          <p class="perm-hint">需要動作感測器權限來偵測你的甩動</p>
        </div>
        <div class="calibrate-actions">
          <button class="btn-primary" data-action="start">啟用感測器並校準</button>
          <button class="btn-ghost" data-action="skip">跳過，使用預設</button>
        </div>
        <div class="practice-list" hidden>
          <h3 class="practice-title">練習甩動</h3>
          ${PRACTICE_HINTS.map(
            (_, i) => `
            <div class="practice-row" data-row="${i}">
              <span class="practice-label">甩動 ${i + 1}</span>
              <span class="practice-bar"><span class="practice-fill"></span></span>
            </div>`,
          ).join('')}
          <p class="practice-status"></p>
        </div>
      </div>
    `;
    const startBtn = root.querySelector<HTMLButtonElement>('[data-action="start"]')!;
    const skipBtn = root.querySelector<HTMLButtonElement>('[data-action="skip"]')!;
    const permHint = root.querySelector<HTMLElement>('.perm-hint')!;
    const practiceList = root.querySelector<HTMLElement>('.practice-list')!;
    const status = root.querySelector<HTMLElement>('.practice-status')!;

    if (history.validPowerRaws().length >= MIN_HISTORY_FOR_CALIBRATION) {
      permHint.textContent = `已有 ${history.validPowerRaws().length} 筆甩動歷史，將用個人校準曲線`;
    }

    // 跳過仍需授權 —— 之後的甩出階段要用感測器
    skipBtn.addEventListener('click', () => {
      audio.unlock(); // 在 user gesture 內解鎖 iOS AudioContext
      requestSensorPermission().then((r) => {
        if (r === 'denied') {
          applyHint(permHint, deniedMessage());
          return;
        }
        sampler.start();
        resolve();
      });
    });

    startBtn.addEventListener('click', () => {
      audio.unlock(); // 在 user gesture 內解鎖 iOS AudioContext
      // 同一個 gesture tick 內同步呼叫，不能先 await 其他東西
      requestSensorPermission().then(async (r) => {
        if (r === 'denied') {
          applyHint(permHint, deniedMessage());
          return;
        }
        sampler.start();
        startBtn.disabled = true;
        skipBtn.hidden = true;
        practiceList.hidden = false;

        for (let i = 0; i < PRACTICE_HINTS.length; i++) {
          const row = root.querySelector<HTMLElement>(`[data-row="${i}"]`)!;
          row.classList.add('active');
          await countdown(3, (n) => {
            status.textContent = `${PRACTICE_HINTS[i]} — ${n}`;
          });
          status.textContent = `${PRACTICE_HINTS[i]} — 甩！`;
          const swing = await captureSwing();
          const fill = row.querySelector<HTMLElement>('.practice-fill')!;
          fill.style.width = `${Math.round(swing.power * 100)}%`;
          row.classList.remove('active');
          row.classList.add(swing.valid ? 'done' : 'failed');
        }
        status.textContent = '校準完成！';
        setTimeout(resolve, 800);
      });
    });

    // Android / 桌機免授權：按鈕文案調整
    if (!needsPermission()) {
      startBtn.textContent = '開始校準';
    }
  });
}
