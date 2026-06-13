/**
 * S2 陀螺選擇：3 型卡片（攻/防/耐）+ 屬性條 + 確認。
 * Figma 是輪播 + 雷達圖；M2 用直向卡片 + 三屬性條，結構對、token 對即可。
 */

import { tuning, type TopTypeKey } from '../../engine/tuning';

interface CardSpec {
  key: TopTypeKey;
  desc: string;
  /** 三屬性 0–1：攻擊 / 防禦 / 持久（顯示用，實際數值在 tuning） */
  stats: [number, number, number];
}

const CARDS: CardSpec[] = [
  { key: 'attack', desc: '碰撞扣對方多，自身衰減快', stats: [0.95, 0.4, 0.35] },
  { key: 'defense', desc: '質量大、難被撞飛', stats: [0.5, 0.95, 0.55] },
  { key: 'stamina', desc: '衰減慢，靠拖時間贏', stats: [0.45, 0.55, 0.95] },
];

const STAT_LABELS = ['攻擊力', '防禦力', '持久力'];

export function showSelect(root: HTMLElement): Promise<TopTypeKey> {
  return new Promise((resolve) => {
    root.innerHTML = `
      <div class="screen select-screen">
        <header class="screen-header"><h2>選擇你的陀螺</h2></header>
        <div class="card-list">
          ${CARDS.map(
            (c) => `
            <button class="top-card" data-type="${c.key}">
              <span class="card-title">${tuning.types[c.key].label}</span>
              <span class="card-disc ${c.key}"></span>
              <span class="card-desc">${c.desc}</span>
              <span class="card-stats">
                ${c.stats
                  .map(
                    (v, i) => `
                  <span class="stat-row">
                    <span class="stat-label">${STAT_LABELS[i]}</span>
                    <span class="stat-track"><span class="stat-fill" style="width:${v * 100}%"></span></span>
                  </span>`,
                  )
                  .join('')}
              </span>
            </button>`,
          ).join('')}
        </div>
        <div class="screen-footer">
          <button class="btn-primary" data-action="confirm" disabled>確認選擇</button>
        </div>
      </div>
    `;
    let selected: TopTypeKey | null = null;
    const confirm = root.querySelector<HTMLButtonElement>('[data-action="confirm"]')!;
    root.querySelectorAll<HTMLElement>('.top-card').forEach((card) => {
      card.addEventListener('click', () => {
        root.querySelectorAll('.top-card').forEach((c) => c.classList.remove('selected'));
        card.classList.add('selected');
        selected = card.dataset.type as TopTypeKey;
        confirm.disabled = false;
      });
    });
    confirm.addEventListener('click', () => {
      if (selected) resolve(selected);
    });
  });
}
