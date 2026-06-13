/**
 * 遊戲流程。
 * 單機：S1 → S2 → S3 → S5 → S6 → S7（與 M2 相同）。
 * 雙人：S1（建房/加入）→ S2 → S3 → S4 房間等待 → 同步倒數 S5 →
 * lockstep S6 → 雙方 result 比對 → S7（再來一場 = 房內重賽）。
 */

import { mulberry32 } from '../engine/rng';
import { tuning, type TopTypeKey } from '../engine/tuning';
import { aiPickType, aiLaunchParams } from '../engine/ai';
import type { LaunchParams } from '../engine/state';
import { showHome, type HomeChoice } from './screens/home';
import { showSelect } from './screens/select';
import { showCalibrate } from './screens/calibrate';
import { showSettings } from './screens/settings';
import { showLaunch, showLaunchMp, setLaunchStatus } from './screens/launch';
import { showResult, type ResultChoice } from './screens/result';
import { showRoom } from './screens/room';
import { runBattle, type BattleConfig, type BattleOutcome } from './battle';
import { DebugPanel } from './debug-panel';
import { isDebug } from './shared';
import { isDesktop, showDesktopQR } from './screens/desktop';
import { RoomClient } from '../net/room';
import { reportDesync } from '../monitor';

const AI_LEVEL = 'normal';

function makeBattleConfig(playerLaunch: LaunchParams): BattleConfig {
  // 單機模式 seed 取牆鐘；雙人由 DO 發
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
  // 桌機（無觸控）顯示 QR 引導用手機開；?debug=1 例外，給調校用
  if (isDesktop() && !isDebug) {
    showDesktopQR(root);
    return;
  }

  const debugPanel = isDebug ? new DebugPanel() : null;

  for (;;) {
    const choice = await showHome(root);
    if (choice.mode === 'settings') {
      const action = await showSettings(root);
      if (action === 'recalibrate') await showCalibrate(root);
      continue;
    }
    const type = await showSelect(root);
    await showCalibrate(root);
    if (choice.mode === 'single') {
      await runSinglePlayer(root, type, debugPanel);
    } else {
      await runMultiplayer(root, type, choice, debugPanel);
    }
    // multiplayer 結束（離房）→ 回首頁
  }
}

async function runSinglePlayer(
  root: HTMLElement,
  initialType: TopTypeKey,
  debugPanel: DebugPanel | null,
): Promise<void> {
  let type = initialType;
  for (;;) {
    const playerLaunch = await showLaunch(root, type);
    const cfg = makeBattleConfig(playerLaunch);

    let choice: ResultChoice | 'replay';
    do {
      const outcome = await runBattle(root, cfg, debugPanel);
      // 結算畫面與「重播」並存：重播 = 同 config（含 seed）重打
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

const FINAL_WAIT_MS = 4000;

async function runMultiplayer(
  root: HTMLElement,
  type: TopTypeKey,
  choice: Extract<HomeChoice, { mode: 'create' | 'join' }>,
  debugPanel: DebugPanel | null,
): Promise<void> {
  const room = new RoomClient();
  try {
    const code = choice.mode === 'create' ? await RoomClient.createRoom() : choice.code;
    await room.connect(code);
  } catch {
    root.innerHTML = `<div class="screen"><p class="perm-hint">連不上對戰伺服器，請稍後再試。</p>
      <div class="screen-footer"><button class="btn-primary" data-action="back">回首頁</button></div></div>`;
    await new Promise<void>((r) =>
      root.querySelector('[data-action="back"]')!.addEventListener('click', () => r()),
    );
    return;
  }

  room.send({ t: 'join', top: type });

  try {
    for (;;) {
      // S4：等配對（首輪與重賽都會收到新的 matched）
      const matched = await showRoom(root, room);
      room.send({ t: 'ready' });
      const cd = await room.waitFor('countdown');
      if (!cd || room.closed) throw new Error('lost before countdown');

      // S5：同步倒數 + 甩出
      const windowOpensAt = room.localTimeFor(cd.startAt);
      const myLaunch = await showLaunchMp(root, type, windowOpensAt);
      room.send({ t: 'launch', power: myLaunch.power, angle: myLaunch.angleOffset, twist: myLaunch.twist });
      setLaunchStatus(root, '等待對手甩出...');

      const oppMsg = await Promise.race([
        room.waitFor('opponentLaunch'),
        room.waitFor('launchTimeout'),
      ]);
      if (!oppMsg || room.closed) throw new Error('lost during launch');

      if (oppMsg.t === 'launchTimeout') {
        const myWin = oppMsg.winner === room.youAre;
        root.innerHTML = `<div class="screen result-screen">
          <div class="result-title ${myWin ? 'win' : 'lose'}">${myWin ? '勝利' : '落敗'}</div>
          <p class="result-how">${myWin ? '對手未在時限內甩出' : '你未在時限內甩出'}</p>
          <div class="screen-footer"><button class="btn-primary" data-action="back">回首頁</button></div>
        </div>`;
        await new Promise<void>((r) =>
          root.querySelector('[data-action="back"]')!.addEventListener('click', () => r()),
        );
        return;
      }

      // 組裝戰鬥：模擬座標系固定 P0 在下，自己的 slot 由 youAre 決定
      const myParams: LaunchParams = myLaunch;
      const oppParams: LaunchParams = {
        type: matched.opponentTop,
        power: oppMsg.power,
        angleOffset: oppMsg.angle,
        twist: oppMsg.twist,
      };
      const cfg: BattleConfig = {
        seed: matched.seed,
        p0: room.youAre === 0 ? myParams : oppParams,
        p1: room.youAre === 0 ? oppParams : myParams,
        aiLevel: AI_LEVEL, // remote 模式不會用到
      };

      const outcome = await runBattle(root, cfg, debugPanel, {
        room,
        myIndex: room.youAre,
      });

      // 上報結果，等 DO 比對（對手斷線 / 逾時則以本地為準）
      room.send({ t: 'result', winner: outcome.winner, checksum: outcome.checksum });
      const fin = room.closed ? null : await room.waitFor('final', FINAL_WAIT_MS);
      const desync = fin?.desync ?? false;
      if (desync) {
        reportDesync({ seed: cfg.seed, myChecksum: outcome.checksum, myWinner: outcome.winner });
      }

      const next = await showMpResult(root, outcome, cfg, room.youAre, desync);
      if (next === 'leave') return;
      room.send({ t: 'again' });
      // 回到迴圈頂端等新的 matched（對手也按了再來一場才會配對）
    }
  } catch {
    if (room.closed) {
      root.innerHTML = `<div class="screen"><p class="perm-hint">連線已中斷。</p>
        <div class="screen-footer"><button class="btn-primary" data-action="back">回首頁</button></div></div>`;
      await new Promise<void>((r) =>
        root.querySelector('[data-action="back"]')!.addEventListener('click', () => r()),
      );
    }
  } finally {
    room.close();
  }
}

async function showMpResult(
  root: HTMLElement,
  outcome: BattleOutcome,
  cfg: BattleConfig,
  myIndex: 0 | 1,
  desync: boolean,
): Promise<'again' | 'leave'> {
  if (desync) {
    // checksum 不一致：顯示同步異常 + 重賽（spec §9：checksum 兜底，重賽即可）
    return new Promise((resolve) => {
      root.innerHTML = `<div class="screen result-screen">
        <div class="result-title draw">同步異常</div>
        <p class="result-how">雙方模擬結果不一致，本場不計</p>
        <div class="screen-footer">
          <button class="btn-primary" data-action="again">重賽</button>
          <button class="btn-secondary" data-action="leave">回首頁</button>
        </div>
      </div>`;
      root.querySelector('[data-action="again"]')!.addEventListener('click', () =>
        resolve('again'),
      );
      root.querySelector('[data-action="leave"]')!.addEventListener('click', () =>
        resolve('leave'),
      );
    });
  }
  const myPower = myIndex === 0 ? cfg.p0.power : cfg.p1.power;
  const choice = await showResult(root, outcome, myPower, myIndex, '回首頁');
  return choice === 'again' ? 'again' : 'leave';
}
