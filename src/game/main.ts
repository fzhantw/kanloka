/**
 * 遊戲入口（index.html）。Swing Lab 在 /lab.html，互不相干。
 */

import '../../tokens.css';
import '../fonts.css';
import './style.css';
import { runGame } from './flow';
import { initMonitoring } from '../monitor';

initMonitoring();

// Service worker：單機離線可玩（僅正式環境，避免 dev 快取干擾）
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}

runGame(document.getElementById('app')!);
