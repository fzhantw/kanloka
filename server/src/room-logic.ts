/**
 * 房間狀態機（純函式，不碰 DO runtime —— vitest 直接測）。
 * DO 是薄殼：收 socket 事件 → 呼叫這裡 → 把 Effect 映射成
 * WebSocket send / alarm。所有時間與隨機都由呼叫端注入。
 *
 * phase 流轉：
 *   waiting →(雙方 join)→ matched →(雙方 ready)→ counting
 *   →(雙方 launch)→ battle →(雙方 result / timeout)→ done
 *   →(雙方 again)→ matched（新 seed，重賽）
 * 戰鬥前任何一方斷線 → 回 waiting；戰鬥中斷線 → 通知對方，本地跑完。
 */

import type { ClientMsg, ServerMsg, LaunchPayload, TopTypeKey } from '../../shared/protocol';

export const COUNTDOWN_LEAD_MS = 4000; // 雙方 ready 後到偵測窗開啟的提前量
export const LAUNCH_TIMEOUT_MS = 15000; // 窗開後單方未 launch 的判負時限

export type RoomPhase = 'waiting' | 'matched' | 'counting' | 'battle' | 'done';

export interface PlayerSlot {
  connected: boolean;
  top: TopTypeKey | null;
  ready: boolean;
  launch: LaunchPayload | null;
  result: { winner: number; checksum: number } | null;
  again: boolean;
}

export interface RoomState {
  phase: RoomPhase;
  seed: number;
  players: [PlayerSlot, PlayerSlot];
}

export type Effect =
  | { kind: 'send'; to: 0 | 1; msg: ServerMsg }
  | { kind: 'armLaunchTimeout'; at: number }
  | { kind: 'clearLaunchTimeout' };

export interface Ctx {
  now: number;
  /** 32-bit 隨機整數（DO 用 crypto.getRandomValues；測試用固定值） */
  rand32: () => number;
}

function emptySlot(): PlayerSlot {
  return { connected: false, top: null, ready: false, launch: null, result: null, again: false };
}

export function createRoomState(): RoomState {
  return { phase: 'waiting', seed: 0, players: [emptySlot(), emptySlot()] };
}

const other = (s: 0 | 1): 0 | 1 => (s === 0 ? 1 : 0);

function send(to: 0 | 1, msg: ServerMsg): Effect {
  return { kind: 'send', to, msg };
}

/** 新連線進房；回傳分配到的 slot，滿房回 null（DO 負責拒絕） */
export function assignSlot(state: RoomState): 0 | 1 | null {
  if (!state.players[0].connected) return 0;
  if (!state.players[1].connected) return 1;
  return null;
}

export function onConnect(state: RoomState, slot: 0 | 1): void {
  state.players[slot].connected = true;
}

function tryMatch(state: RoomState, ctx: Ctx): Effect[] {
  const [a, b] = state.players;
  if (!(a.connected && b.connected && a.top && b.top)) return [];
  state.phase = 'matched';
  state.seed = ctx.rand32() >>> 0;
  state.players.forEach((p) => {
    p.ready = false;
    p.launch = null;
    p.result = null;
    p.again = false;
  });
  return [
    send(0, { t: 'matched', seed: state.seed, opponentTop: b.top, youAre: 0 }),
    send(1, { t: 'matched', seed: state.seed, opponentTop: a.top, youAre: 1 }),
  ];
}

export function onMessage(state: RoomState, slot: 0 | 1, msg: ClientMsg, ctx: Ctx): Effect[] {
  const me = state.players[slot];
  const opp = state.players[other(slot)];

  switch (msg.t) {
    case 'join': {
      me.top = msg.top;
      return tryMatch(state, ctx);
    }

    case 'ready': {
      if (state.phase !== 'matched') return [];
      me.ready = true;
      if (!opp.ready) return [];
      state.phase = 'counting';
      const startAt = ctx.now + COUNTDOWN_LEAD_MS;
      const deadline = startAt + LAUNCH_TIMEOUT_MS;
      return [
        send(0, { t: 'countdown', startAt, serverNow: ctx.now }),
        send(1, { t: 'countdown', startAt, serverNow: ctx.now }),
        { kind: 'armLaunchTimeout', at: deadline },
      ];
    }

    case 'launch': {
      if (state.phase !== 'counting') return [];
      me.launch = { power: msg.power, angle: msg.angle, twist: msg.twist };
      if (!opp.launch) return [];
      state.phase = 'battle';
      return [
        send(0, { t: 'opponentLaunch', ...state.players[1].launch! }),
        send(1, { t: 'opponentLaunch', ...state.players[0].launch! }),
        { kind: 'clearLaunchTimeout' },
      ];
    }

    case 'boost': {
      if (state.phase !== 'battle') return [];
      return [send(other(slot), { t: 'opponentBoost', tick: msg.tick })];
    }

    case 'ack': {
      if (state.phase !== 'battle') return [];
      return [send(other(slot), { t: 'opponentAck', tick: msg.tick })];
    }

    case 'result': {
      if (state.phase !== 'battle') return [];
      me.result = { winner: msg.winner, checksum: msg.checksum };
      // 對手已斷線 → 不用等比對，直接以本地結果作結
      if (!opp.connected) {
        state.phase = 'done';
        return [send(slot, { t: 'final', winner: msg.winner, desync: false })];
      }
      if (!opp.result) return [];
      state.phase = 'done';
      const desync =
        me.result.checksum !== opp.result.checksum || me.result.winner !== opp.result.winner;
      const winner = desync ? -1 : me.result.winner;
      return [
        send(0, { t: 'final', winner, desync }),
        send(1, { t: 'final', winner, desync }),
      ];
    }

    case 'again': {
      if (state.phase !== 'done') return [];
      me.again = true;
      if (!opp.again) return [];
      return tryMatch(state, ctx); // 新 seed、清輸入，tops 沿用
    }
  }
}

/** launch 階段超時：已甩的一方判勝；雙方都沒甩 → 流局 */
export function onLaunchTimeout(state: RoomState): Effect[] {
  if (state.phase !== 'counting') return [];
  state.phase = 'done';
  const [a, b] = state.players;
  const winner: 0 | 1 | -1 = a.launch ? 0 : b.launch ? 1 : -1;
  const effects: Effect[] = [];
  for (const slot of [0, 1] as const) {
    if (state.players[slot].connected) {
      effects.push(send(slot, { t: 'launchTimeout', winner }));
    }
  }
  return effects;
}

export function onClose(state: RoomState, slot: 0 | 1): Effect[] {
  const me = state.players[slot];
  const opp = state.players[other(slot)];
  me.connected = false;
  const effects: Effect[] = [];
  if (opp.connected) effects.push(send(other(slot), { t: 'peerLeft' }));

  if (state.phase === 'battle' || state.phase === 'done') {
    // 戰鬥階段斷線不影響模擬（spec §6）；對手收到 peerLeft 後 free-run。
    // 若對手結果已在等比對，直接結案
    if (state.phase === 'battle' && opp.result && opp.connected) {
      state.phase = 'done';
      effects.push(send(other(slot), { t: 'final', winner: opp.result.winner, desync: false }));
    }
    return effects;
  }

  // 等待 / 配對 / 甩出階段：斷線方重置，房間退回 waiting 等新對手
  state.players[slot] = emptySlot();
  state.phase = 'waiting';
  opp.ready = false;
  opp.launch = null;
  opp.result = null;
  opp.again = false;
  effects.push({ kind: 'clearLaunchTimeout' });
  return effects;
}

export function isEmpty(state: RoomState): boolean {
  return !state.players[0].connected && !state.players[1].connected;
}
