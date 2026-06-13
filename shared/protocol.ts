/**
 * client ↔ server 訊息協定（spec §6.1）。
 * 此檔是唯一的協定定義，client（src/net）與 server（server/src）都從這裡 import。
 */

export type TopTypeKey = 'attack' | 'defense' | 'stamina';

export interface LaunchPayload {
  /** 正規化 0–1 */
  power: number;
  /** 入場角偏移（弧度） */
  angle: number;
  /** 正規化 0–1 */
  twist: number;
}

export type ClientMsg =
  | { t: 'join'; top: TopTypeKey }
  | { t: 'ready' }
  | ({ t: 'launch' } & LaunchPayload)
  | { t: 'boost'; tick: number }
  | { t: 'ack'; tick: number }
  | { t: 'result'; winner: number; checksum: number }
  | { t: 'again' };

export type ServerMsg =
  | { t: 'joined'; youAre: 0 | 1; serverNow: number; code: string }
  | { t: 'matched'; seed: number; opponentTop: TopTypeKey; youAre: 0 | 1 }
  | { t: 'countdown'; startAt: number; serverNow: number }
  | ({ t: 'opponentLaunch' } & LaunchPayload)
  | { t: 'opponentBoost'; tick: number }
  | { t: 'opponentAck'; tick: number }
  | { t: 'launchTimeout'; winner: 0 | 1 | -1 }
  | { t: 'final'; winner: number; desync: boolean }
  | { t: 'peerLeft' }
  | { t: 'error'; code: 'room-full' | 'bad-message' };

/** 房號字母表：排除易混淆的 0 O 1 I */
export const ROOM_CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
export const ROOM_CODE_LENGTH = 6;

export function isValidRoomCode(code: string): boolean {
  if (code.length !== ROOM_CODE_LENGTH) return false;
  for (const ch of code) {
    if (!ROOM_CODE_ALPHABET.includes(ch)) return false;
  }
  return true;
}
