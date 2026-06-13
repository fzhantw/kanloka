/**
 * SWING LAB — M1 debug 頁組裝。
 * 授權 → 即時曲線 → 倒數甩動流程 → 歷史表格 + 直方圖 + 匯出。
 */

import '../../tokens.css';
import '../fonts.css';
import './style.css';

import { needsPermission, requestSensorPermission } from '../sensor/permission';
import { Sampler } from '../sensor/sampler';
import {
  SwingDetector,
  DETECTION_WINDOW_MS,
  NOISE_FLOOR_MEAN_ACCEL,
  type SwingDetection,
} from '../sensor/swing';
import { computeMetrics } from '../analysis/metrics';
import { normalizeSwing, MIN_HISTORY_FOR_CALIBRATION } from '../analysis/normalize';
import { SwingHistory, makeSampleSlice, downloadText } from '../store/history';
import { RealtimeChart, Histogram, type ChartOverlay } from './charts';

const COUNTDOWN_SECONDS = 3;

const app = document.getElementById('app')!;
app.innerHTML = `
  <header class="lab-header">
    <span class="logo">鬥干樂</span>
    <span class="sub">tàu-kan-lo̍k · SWING LAB · M1</span>
  </header>

  <section class="card" id="perm-card">
    <h2>感測器</h2>
    <button id="btn-enable">啟用感測器</button>
    <div class="status-row">
      <span>狀態</span><span class="pill" id="perm-status">未啟用</span>
      <span class="hz"><span id="hz">0</span> Hz</span>
    </div>
    <p class="hint" id="perm-hint">iOS 需在點擊後跳出授權彈窗；Android 通常免授權直接採樣。</p>
  </section>

  <section class="card">
    <h2>即時曲線（最近 3 秒）</h2>
    <canvas class="chart" id="realtime"></canvas>
    <div class="legend">
      <span class="key accel">accel |a| (m/s²)</span>
      <span class="key rot">rotationRate |ω| (°/s)</span>
    </div>
  </section>

  <section class="card">
    <h2>甩動偵測</h2>
    <div class="swing-stage">
      <button id="btn-ready">準備</button>
      <div class="countdown" id="countdown" hidden></div>
      <div class="invalid-banner" id="invalid-banner" hidden>無效甩動（峰值低於 noise floor，已照樣記錄）</div>
      <div class="result-grid" id="result-grid" hidden>
        <div class="metric"><div class="label">powerRaw</div><div class="value" id="r-power-raw">–</div></div>
        <div class="metric"><div class="label">angle °</div><div class="value" id="r-angle">–</div></div>
        <div class="metric"><div class="label">twistRaw</div><div class="value" id="r-twist-raw">–</div></div>
        <div class="metric normalized"><div class="label">power 0–1</div><div class="value" id="r-power">–</div></div>
        <div class="metric normalized"><div class="label">twist 0–1</div><div class="value" id="r-twist">–</div></div>
        <div class="metric"><div class="label">校準</div><div class="value" id="r-calibrated">–</div></div>
      </div>
      <p class="hint">按「準備」→ 倒數 ${COUNTDOWN_SECONDS} 秒 → ${DETECTION_WINDOW_MS / 1000}s 偵測窗內甩出。noise floor = ${NOISE_FLOOR_MEAN_ACCEL} m/s²（峰值區間平均）。</p>
    </div>
  </section>

  <section class="card">
    <h2>歷史（<span id="history-count">0</span> 次）</h2>
    <canvas class="histogram" id="histogram"></canvas>
    <p class="hint">powerRaw 分布 + p5/p25/p50/p75/p95 標線。歷史 ≥ ${MIN_HISTORY_FOR_CALIBRATION} 筆有效甩動後改用個人百分位數校準。</p>
    <div class="table-wrap">
      <table>
        <thead>
          <tr><th>#</th><th>時間</th><th>powerRaw</th><th>angle</th><th>twistRaw</th><th>power</th><th>twist</th><th>Hz</th><th>有效</th></tr>
        </thead>
        <tbody id="history-body"></tbody>
      </table>
    </div>
    <div class="history-actions">
      <button class="secondary" id="btn-export-json">匯出 JSON</button>
      <button class="secondary" id="btn-export-csv">匯出 CSV</button>
      <button class="danger" id="btn-clear">清除歷史</button>
    </div>
  </section>
`;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;

const btnEnable = $<HTMLButtonElement>('btn-enable');
const permStatus = $('perm-status');
const hzEl = $('hz');
const btnReady = $<HTMLButtonElement>('btn-ready');
const countdownEl = $('countdown');
const invalidBanner = $('invalid-banner');
const resultGrid = $('result-grid');
const historyCount = $('history-count');
const historyBody = $('history-body');

const sampler = new Sampler();
const detector = new SwingDetector(sampler);
const history = new SwingHistory();
const realtimeChart = new RealtimeChart($<HTMLCanvasElement>('realtime'));
const histogram = new Histogram($<HTMLCanvasElement>('histogram'));

const overlay: ChartOverlay = { window: null, peak: null };

// ---------- 授權 ----------

function setPermStatus(text: string, cls: '' | 'granted' | 'denied'): void {
  permStatus.textContent = text;
  permStatus.className = `pill ${cls}`;
}

btnEnable.addEventListener('click', () => {
  // requestSensorPermission 必須是 click handler 內第一個同步呼叫
  requestSensorPermission()
    .then((result) => {
      if (result === 'denied') {
        setPermStatus('已拒絕', 'denied');
        $('perm-hint').textContent =
          'iOS 拒絕後不會再彈窗，要去 設定 > Safari > 進階 重置，或關掉分頁重開。';
        return;
      }
      setPermStatus(result === 'granted' ? '已授權' : '免授權', 'granted');
      sampler.start();
      btnEnable.disabled = true;
      btnReady.disabled = false;
      // 2 秒後還是 0 Hz → 多半是桌機或裝置沒有感測器
      setTimeout(() => {
        if (sampler.measuredHz() === 0) {
          $('perm-hint').textContent = '收不到感測器資料 — 桌機沒有 IMU，請用手機開這頁。';
        }
      }, 2000);
    })
    .catch(() => setPermStatus('授權失敗', 'denied'));
});

if (!needsPermission()) {
  $('perm-hint').textContent = '此裝置免授權，按下後直接開始採樣。';
}
btnReady.disabled = true;

// ---------- 甩動流程 ----------

let countdownTimer: ReturnType<typeof setInterval> | null = null;

btnReady.addEventListener('click', () => {
  btnReady.hidden = true;
  resultGrid.hidden = true;
  invalidBanner.hidden = true;
  overlay.peak = null;
  overlay.window = null;
  countdownEl.hidden = false;
  countdownEl.classList.remove('swing-now');

  let remaining = COUNTDOWN_SECONDS;
  countdownEl.textContent = String(remaining);
  countdownTimer = setInterval(() => {
    remaining--;
    if (remaining > 0) {
      countdownEl.textContent = String(remaining);
      return;
    }
    clearInterval(countdownTimer!);
    countdownTimer = null;
    countdownEl.textContent = '甩！';
    countdownEl.classList.add('swing-now');
    armDetection();
  }, 1000);
});

function armDetection(): void {
  detector.arm(onSwingDone);
  overlay.window = {
    start: detector.getWindowStart(),
    end: detector.getWindowStart() + DETECTION_WINDOW_MS,
    active: true,
  };
}

function onSwingDone(d: SwingDetection): void {
  const metrics = computeMetrics(d);
  const normalized = normalizeSwing(
    metrics.powerRaw,
    metrics.twistRaw,
    history.validPowerRaws(),
    history.validTwistRaws(),
  );

  history.add({
    valid: d.valid,
    powerRaw: round3(metrics.powerRaw),
    angle: metrics.angle == null ? null : round3(metrics.angle),
    twistRaw: round3(metrics.twistRaw),
    power: round3(normalized.power),
    twist: round3(normalized.twist),
    calibrated: normalized.calibrated,
    peakMeanAccel: round3(d.peakMeanAccel),
    sampleRateHz: sampler.measuredHz(),
    peakDurationMs: d.peakEnd - d.peakStart,
    samples: makeSampleSlice(d.samples, d.peakStart, d.peakEnd),
  });

  // 顯示結果
  countdownEl.hidden = true;
  btnReady.hidden = false;
  btnReady.textContent = '再甩一次';
  invalidBanner.hidden = d.valid;
  resultGrid.hidden = false;
  $('r-power-raw').textContent = metrics.powerRaw.toFixed(2);
  $('r-angle').textContent = metrics.angle == null ? 'n/a' : metrics.angle.toFixed(0);
  $('r-twist-raw').textContent = metrics.twistRaw.toFixed(0);
  $('r-power').textContent = normalized.power.toFixed(2);
  $('r-twist').textContent = normalized.twist.toFixed(2);
  $('r-calibrated').textContent = normalized.calibrated ? '個人' : '預設';

  if (overlay.window) overlay.window.active = false;
  overlay.peak = d.valid ? { start: d.peakStart, end: d.peakEnd } : null;
  detector.reset();
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

// ---------- 歷史面板 ----------

function renderHistory(): void {
  const records = history.all();
  historyCount.textContent = String(records.length);
  historyBody.innerHTML = [...records]
    .reverse()
    .map((r, i) => {
      const time = r.at.slice(11, 19);
      return `<tr class="${r.valid ? '' : 'invalid'}">
        <td>${records.length - i}</td>
        <td>${time}</td>
        <td>${r.powerRaw.toFixed(2)}</td>
        <td>${r.angle == null ? '–' : r.angle.toFixed(0)}</td>
        <td>${r.twistRaw.toFixed(0)}</td>
        <td>${r.power.toFixed(2)}</td>
        <td>${r.twist.toFixed(2)}</td>
        <td>${r.sampleRateHz}</td>
        <td class="${r.valid ? '' : 'flag'}">${r.valid ? '✓' : '✗'}</td>
      </tr>`;
    })
    .join('');
  histogram.draw(records.map((r) => r.powerRaw));
}

history.onChange(renderHistory);
renderHistory();

$('btn-export-json').addEventListener('click', () =>
  downloadText('kanloka-swings.json', history.exportJSON(), 'application/json'),
);
$('btn-export-csv').addEventListener('click', () =>
  downloadText('kanloka-swings.csv', history.exportCSV(), 'text/csv'),
);
$('btn-clear').addEventListener('click', () => {
  if (confirm('確定清除全部甩動歷史？')) history.clear();
});

// ---------- 即時渲染迴圈 ----------

function frame(): void {
  realtimeChart.draw(sampler.getRecent(), overlay);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

setInterval(() => {
  hzEl.textContent = String(sampler.measuredHz());
}, 500);
