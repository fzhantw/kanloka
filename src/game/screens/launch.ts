/**
 * S5 甩出階段：握持指引 → 3-2-1 倒數 → 1.5s 偵測窗 → 甩出結果
 * （力道直立計量條 + 力道/角度/旋勁讀數板，對齊 Figma S5/S5b）。
 * angle 取相對值：以倒數開始時的 yaw 為基準的偏移量，不用絕對方位。
 * 無效甩動 → 最低保底參數入場，不卡關。
 */

import type { LaunchParams } from '../../engine/state';
import type { TopTypeKey } from '../../engine/tuning';
import { tuning } from '../../engine/tuning';
import { captureSwing, countdown, latestYaw, signedAngleDiffDeg } from '../shared';

const FLOOR_PARAMS = { power: 0.05, twist: 0.05 };
const PERFECT_THRESHOLD = 0.95;

/** 共用的甩動→參數換算（無效甩動給保底） */
function swingToParams(
  swing: Awaited<ReturnType<typeof captureSwing>>,
  baselineYaw: number | null,
  type: TopTypeKey,
): LaunchParams {
  const power = swing.valid ? swing.power : FLOOR_PARAMS.power;
  const twist = swing.valid ? swing.twist : FLOOR_PARAMS.twist;
  let angleOffsetDeg = 0;
  if (swing.valid && swing.angle != null && baselineYaw != null) {
    angleOffsetDeg = signedAngleDiffDeg(swing.angle, baselineYaw);
    const clamp = tuning.angleClampDeg;
    angleOffsetDeg = Math.min(clamp, Math.max(-clamp, angleOffsetDeg));
  }
  return { type, power, twist, angleOffset: (angleOffsetDeg * Math.PI) / 180 };
}

export function showLaunch(root: HTMLElement, type: TopTypeKey): Promise<LaunchParams> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen launch-screen">
        <header class="screen-header"><h2>甩出你的陀螺</h2></header>
        <div class="launch-stage">
          <p class="hold-hint">握緊手機，像拉射線一樣甩出去</p>
          <div class="big-countdown" hidden></div>
          <button class="btn-primary" data-action="ready">準備好了</button>
        </div>
        <div class="launch-result" hidden>
          <div class="gauge-wrap">
            <div class="vertical-gauge"><div class="gauge-fill"></div></div>
          </div>
          <div class="readouts">
            <div class="plate"><span class="plate-label">力道</span><span class="plate-value" data-r="power">–</span></div>
            <div class="plate"><span class="plate-label">角度</span><span class="plate-value" data-r="angle">–</span></div>
            <div class="plate"><span class="plate-label">旋勁</span><span class="plate-value" data-r="twist">–</span></div>
          </div>
          <div class="perfect-badge" hidden>PERFECT!</div>
          <p class="invalid-hint" hidden>沒偵測到甩動 —— 以保底力道入場</p>
        </div>
      </div>
    `;
    const stage = root.querySelector<HTMLElement>('.launch-stage')!;
    const readyBtn = root.querySelector<HTMLButtonElement>('[data-action="ready"]')!;
    const big = root.querySelector<HTMLElement>('.big-countdown')!;
    const resultPanel = root.querySelector<HTMLElement>('.launch-result')!;

    readyBtn.addEventListener('click', async () => {
      readyBtn.hidden = true;
      big.hidden = false;
      const baselineYaw = latestYaw(); // 入場角基準：倒數開始時的朝向
      await countdown(3, (n) => {
        big.textContent = String(n);
      });
      big.textContent = '甩！';
      big.classList.add('swing-now');

      const swing = await captureSwing();
      const power = swing.valid ? swing.power : FLOOR_PARAMS.power;
      const twist = swing.valid ? swing.twist : FLOOR_PARAMS.twist;
      let angleOffsetDeg = 0;
      if (swing.valid && swing.angle != null && baselineYaw != null) {
        angleOffsetDeg = signedAngleDiffDeg(swing.angle, baselineYaw);
        const clamp = tuning.angleClampDeg;
        angleOffsetDeg = Math.min(clamp, Math.max(-clamp, angleOffsetDeg));
      }

      // 結果展示
      stage.hidden = true;
      resultPanel.hidden = false;
      resultPanel.querySelector<HTMLElement>('[data-r="power"]')!.textContent = `${Math.round(power * 100)}%`;
      resultPanel.querySelector<HTMLElement>('[data-r="angle"]')!.textContent = `${Math.round(angleOffsetDeg)}°`;
      resultPanel.querySelector<HTMLElement>('[data-r="twist"]')!.textContent = String(
        Math.round(swing.twistRaw),
      );
      const fill = resultPanel.querySelector<HTMLElement>('.gauge-fill')!;
      requestAnimationFrame(() => {
        fill.style.height = `${Math.round(power * 100)}%`;
      });
      if (power >= PERFECT_THRESHOLD) {
        resultPanel.querySelector<HTMLElement>('.perfect-badge')!.hidden = false;
      }
      if (!swing.valid) {
        resultPanel.querySelector<HTMLElement>('.invalid-hint')!.hidden = false;
      }

      setTimeout(() => {
        resolve({
          type,
          power,
          twist,
          angleOffset: (angleOffsetDeg * Math.PI) / 180,
        });
      }, 1800);
    });
  });
}

/**
 * S5 雙人版：倒數對齊 server 的 startAt（已換算本地時間），
 * 偵測窗開啟時間雙方同步。capture 完即 resolve（flow 接著送 launch、
 * 等對手），結果面板留在畫面上，用 setLaunchStatus 更新等待文案。
 */
export function showLaunchMp(
  root: HTMLElement,
  type: TopTypeKey,
  windowOpensAtLocal: number,
): Promise<LaunchParams> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen launch-screen">
        <header class="screen-header"><h2>甩出你的陀螺</h2></header>
        <div class="launch-stage">
          <p class="hold-hint">握緊手機，像拉射線一樣甩出去</p>
          <div class="big-countdown"></div>
        </div>
        <div class="launch-result" hidden>
          <div class="gauge-wrap">
            <div class="vertical-gauge"><div class="gauge-fill"></div></div>
          </div>
          <div class="readouts">
            <div class="plate"><span class="plate-label">力道</span><span class="plate-value" data-r="power">–</span></div>
            <div class="plate"><span class="plate-label">角度</span><span class="plate-value" data-r="angle">–</span></div>
            <div class="plate"><span class="plate-label">旋勁</span><span class="plate-value" data-r="twist">–</span></div>
          </div>
          <div class="perfect-badge" hidden>PERFECT!</div>
          <p class="invalid-hint launch-status" hidden></p>
        </div>
      </div>
    `;
    const stage = root.querySelector<HTMLElement>('.launch-stage')!;
    const big = root.querySelector<HTMLElement>('.big-countdown')!;
    const resultPanel = root.querySelector<HTMLElement>('.launch-result')!;
    const baselineYaw = latestYaw();

    const tick = setInterval(() => {
      const msLeft = windowOpensAtLocal - Date.now();
      if (msLeft <= 0) {
        clearInterval(tick);
        big.textContent = '甩！';
        big.classList.add('swing-now');
        captureSwing().then((swing) => {
          const params = swingToParams(swing, baselineYaw, type);
          stage.hidden = true;
          resultPanel.hidden = false;
          resultPanel.querySelector<HTMLElement>('[data-r="power"]')!.textContent =
            `${Math.round(params.power * 100)}%`;
          resultPanel.querySelector<HTMLElement>('[data-r="angle"]')!.textContent =
            `${Math.round((params.angleOffset * 180) / Math.PI)}°`;
          resultPanel.querySelector<HTMLElement>('[data-r="twist"]')!.textContent = String(
            Math.round(swing.twistRaw),
          );
          const fill = resultPanel.querySelector<HTMLElement>('.gauge-fill')!;
          requestAnimationFrame(() => {
            fill.style.height = `${Math.round(params.power * 100)}%`;
          });
          if (params.power >= PERFECT_THRESHOLD) {
            resultPanel.querySelector<HTMLElement>('.perfect-badge')!.hidden = false;
          }
          resolve(params);
        });
      } else {
        big.textContent = String(Math.ceil(msLeft / 1000));
      }
    }, 100);
  });
}

/** 更新雙人甩出後的等待文案（等對手 / 對手超時等） */
export function setLaunchStatus(root: HTMLElement, text: string): void {
  const el = root.querySelector<HTMLElement>('.launch-status');
  if (el) {
    el.hidden = false;
    el.textContent = text;
  }
}
