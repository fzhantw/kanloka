/**
 * 空間音效：全程式合成（無音檔資產）。
 * - 每顆陀螺一條低頻 hum（pitch/gain ∝ spin）掛在自己的 PannerNode
 * - 碰撞 = noise burst + 金屬 ping（頻率隨強度），於碰撞世界座標發聲
 * - boost = 上升 sweep；勝利 = 短和弦
 * PannerNode 位置 = 世界座標相對 viewport 中心（含轉頭平移），
 * 出界陀螺的碰撞聲明顯偏向該側。
 *
 * iOS：AudioContext 必須在 user gesture 內 resume —— unlock() 掛在 S5
 * 倒數開始那次點擊；未解鎖前所有呼叫靜默 no-op，不報錯。
 */

import { getSettings } from './settings';
import { arTuning } from './ar-tuning';

type WindowWithWebkit = Window & { webkitAudioContext?: typeof AudioContext };

export class BattleAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private hums: Array<{ osc: OscillatorNode; gain: GainNode; panner: PannerNode }> = [];
  private enabled = false;

  /** 在 user gesture 內呼叫（S5 倒數點擊）：建立並 resume AudioContext */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ?? (window as WindowWithWebkit).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = arTuning.audio.masterGain;
      this.master.connect(this.ctx.destination);
      // 監聽者固定在 viewport 中心朝向螢幕外
      const lis = this.ctx.listener;
      if (lis.positionZ) lis.positionZ.value = 0;
      void this.ctx.resume();
    } catch {
      this.ctx = null;
    }
  }

  private get on(): boolean {
    return this.ctx != null && this.master != null && getSettings().sound;
  }

  /** 戰鬥開始：為兩顆陀螺各建一條 hum loop */
  startBattle(): void {
    if (!this.ctx || !this.master) return;
    this.stopHums();
    this.enabled = true;
    for (let i = 0; i < 2; i++) {
      const osc = this.ctx.createOscillator();
      osc.type = 'sawtooth';
      osc.frequency.value = arTuning.audio.humBaseFreq;
      const gain = this.ctx.createGain();
      gain.gain.value = 0;
      const panner = this.ctx.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'linear';
      panner.maxDistance = 6;
      osc.connect(gain).connect(panner).connect(this.master);
      osc.start();
      this.hums.push({ osc, gain, panner });
    }
  }

  /** 每 frame：更新兩顆陀螺的 hum 音高/音量與聲像位置 */
  update(
    tops: ReadonlyArray<{ x: number; y: number; spin: number; spinMax: number; alive: boolean }>,
    panX: number,
    panY: number,
  ): void {
    if (!this.on || !this.enabled) return;
    for (let i = 0; i < this.hums.length && i < tops.length; i++) {
      const t = tops[i];
      const h = this.hums[i];
      const ratio = t.alive ? Math.max(0, t.spin / t.spinMax) : 0;
      h.gain.gain.value = ratio * arTuning.audio.humMaxGain;
      h.osc.frequency.value = arTuning.audio.humBaseFreq * (0.7 + ratio * 0.8);
      h.panner.positionX.value = t.x - panX;
      h.panner.positionY.value = 0;
      h.panner.positionZ.value = t.y - panY;
    }
  }

  /** 碰撞：noise burst + 金屬 ping，於 (wx,wy) 世界座標（相對平移後 viewport）發聲 */
  collision(impact: number, wx: number, wy: number, panX: number, panY: number): void {
    if (!this.on) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const norm = Math.min(1, impact / 5);
    const panner = ctx.createPanner();
    panner.panningModel = 'equalpower';
    panner.positionX.value = wx - panX;
    panner.positionZ.value = wy - panY;
    panner.connect(this.master!);

    // noise burst
    const dur = 0.12;
    const buf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * dur), ctx.sampleRate);
    const data = buf.getChannelData(0);
    // 確定性無關，用 audio 專用偽隨機（不可用 Math.random？此處非模擬路徑，允許）
    let seed = (Math.floor(now * 1000) + Math.floor(impact * 97)) >>> 0;
    for (let i = 0; i < data.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = ((seed / 4294967296) * 2 - 1) * (1 - i / data.length);
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.25 * norm;
    noise.connect(noiseGain).connect(panner);
    noise.start(now);

    // 金屬 ping（頻率隨強度）
    const ping = ctx.createOscillator();
    ping.type = 'triangle';
    const f =
      arTuning.audio.collisionPingMinFreq +
      (arTuning.audio.collisionPingMaxFreq - arTuning.audio.collisionPingMinFreq) * norm;
    ping.frequency.value = f;
    const pingGain = ctx.createGain();
    pingGain.gain.setValueAtTime(0.3 * norm, now);
    pingGain.gain.exponentialRampToValueAtTime(0.001, now + 0.25);
    ping.connect(pingGain).connect(panner);
    ping.start(now);
    ping.stop(now + 0.3);
  }

  boost(): void {
    if (!this.on) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(arTuning.audio.boostSweepFrom, now);
    osc.frequency.exponentialRampToValueAtTime(arTuning.audio.boostSweepTo, now + 0.35);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(0.2, now + 0.05);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
    osc.connect(g).connect(this.master!);
    osc.start(now);
    osc.stop(now + 0.42);
  }

  /** 勝利短和弦（大三和弦）/ 落敗低音 */
  endChord(win: boolean): void {
    if (!this.on) return;
    const ctx = this.ctx!;
    const now = ctx.currentTime;
    const freqs = win ? [523.25, 659.25, 783.99] : [196, 155.56];
    freqs.forEach((f, i) => {
      const osc = ctx.createOscillator();
      osc.type = win ? 'triangle' : 'sawtooth';
      osc.frequency.value = f;
      const g = ctx.createGain();
      const t0 = now + i * 0.06;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.18, t0 + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.9);
      osc.connect(g).connect(this.master!);
      osc.start(t0);
      osc.stop(t0 + 1);
    });
  }

  private stopHums(): void {
    for (const h of this.hums) {
      try {
        h.osc.stop();
      } catch {
        /* 已停 */
      }
    }
    this.hums = [];
  }

  /** 戰鬥結束：停掉 hum loop（一次性音效讓它自然衰減即可） */
  stopBattle(): void {
    this.enabled = false;
    this.stopHums();
  }
}
