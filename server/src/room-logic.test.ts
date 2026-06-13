import { describe, expect, test } from 'vitest';
import {
  createRoomState,
  assignSlot,
  onConnect,
  onMessage,
  onClose,
  onLaunchTimeout,
  COUNTDOWN_LEAD_MS,
  type RoomState,
  type Effect,
  type Ctx,
} from './room-logic';
import type { ServerMsg } from '../../shared/protocol';

const ctx = (now = 1000): Ctx => ({ now, rand32: () => 0xdeadbeef });

function joinBoth(state: RoomState): Effect[] {
  for (const slot of [0, 1] as const) {
    onConnect(state, slot);
  }
  onMessage(state, 0, { t: 'join', top: 'attack' }, ctx());
  return onMessage(state, 1, { t: 'join', top: 'defense' }, ctx());
}

function msgsTo(effects: Effect[], slot: 0 | 1): ServerMsg[] {
  return effects
    .filter((e): e is Extract<Effect, { kind: 'send' }> => e.kind === 'send' && e.to === slot)
    .map((e) => e.msg);
}

describe('房間狀態機', () => {
  test('雙方 join 後 matched：同 seed、互見對方陀螺、youAre 正確', () => {
    const state = createRoomState();
    const effects = joinBoth(state);
    const m0 = msgsTo(effects, 0)[0];
    const m1 = msgsTo(effects, 1)[0];
    expect(m0).toMatchObject({ t: 'matched', youAre: 0, opponentTop: 'defense' });
    expect(m1).toMatchObject({ t: 'matched', youAre: 1, opponentTop: 'attack' });
    expect((m0 as { seed: number }).seed).toBe((m1 as { seed: number }).seed);
    expect(state.phase).toBe('matched');
  });

  test('雙方 ready → countdown + 武裝 launch timeout', () => {
    const state = createRoomState();
    joinBoth(state);
    expect(onMessage(state, 0, { t: 'ready' }, ctx(2000))).toEqual([]);
    const effects = onMessage(state, 1, { t: 'ready' }, ctx(2000));
    expect(msgsTo(effects, 0)[0]).toMatchObject({
      t: 'countdown',
      startAt: 2000 + COUNTDOWN_LEAD_MS,
      serverNow: 2000,
    });
    expect(effects.find((e) => e.kind === 'armLaunchTimeout')).toBeTruthy();
    expect(state.phase).toBe('counting');
  });

  test('雙方 launch 到齊才廣播開跑', () => {
    const state = createRoomState();
    joinBoth(state);
    onMessage(state, 0, { t: 'ready' }, ctx());
    onMessage(state, 1, { t: 'ready' }, ctx());
    const l0 = { t: 'launch', power: 0.8, angle: 0.1, twist: 0.7 } as const;
    expect(onMessage(state, 0, l0, ctx())).toEqual([]);
    const effects = onMessage(state, 1, { t: 'launch', power: 0.5, angle: -0.2, twist: 0.4 }, ctx());
    expect(msgsTo(effects, 0)[0]).toMatchObject({ t: 'opponentLaunch', power: 0.5 });
    expect(msgsTo(effects, 1)[0]).toMatchObject({ t: 'opponentLaunch', power: 0.8 });
    expect(effects.find((e) => e.kind === 'clearLaunchTimeout')).toBeTruthy();
    expect(state.phase).toBe('battle');
  });

  test('單方超時 → 已甩方判勝', () => {
    const state = createRoomState();
    joinBoth(state);
    onMessage(state, 0, { t: 'ready' }, ctx());
    onMessage(state, 1, { t: 'ready' }, ctx());
    onMessage(state, 0, { t: 'launch', power: 0.8, angle: 0, twist: 0.5 }, ctx());
    const effects = onLaunchTimeout(state);
    expect(msgsTo(effects, 0)[0]).toMatchObject({ t: 'launchTimeout', winner: 0 });
    expect(msgsTo(effects, 1)[0]).toMatchObject({ t: 'launchTimeout', winner: 0 });
    expect(state.phase).toBe('done');
  });

  test('boost / ack 在戰鬥階段轉發給對方', () => {
    const state = createRoomState();
    joinBoth(state);
    onMessage(state, 0, { t: 'ready' }, ctx());
    onMessage(state, 1, { t: 'ready' }, ctx());
    onMessage(state, 0, { t: 'launch', power: 0.8, angle: 0, twist: 0.5 }, ctx());
    onMessage(state, 1, { t: 'launch', power: 0.5, angle: 0, twist: 0.5 }, ctx());
    const b = onMessage(state, 0, { t: 'boost', tick: 345 }, ctx());
    expect(msgsTo(b, 1)[0]).toEqual({ t: 'opponentBoost', tick: 345 });
    const a = onMessage(state, 1, { t: 'ack', tick: 300 }, ctx());
    expect(msgsTo(a, 0)[0]).toEqual({ t: 'opponentAck', tick: 300 });
  });

  function toBattle(state: RoomState): void {
    joinBoth(state);
    onMessage(state, 0, { t: 'ready' }, ctx());
    onMessage(state, 1, { t: 'ready' }, ctx());
    onMessage(state, 0, { t: 'launch', power: 0.8, angle: 0, twist: 0.5 }, ctx());
    onMessage(state, 1, { t: 'launch', power: 0.5, angle: 0, twist: 0.5 }, ctx());
  }

  test('result 比對：checksum 一致 → final，不一致 → desync', () => {
    const state = createRoomState();
    toBattle(state);
    onMessage(state, 0, { t: 'result', winner: 1, checksum: 42 }, ctx());
    const ok = onMessage(state, 1, { t: 'result', winner: 1, checksum: 42 }, ctx());
    expect(msgsTo(ok, 0)[0]).toEqual({ t: 'final', winner: 1, desync: false });

    const state2 = createRoomState();
    toBattle(state2);
    onMessage(state2, 0, { t: 'result', winner: 1, checksum: 42 }, ctx());
    const bad = onMessage(state2, 1, { t: 'result', winner: 2, checksum: 99 }, ctx());
    expect(msgsTo(bad, 1)[0]).toEqual({ t: 'final', winner: -1, desync: true });
  });

  test('戰鬥中對手斷線 → 通知 peerLeft，之後我的 result 直接結案', () => {
    const state = createRoomState();
    toBattle(state);
    const closeEffects = onClose(state, 1);
    expect(msgsTo(closeEffects, 0)[0]).toEqual({ t: 'peerLeft' });
    expect(state.phase).toBe('battle'); // 戰鬥不中斷
    const res = onMessage(state, 0, { t: 'result', winner: 1, checksum: 7 }, ctx());
    expect(msgsTo(res, 0)[0]).toEqual({ t: 'final', winner: 1, desync: false });
  });

  test('甩出階段斷線 → 房間退回 waiting、對手收 peerLeft', () => {
    const state = createRoomState();
    joinBoth(state);
    onMessage(state, 0, { t: 'ready' }, ctx());
    onMessage(state, 1, { t: 'ready' }, ctx());
    const effects = onClose(state, 1);
    expect(msgsTo(effects, 0)[0]).toEqual({ t: 'peerLeft' });
    expect(effects.find((e) => e.kind === 'clearLaunchTimeout')).toBeTruthy();
    expect(state.phase).toBe('waiting');
    expect(assignSlot(state)).toBe(1); // 空出的 slot 可再加入
  });

  test('done 後雙方 again → 重新 matched 且換新 seed', () => {
    const state = createRoomState();
    toBattle(state);
    onMessage(state, 0, { t: 'result', winner: 1, checksum: 42 }, ctx());
    onMessage(state, 1, { t: 'result', winner: 1, checksum: 42 }, ctx());
    onMessage(state, 0, { t: 'again' }, ctx());
    const effects = onMessage(state, 1, { t: 'again' }, { now: 99, rand32: () => 777 });
    expect(msgsTo(effects, 0)[0]).toMatchObject({ t: 'matched', seed: 777, youAre: 0 });
    expect(state.phase).toBe('matched');
  });

  test('滿房後第三人 assignSlot 回 null', () => {
    const state = createRoomState();
    onConnect(state, 0);
    onConnect(state, 1);
    expect(assignSlot(state)).toBe(null);
  });
});
