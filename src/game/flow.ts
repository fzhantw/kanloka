/**
 * 遊戲流程：S1 → S2 → S3(可跳過) → S5 → S6 → S7 →（再來一場 → S5 /
 * 更換陀螺 → S2）。M3 時 S4 房間插在 S2/S3 之後。
 */

import { mulberry32 } from '../engine/rng';
import { tuning, type TopTypeKey } from '../engine/tuning';
import { aiPickType, aiLaunchParams } from '../engine/ai';
import type { LaunchParams } from '../engine/state';
import { showHome } from './screens/home';
import { showSelect } from './screens/select';
import { showCalibrate } from './screens/calibrate';
import { showLaunch } from './screens/launch';
import { showResult, type ResultChoice } from './screens/result';
import { runBattle, type BattleConfig } from './battle';
import { DebugPanel } from './debug-panel';
import { isDebug } from './shared';

const AI_LEVEL = 'normal';

function makeBattleConfig(playerLaunch: LaunchParams): BattleConfig {
  // 單機模式 seed 取牆鐘；M3 改由 server 發
  const seed = Date.now() >>> 0;
  const rng = mulberry32(seed);
  const aiType = aiPickType(rng);
  return {
    seed,
    p0: playerLaunch,
    p1: aiLaunchParams(aiType, tuning.ai[AI_LEVEL], rng),
    aiLevel: AI_LEVEL,
  };
}

/** 結算畫面停留期間，等待調校面板按下「重播」（無面板 = 永不觸發） */
function replayRequested(panel: DebugPanel | null): Promise<'replay'> {
  if (!panel) return new Promise<'replay'>(() => {});
  return new Promise((resolve) => {
    panel.onReplay = () => resolve('replay');
  });
}

export async function runGame(root: HTMLElement): Promise<void> {
  const debugPanel = isDebug ? new DebugPanel() : null;

  await showHome(root);
  let type: TopTypeKey = await showSelect(root);
  await showCalibrate(root);

  for (;;) {
    const playerLaunch = await showLaunch(root, type);
    const cfg = makeBattleConfig(playerLaunch);

    let choice: ResultChoice | 'replay';
    do {
      const outcome = await runBattle(root, cfg, debugPanel);
      // 結算畫面與「重播」並存：重播 = 同 config（含 seed）重打，調手感不用重甩
      choice = await Promise.race([
        showResult(root, outcome, cfg.p0.power),
        replayRequested(debugPanel),
      ]);
    } while (choice === 'replay');

    if (choice === 'change') {
      type = await showSelect(root);
    }
  }
}
