/**
 * 戰鬥 HUD（DOM overlay）：上欄雙方轉速條 + VS、底部充能按鈕三態。
 * 結構對齊 Figma S6（top-hud-bar / bottom-action-zone）。
 */

import type { BattleState } from '../engine/state';

export type BoostButtonState = 'ready' | 'detecting' | 'used' | 'invalid';

export class BattleHud {
  private root: HTMLElement;
  private fills: [HTMLElement, HTMLElement];
  private rpms: [HTMLElement, HTMLElement];
  private boostBtn: HTMLButtonElement;
  private boostLabel: HTMLElement;
  private boostCb: (() => void) | null = null;

  constructor(container: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'battle-hud';
    this.root.innerHTML = `
      <div class="hud-top">
        <div class="hud-side p1">
          <div class="crest p1"></div>
          <div class="meter-block">
            <span class="meter-label">RPM</span>
            <div class="meter-track"><div class="meter-fill p1"></div></div>
          </div>
          <span class="rpm" data-rpm="0">0</span>
        </div>
        <div class="vs-badge">VS</div>
        <div class="hud-side p2">
          <span class="rpm" data-rpm="1">0</span>
          <div class="meter-block">
            <span class="meter-label">RPM</span>
            <div class="meter-track"><div class="meter-fill p2"></div></div>
          </div>
          <div class="crest p2"></div>
        </div>
      </div>
      <div class="hud-bottom">
        <button class="boost-btn">
          <span class="boost-label">充能！</span>
        </button>
        <span class="boost-caption">CHARGED</span>
      </div>
    `;
    container.appendChild(this.root);
    const fills = this.root.querySelectorAll<HTMLElement>('.meter-fill');
    this.fills = [fills[0], fills[1]];
    const rpms = this.root.querySelectorAll<HTMLElement>('.rpm');
    this.rpms = [rpms[0], rpms[1]];
    this.boostBtn = this.root.querySelector<HTMLButtonElement>('.boost-btn')!;
    this.boostLabel = this.root.querySelector<HTMLElement>('.boost-label')!;
    this.boostBtn.addEventListener('click', () => this.boostCb?.());
    this.setBoost('ready');
  }

  onBoost(cb: () => void): void {
    this.boostCb = cb;
  }

  /** 扣血回饋：條體閃白 + 抖動；大量扣血加陣營色餘暉（格鬥血條式） */
  flashDamage(player: 0 | 1, amount: number): void {
    if (amount < 1) return;
    const el = this.fills[player];
    el.classList.remove('hit', 'hit-big');
    void el.offsetWidth; // 強制 reflow 以重啟動畫
    el.classList.add(amount >= 60 ? 'hit-big' : 'hit');
  }

  update(state: BattleState): void {
    for (let i = 0; i < 2; i++) {
      const t = state.tops[i];
      this.fills[i].style.width = `${Math.max(0, (t.spin / t.spinMax) * 100).toFixed(1)}%`;
      this.rpms[i].textContent = String(Math.round(t.spin * 3)); // 顯示用 RPM 尺度
    }
  }

  setBoost(s: BoostButtonState): void {
    this.boostBtn.classList.remove('ready', 'detecting', 'used', 'invalid');
    this.boostBtn.classList.add(s);
    this.boostBtn.disabled = s === 'detecting' || s === 'used';
    const caption = this.root.querySelector<HTMLElement>('.boost-caption')!;
    if (s === 'ready') {
      this.boostLabel.textContent = '充能！';
      caption.textContent = 'CHARGED';
    } else if (s === 'detecting') {
      this.boostLabel.textContent = '甩！';
      caption.textContent = 'SWING NOW';
    } else if (s === 'invalid') {
      this.boostLabel.textContent = '再試一次';
      caption.textContent = 'INVALID SWING';
    } else {
      this.boostLabel.textContent = '已充能';
      caption.textContent = 'USED';
    }
  }

  destroy(): void {
    this.root.remove();
  }
}
