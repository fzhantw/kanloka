/**
 * Canvas 渲染：與 logic tick 解耦（rAF + 上一/當前 tick 位置插值）。
 * 陀螺程式繪製（金屬漸層 + 旋轉紋理線），不用美術素材。
 * viewport 固定置中；出 viewport 的陀螺以邊緣 chevron + 距離標籤指示。
 */

import type { BattleState } from '../engine/state';
import type { HitEvent } from '../engine/physics';
import { tuning } from '../engine/tuning';
import { arTuning } from './ar-tuning';

const COLOR = {
  bgDeep: '#0d0d10',
  grid: 'rgba(255,255,255,0.04)',
  arenaRim: 'rgba(255,255,255,0.10)',
  arenaFill1: '#1a1a1e',
  arenaFill2: '#101013',
  p1: '#d7402b',
  p1Bright: '#ff6b50',
  p2: '#2b4b8c',
  p2Bright: '#5b8fe8',
  iron: '#44444f',
  gold: '#c9a227',
  flame: '#f5a623',
  flame4: '#fff0a0',
  danger: '#ff5240',
};

interface Spark {
  x: number;
  y: number;
  vx: number; // 方向性噴射速度（世界單位/frame）
  vy: number;
  ttl: number;
  life: number;
}

interface Shockwave {
  x: number;
  y: number;
  ttl: number;
  max: number;
}

export class BattleRenderer {
  private ctx: CanvasRenderingContext2D;
  private w = 0;
  private h = 0;
  /** 世界 1 單位（viewport 半寬）對應的像素 */
  private scale = 1;
  private sparks: Spark[] = [];
  private shockwaves: Shockwave[] = [];
  /** 渲染側自轉角（非模擬狀態） */
  private visualAngle: [number, number] = [0, 0];
  /** 速度感拖尾：每顆陀螺最近數幀的螢幕座標 */
  private trails: [Array<[number, number]>, Array<[number, number]>] = [[], []];
  /** 震屏位移（px）與彈簧速度 */
  private shakeX = 0;
  private shakeY = 0;
  private shakeVX = 0;
  private shakeVY = 0;
  private lastFrame = 0;
  /** 雙方陀螺類型（半徑查表用），battle 開始時設定 */
  topTypes: ['attack' | 'defense' | 'stamina', 'attack' | 'defense' | 'stamina'] = [
    'attack',
    'attack',
  ];
  /** 雙人模式 youAre=1 時翻轉視角：模擬座標不變，僅渲染旋轉 180°，自己永遠從下方入場 */
  flipped = false;
  /** 轉頭找陀螺的 viewport 平移（世界單位）；battle 每 frame 由 HeadViewport 更新 */
  panX = 0;
  panY = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.resize();
    new ResizeObserver(() => this.resize()).observe(canvas);
  }

  private resize(): void {
    const dpr = window.devicePixelRatio || 1;
    const rect = this.canvas.getBoundingClientRect();
    this.canvas.width = Math.round(rect.width * dpr);
    this.canvas.height = Math.round(rect.height * dpr);
    this.ctx = this.canvas.getContext('2d')!;
    this.ctx.scale(dpr, dpr);
    this.w = rect.width;
    this.h = rect.height;
    this.scale = (Math.min(this.w, this.h) / 2) * 0.92;
  }

  /** 世界 1 單位對應的像素（拖曳平移換算用） */
  get pxPerUnit(): number {
    return this.scale;
  }

  /**
   * 收集本 tick 的碰撞事件並生成打擊感（火花 / 衝擊波 / 震屏）。
   * 碰撞法線由雙方當前位置推算（render 層，不動 engine）。
   */
  addHits(events: HitEvent[], state: BattleState): void {
    const p = arTuning.punch;
    for (const e of events) {
      const a = state.tops[0];
      const b = state.tops[1];
      let nx = b.x - a.x;
      let ny = b.y - a.y;
      const len = Math.hypot(nx, ny) || 1;
      nx /= len;
      ny /= len;
      // 切線方向（沿碰撞切線噴火花）
      const tx = -ny;
      const ty = nx;
      const norm = Math.min(1, e.impact / 5);
      const count = Math.round(4 + norm * 14);
      for (let i = 0; i < count; i++) {
        if (this.sparks.length >= p.maxSparks) break;
        // 在切線兩側散開 + 一點法線分量
        const side = i % 2 === 0 ? 1 : -1;
        const spread = (i / count) * 0.9;
        const speed = (0.04 + norm * 0.12) * (0.5 + spread);
        this.sparks.push({
          x: e.x,
          y: e.y,
          vx: (tx * side * (0.6 + spread) + nx * (0.3 + spread * 0.5)) * speed,
          vy: (ty * side * (0.6 + spread) + ny * (0.3 + spread * 0.5)) * speed,
          ttl: p.sparkLifeFrames,
          life: p.sparkLifeFrames,
        });
      }
      // 重擊：衝擊波環 + 震屏
      if (e.impact >= arTuning.heavyHitImpact) {
        this.shockwaves.push({ x: e.x, y: e.y, ttl: 22, max: 0.4 + norm * 0.5 });
      }
      this.triggerShake(e.impact, nx, ny);
    }
  }

  private triggerShake(impact: number, nx: number, ny: number): void {
    const p = arTuning.punch;
    const mag = Math.min(p.shakeMaxPx, impact * p.shakePxPerImpact);
    this.shakeVX += nx * mag;
    this.shakeVY += ny * mag;
  }

  private sx(x: number): number {
    const wx = x - this.panX;
    return this.w / 2 + (this.flipped ? -wx : wx) * this.scale;
  }

  private sy(y: number): number {
    const wy = y - this.panY;
    return this.h / 2 + (this.flipped ? -wy : wy) * this.scale;
  }

  draw(state: BattleState, alpha: number, now: number): void {
    const { ctx, w, h } = this;
    const dt = this.lastFrame ? Math.min(now - this.lastFrame, 100) / 1000 : 0;
    this.lastFrame = now;

    // 震屏彈簧回正（位移朝 0 收斂）
    const p = arTuning.punch;
    this.shakeVX += -this.shakeX * p.shakeStiffness;
    this.shakeVY += -this.shakeY * p.shakeStiffness;
    this.shakeVX *= p.shakeDamping;
    this.shakeVY *= p.shakeDamping;
    this.shakeX += this.shakeVX;
    this.shakeY += this.shakeVY;

    // 背景填滿（不受震屏影響，避免露出邊）
    ctx.fillStyle = COLOR.bgDeep;
    ctx.fillRect(0, 0, w, h);

    ctx.save();
    ctx.translate(this.shakeX, this.shakeY);

    // 背景格線（40px 機甲藍圖感）
    ctx.strokeStyle = COLOR.grid;
    ctx.lineWidth = 1;
    for (let gx = -40; gx <= w + 40; gx += 40) {
      ctx.beginPath();
      ctx.moveTo(gx, -40);
      ctx.lineTo(gx, h + 40);
      ctx.stroke();
    }
    for (let gy = -40; gy <= h + 40; gy += 40) {
      ctx.beginPath();
      ctx.moveTo(-40, gy);
      ctx.lineTo(w + 40, gy);
      ctx.stroke();
    }

    this.drawArena();
    this.drawShockwaves();

    for (let i = 0 as 0 | 1; i <= 1; i = (i + 1) as 0 | 1) {
      const t = state.tops[i];
      this.visualAngle[i] += dt * 14 * (t.alive ? Math.max(0.15, t.spin / t.spinMax) : 0);
      const ix = t.px + (t.x - t.px) * alpha;
      const iy = t.py + (t.y - t.py) * alpha;
      if (t.alive) {
        // 速度感拖尾：高速時留殘影
        const speed = Math.hypot(t.vx, t.vy);
        const segs = Math.min(
          p.trailMaxSegments,
          Math.round((speed / p.trailSpeedRef) * p.trailMaxSegments),
        );
        const trail = this.trails[i];
        trail.unshift([this.sx(ix), this.sy(iy)]);
        if (trail.length > p.trailMaxSegments) trail.pop();
        this.drawTrail(i, segs);
      } else {
        this.trails[i].length = 0;
      }
      if (t.alive || t.deadBy === 'spin') this.drawTop(ix, iy, i, t.alive, t.boostTicksLeft > 0);
      if (t.alive) this.drawEdgeIndicator(ix, iy, i);
    }

    this.drawSparks();
    ctx.restore();
  }

  private drawTrail(player: 0 | 1, segs: number): void {
    if (segs < 1) return;
    const { ctx } = this;
    const trail = this.trails[player];
    const bright = player === 0 ? COLOR.p1Bright : COLOR.p2Bright;
    const typeKey = this.topTypes[player];
    const radiusPx = tuning.types[typeKey].radius * this.scale;
    for (let i = 1; i <= segs && i < trail.length; i++) {
      const [tx, ty] = trail[i];
      ctx.save();
      ctx.globalAlpha = 0.18 * (1 - i / (segs + 1));
      ctx.fillStyle = bright;
      ctx.beginPath();
      ctx.arc(tx, ty, radiusPx * (1 - i * 0.12), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawShockwaves(): void {
    const { ctx } = this;
    this.shockwaves = this.shockwaves.filter((s) => s.ttl-- > 0);
    for (const s of this.shockwaves) {
      const life = s.ttl / 22;
      const r = (1 - life) * s.max * this.scale;
      ctx.save();
      ctx.globalAlpha = life * 0.6;
      ctx.strokeStyle = COLOR.gold;
      ctx.lineWidth = 2 + life * 2;
      ctx.beginPath();
      ctx.arc(this.sx(s.x), this.sy(s.y), r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
  }

  private drawArena(): void {
    const { ctx } = this;
    const cx = this.sx(0);
    const cy = this.sy(0);
    const r = this.scale * 0.98;
    const grad = ctx.createRadialGradient(cx, cy, r * 0.1, cx, cy, r);
    grad.addColorStop(0, COLOR.arenaFill1);
    grad.addColorStop(1, COLOR.arenaFill2);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
    // 碗型等高線
    for (const f of [0.33, 0.66, 1]) {
      ctx.strokeStyle = COLOR.arenaRim;
      ctx.lineWidth = f === 1 ? 2 : 1;
      ctx.beginPath();
      ctx.arc(cx, cy, r * f, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  private drawTop(x: number, y: number, player: 0 | 1, alive: boolean, boosted: boolean): void {
    const { ctx } = this;
    const cx = this.sx(x);
    const cy = this.sy(y);
    const main = player === 0 ? COLOR.p1 : COLOR.p2;
    const bright = player === 0 ? COLOR.p1Bright : COLOR.p2Bright;
    const typeKey = this.topTypes[player];
    const radiusPx = tuning.types[typeKey].radius * this.scale;
    const angle = this.visualAngle[player];

    ctx.save();
    ctx.translate(cx, cy);
    ctx.globalAlpha = alive ? 1 : 0.35;

    if (boosted) {
      ctx.shadowColor = COLOR.gold;
      ctx.shadowBlur = 18;
    }

    // 金屬碟面：徑向漸層
    const grad = ctx.createRadialGradient(-radiusPx * 0.3, -radiusPx * 0.3, radiusPx * 0.1, 0, 0, radiusPx);
    grad.addColorStop(0, '#9999a1');
    grad.addColorStop(0.5, '#44444f');
    grad.addColorStop(0.85, main);
    grad.addColorStop(1, '#1a1a1e');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx, 0, Math.PI * 2);
    ctx.fill();

    // 旋轉紋理線（轉速感）
    ctx.rotate(angle);
    ctx.strokeStyle = bright;
    ctx.lineWidth = 2;
    for (let i = 0; i < 3; i++) {
      ctx.rotate((Math.PI * 2) / 3);
      ctx.beginPath();
      ctx.moveTo(radiusPx * 0.25, 0);
      ctx.lineTo(radiusPx * 0.8, 0);
      ctx.stroke();
    }
    // 軸心
    ctx.fillStyle = bright;
    ctx.beginPath();
    ctx.arc(0, 0, radiusPx * 0.16, 0, Math.PI * 2);
    ctx.fill();

    ctx.restore();
  }

  /** 陀螺出 viewport 時的邊緣方向指示器：chevron + 距離標籤 */
  private drawEdgeIndicator(x: number, y: number, player: 0 | 1): void {
    const { ctx, w, h } = this;
    const px = this.sx(x);
    const py = this.sy(y);
    if (px >= 0 && px <= w && py >= 0 && py <= h) return;

    const cx = w / 2;
    const cy = h / 2;
    const dx = px - cx;
    const dy = py - cy;
    // 與螢幕邊界的交點（留 26px 邊距）
    const margin = 26;
    const tx = dx !== 0 ? (dx > 0 ? (w - margin - cx) / dx : (margin - cx) / dx) : Infinity;
    const ty = dy !== 0 ? (dy > 0 ? (h - margin - cy) / dy : (margin - cy) / dy) : Infinity;
    const t = Math.min(tx, ty);
    const ex = cx + dx * t;
    const ey = cy + dy * t;
    const ang = Math.atan2(dy, dx);
    const color = player === 0 ? COLOR.p1Bright : COLOR.p2Bright;

    ctx.save();
    ctx.translate(ex, ey);
    ctx.rotate(ang);
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.moveTo(12, 0);
    ctx.lineTo(-6, -9);
    ctx.lineTo(-6, 9);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    // 距離標籤（世界單位當公尺）
    const distUnits = Math.hypot(x, y);
    ctx.save();
    ctx.font = '700 13px Outfit, Inter, sans-serif';
    ctx.fillStyle = COLOR.danger;
    ctx.textAlign = 'center';
    const lx = Math.min(Math.max(ex - Math.cos(ang) * 34, 30), w - 30);
    const ly = Math.min(Math.max(ey - Math.sin(ang) * 34, 20), h - 12);
    ctx.fillText(`${distUnits.toFixed(1)}m`, lx, ly);
    ctx.restore();
  }

  private drawSparks(): void {
    const { ctx } = this;
    const next: Spark[] = [];
    for (const s of this.sparks) {
      s.ttl--;
      if (s.ttl <= 0) continue;
      // 方向性噴射 + 漸減速
      s.x += s.vx;
      s.y += s.vy;
      s.vx *= 0.9;
      s.vy *= 0.9;
      next.push(s);
      const t = s.ttl / s.life;
      const px = this.sx(s.x);
      const py = this.sy(s.y);
      ctx.save();
      ctx.globalAlpha = t;
      ctx.strokeStyle = t > 0.5 ? COLOR.flame4 : COLOR.flame;
      ctx.lineWidth = 2;
      // 拉成短線段（沿運動方向），更有噴射感
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px - s.vx * this.scale * 1.5, py - s.vy * this.scale * 1.5);
      ctx.stroke();
      ctx.restore();
    }
    this.sparks = next;
  }

  /** 致勝慢動作收尾結束、或重開時清空特效 */
  clearEffects(): void {
    this.sparks.length = 0;
    this.shockwaves.length = 0;
    this.trails[0].length = 0;
    this.trails[1].length = 0;
    this.shakeX = this.shakeY = this.shakeVX = this.shakeVY = 0;
  }
}
