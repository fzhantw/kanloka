/**
 * 遊戲入口（index.html）。Swing Lab 在 /lab.html，互不相干。
 */

import '../../tokens.css';
import './style.css';
import { runGame } from './flow';

runGame(document.getElementById('app')!);
