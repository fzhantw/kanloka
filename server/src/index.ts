/**
 * Worker 入口 + RoomDO。
 * DO 只做 relay + barrier（不跑 tick loop）：
 * - WebSocket Hibernation API（閒置不計費）
 * - 一房一實例，idFromName(房號)
 * - alarm 雙用途：launch 超時判定 + 30 分鐘無活動自毀
 */

import {
  createRoomState,
  assignSlot,
  onConnect,
  onMessage,
  onClose,
  onLaunchTimeout,
  isEmpty,
  type RoomState,
  type Effect,
} from './room-logic';
import {
  ROOM_CODE_ALPHABET,
  ROOM_CODE_LENGTH,
  isValidRoomCode,
  type ClientMsg,
} from '../../shared/protocol';

export interface Env {
  ROOM: DurableObjectNamespace;
}

const IDLE_TTL_MS = 30 * 60 * 1000;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function rand32(): number {
  const buf = new Uint32Array(1);
  crypto.getRandomValues(buf);
  return buf[0];
}

function generateRoomCode(): string {
  const buf = new Uint8Array(ROOM_CODE_LENGTH);
  crypto.getRandomValues(buf);
  let code = '';
  for (const b of buf) code += ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length];
  return code;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: CORS_HEADERS });
    }

    if (request.method === 'POST' && url.pathname === '/rooms') {
      const code = generateRoomCode();
      return Response.json({ code }, { headers: CORS_HEADERS });
    }

    const wsMatch = url.pathname.match(/^\/rooms\/([A-Z0-9]{6})\/ws$/);
    if (request.method === 'GET' && wsMatch) {
      const code = wsMatch[1];
      if (!isValidRoomCode(code)) {
        return new Response('invalid room code', { status: 400, headers: CORS_HEADERS });
      }
      if (request.headers.get('Upgrade') !== 'websocket') {
        return new Response('expected websocket', { status: 426, headers: CORS_HEADERS });
      }
      const id = env.ROOM.idFromName(code);
      return env.ROOM.get(id).fetch(request);
    }

    return new Response('not found', { status: 404, headers: CORS_HEADERS });
  },
} satisfies ExportedHandler<Env>;

interface StoredMeta {
  state: RoomState;
  launchDeadline: number | null;
  idleDeadline: number;
}

export class RoomDO implements DurableObject {
  private state: RoomState = createRoomState();
  private launchDeadline: number | null = null;
  private idleDeadline = 0;
  private loaded = false;

  constructor(private ctx: DurableObjectState) {}

  private async load(): Promise<void> {
    if (this.loaded) return;
    const meta = await this.ctx.storage.get<StoredMeta>('meta');
    if (meta) {
      this.state = meta.state;
      this.launchDeadline = meta.launchDeadline;
      this.idleDeadline = meta.idleDeadline;
    }
    this.loaded = true;
  }

  private async persist(): Promise<void> {
    this.idleDeadline = Date.now() + IDLE_TTL_MS;
    const meta: StoredMeta = {
      state: this.state,
      launchDeadline: this.launchDeadline,
      idleDeadline: this.idleDeadline,
    };
    await this.ctx.storage.put('meta', meta);
    const next = this.launchDeadline
      ? Math.min(this.launchDeadline, this.idleDeadline)
      : this.idleDeadline;
    await this.ctx.storage.setAlarm(next);
  }

  private code = '';

  async fetch(request: Request): Promise<Response> {
    await this.load();
    const url = new URL(request.url);
    this.code = url.pathname.split('/')[2] ?? '';

    const slot = assignSlot(this.state);
    if (slot === null) {
      return new Response('room full', { status: 409 });
    }

    const pair = new WebSocketPair();
    const [client, server] = Object.values(pair);
    this.ctx.acceptWebSocket(server); // Hibernation API
    server.serializeAttachment({ slot });

    onConnect(this.state, slot);
    server.send(
      JSON.stringify({ t: 'joined', youAre: slot, serverNow: Date.now(), code: this.code }),
    );
    await this.persist();

    return new Response(null, { status: 101, webSocket: client });
  }

  private socketSlot(ws: WebSocket): 0 | 1 | null {
    const att = ws.deserializeAttachment() as { slot: 0 | 1 } | null;
    return att ? att.slot : null;
  }

  private sendTo(slot: 0 | 1, payload: string): void {
    for (const ws of this.ctx.getWebSockets()) {
      if (this.socketSlot(ws) === slot) {
        try {
          ws.send(payload);
        } catch {
          /* 連線已死，close handler 會清理 */
        }
      }
    }
  }

  private applyEffects(effects: Effect[]): void {
    for (const e of effects) {
      if (e.kind === 'send') {
        this.sendTo(e.to, JSON.stringify(e.msg));
      } else if (e.kind === 'armLaunchTimeout') {
        this.launchDeadline = e.at;
      } else {
        this.launchDeadline = null;
      }
    }
  }

  async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.load();
    const slot = this.socketSlot(ws);
    if (slot === null) return;
    let msg: ClientMsg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw)) as ClientMsg;
    } catch {
      ws.send(JSON.stringify({ t: 'error', code: 'bad-message' }));
      return;
    }
    this.applyEffects(onMessage(this.state, slot, msg, { now: Date.now(), rand32 }));
    await this.persist();
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    await this.load();
    const slot = this.socketSlot(ws);
    if (slot === null) return;
    this.applyEffects(onClose(this.state, slot));
    if (isEmpty(this.state)) {
      await this.ctx.storage.deleteAll(); // 連 alarm 一起清，房間自毀
      this.state = createRoomState();
      this.launchDeadline = null;
      return;
    }
    await this.persist();
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    await this.webSocketClose(ws);
  }

  async alarm(): Promise<void> {
    await this.load();
    const now = Date.now();
    if (this.launchDeadline && now >= this.launchDeadline) {
      this.launchDeadline = null;
      this.applyEffects(onLaunchTimeout(this.state));
      await this.persist();
      return;
    }
    if (now >= this.idleDeadline) {
      for (const ws of this.ctx.getWebSockets()) {
        try {
          ws.close(1000, 'room expired');
        } catch {
          /* noop */
        }
      }
      await this.ctx.storage.deleteAll();
      this.state = createRoomState();
      return;
    }
    await this.persist(); // 提前醒來，重排 alarm
  }
}
