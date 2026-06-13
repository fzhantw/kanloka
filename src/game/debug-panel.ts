/**
 * ?debug=1 調校面板：滑桿即時改 tuning、雙方 spin 曲線圖、
 * 一鍵重播（同 seed + 同甩出參數，不用真的甩手機）。
 */

import { tuning } from '../engine/tuning';
import { arTuning } from './ar-tuning';
import type { BattleState } from '../engine/state';
import { TICK_HZ } from '../engine/fixed';

interface SliderDef {
  path: string;
  label: string;
  min: number;
  max: number;
  step: number;
}

const SLIDERS: SliderDef[] = [
  { path: 'bowlInnerR', label: '內圈半徑', min: 0.1, max: 1.5, step: 0.05 },
  { path: 'bowlKInner', label: '內圈向心', min: 0, max: 6, step: 0.1 },
  { path: 'bowlKOuter', label: '外圈向心', min: 0, max: 8, step: 0.1 },
  { path: 'dragPerTick', label: '阻尼', min: 0, max: 0.02, step: 0.0005 },
  { path: 'restitution', label: '彈性', min: 0.1, max: 1.2, step: 0.05 },
  { path: 'collisionDamageK', label: '碰撞傷害K', min: 0, max: 80, step: 1 },
  { path: 'collisionSelfDamageFrac', label: '自損比例', min: 0, max: 1, step: 0.05 },
  { path: 'twistAttackK', label: '旋勁攻擊K', min: 0, max: 1.5, step: 0.05 },
  { path: 'powerCurveBias', label: 'power曲線', min: 0, max: 1, step: 0.05 },
  { path: 'launchSpeedMin', label: '入場速度min', min: 0.2, max: 3, step: 0.1 },
  { path: 'launchSpeedMax', label: '入場速度max', min: 1, max: 6, step: 0.1 },
  { path: 'twistSpiralK', label: '入場螺旋K', min: 0, max: 3, step: 0.1 },
  { path: 'boostRestoreFrac', label: '充能回復', min: 0, max: 0.5, step: 0.02 },
  { path: 'boostAttackBonus', label: '充能攻擊倍率', min: 1, max: 3, step: 0.1 },
  { path: 'boostDurationTicks', label: '充能時長tick', min: 30, max: 600, step: 30 },
  { path: 'types.attack.decayPerTick', label: '攻擊型衰減', min: 0.1, max: 3, step: 0.05 },
  { path: 'types.defense.decayPerTick', label: '防禦型衰減', min: 0.1, max: 3, step: 0.05 },
  { path: 'types.stamina.decayPerTick', label: '耐力型衰減', min: 0.1, max: 3, step: 0.05 },
  { path: 'types.attack.attackFactor', label: '攻擊型攻擊', min: 0.2, max: 3, step: 0.1 },
  { path: 'types.defense.armorFactor', label: '防禦型護甲', min: 0.5, max: 3, step: 0.1 },
  { path: 'types.defense.mass', label: '防禦型質量', min: 0.5, max: 3, step: 0.1 },
];

function getPath(obj: unknown, path: string): number {
  let cur = obj as Record<string, unknown>;
  const parts = path.split('.');
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] as Record<string, unknown>;
  return cur[parts[parts.length - 1]] as number;
}

function setPath(obj: unknown, path: string, value: number): void {
  let cur = obj as Record<string, unknown>;
  const parts = path.split('.');
  for (let i = 0; i < parts.length - 1; i++) cur = cur[parts[i]] as Record<string, unknown>;
  cur[parts[parts.length - 1]] = value;
}

export class DebugPanel {
  private root: HTMLElement;
  private chart: HTMLCanvasElement;
  private spinLog: [number[], number[]] = [[], []];
  private spinMaxSeen = 1;
  onReplay: (() => void) | null = null;

  constructor() {
    this.root = document.createElement('div');
    this.root.className = 'debug-panel collapsed';
    this.root.innerHTML = `
      <button class="dp-toggle">調校</button>
      <div class="dp-body">
        <div class="dp-actions">
          <button class="dp-replay">重播上一場（同 seed）</button>
        </div>
        <canvas class="dp-chart"></canvas>
        <div class="dp-pace">節奏：—</div>
        <div class="dp-log"></div>
        <div class="dp-sliders"></div>
        <div class="dp-subhead">打擊感（render）</div>
        <div class="dp-sliders-ar"></div>
      </div>
    `;
    document.body.appendChild(this.root);
    this.chart = this.root.querySelector<HTMLCanvasElement>('.dp-chart')!;
    this.paceEl = this.root.querySelector<HTMLElement>('.dp-pace')!;
    this.logEl = this.root.querySelector<HTMLElement>('.dp-log')!;
    this.root.querySelector('.dp-toggle')!.addEventListener('click', () => {
      this.root.classList.toggle('collapsed');
    });
    this.root.querySelector('.dp-replay')!.addEventListener('click', () => this.onReplay?.());

    const sliders = this.root.querySelector<HTMLElement>('.dp-sliders')!;
    for (const def of SLIDERS) {
      const row = document.createElement('label');
      row.className = 'dp-row';
      const val = getPath(tuning, def.path);
      row.innerHTML = `
        <span class="dp-label">${def.label}</span>
        <input type="range" min="${def.min}" max="${def.max}" step="${def.step}" value="${val}" />
        <span class="dp-value">${val}</span>
      `;
      const input = row.querySelector('input')!;
      const valueEl = row.querySelector<HTMLElement>('.dp-value')!;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        setPath(tuning, def.path, v);
        valueEl.textContent = String(v);
      });
      sliders.appendChild(row);
    }

    // 打擊感滑桿（綁 arTuning.punch，render 層）
    const arSliders = this.root.querySelector<HTMLElement>('.dp-sliders-ar')!;
    const AR: SliderDef[] = [
      { path: 'hitstopMaxFrames', label: '頓幀上限', min: 0, max: 10, step: 1 },
      { path: 'shakePxPerImpact', label: '震屏強度', min: 0, max: 16, step: 0.5 },
      { path: 'shakeMaxPx', label: '震屏上限', min: 0, max: 50, step: 1 },
    ];
    for (const def of AR) {
      const row = document.createElement('label');
      row.className = 'dp-row';
      const val = getPath(arTuning.punch, def.path);
      row.innerHTML = `
        <span class="dp-label">${def.label}</span>
        <input type="range" min="${def.min}" max="${def.max}" step="${def.step}" value="${val}" />
        <span class="dp-value">${val}</span>
      `;
      const input = row.querySelector('input')!;
      const valueEl = row.querySelector<HTMLElement>('.dp-value')!;
      input.addEventListener('input', () => {
        const v = Number(input.value);
        setPath(arTuning.punch, def.path, v);
        valueEl.textContent = String(v);
      });
      arSliders.appendChild(row);
    }
  }

  private paceEl!: HTMLElement;
  private logEl!: HTMLElement;
  private collisionTicks: number[] = [];
  private logLines: string[] = [];

  /** 碰撞事件 log（時刻/強度/扣血），即時節奏統計 */
  logCollision(tick: number, impact: number, dmgA: number, dmgB: number): void {
    this.collisionTicks.push(tick);
    const line = `${(tick / TICK_HZ).toFixed(1)}s  i=${impact.toFixed(1)}  -${Math.round(dmgA)}/${Math.round(dmgB)}`;
    this.logLines.unshift(line);
    if (this.logLines.length > 6) this.logLines.pop();
    if (!this.root.classList.contains('collapsed')) {
      this.logEl.textContent = this.logLines.join('\n');
      const n = this.collisionTicks.length;
      const last = n >= 2 ? (this.collisionTicks[n - 1] - this.collisionTicks[n - 2]) / TICK_HZ : 0;
      const elapsed = (this.collisionTicks[n - 1] ?? 0) / TICK_HZ;
      this.paceEl.textContent = `節奏：${elapsed.toFixed(1)}s · 碰撞 ${n} · 上次間隔 ${last.toFixed(2)}s`;
    }
  }

  /** 戰鬥開始時呼叫，清空曲線與 log */
  startBattle(): void {
    this.spinLog = [[], []];
    this.spinMaxSeen = 1;
    this.collisionTicks = [];
    this.logLines = [];
    if (this.logEl) this.logEl.textContent = '';
    if (this.paceEl) this.paceEl.textContent = '節奏：—';
  }

  /** 每 tick 記錄雙方 spin */
  record(state: BattleState): void {
    for (let i = 0; i < 2; i++) {
      const s = state.tops[i].spin;
      this.spinLog[i].push(s);
      if (s > this.spinMaxSeen) this.spinMaxSeen = s;
    }
  }

  /** 每 frame 重畫曲線 */
  drawChart(): void {
    if (this.root.classList.contains('collapsed')) return;
    const ctx = this.chart.getContext('2d')!;
    const rect = this.chart.getBoundingClientRect();
    if (this.chart.width !== rect.width) {
      this.chart.width = rect.width;
      this.chart.height = rect.height;
    }
    const w = this.chart.width;
    const h = this.chart.height;
    ctx.fillStyle = '#0d0d10';
    ctx.fillRect(0, 0, w, h);
    const colors = ['#ff6b50', '#5b8fe8'];
    for (let i = 0; i < 2; i++) {
      const log = this.spinLog[i];
      if (log.length < 2) continue;
      ctx.strokeStyle = colors[i];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let j = 0; j < log.length; j++) {
        const x = (j / (log.length - 1)) * w;
        const y = h - (log[j] / this.spinMaxSeen) * (h - 4) - 2;
        if (j === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
  }

  destroy(): void {
    this.root.remove();
  }
}
