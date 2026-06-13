/**
 * 房間連線層：WebSocket 封裝 + server 時鐘校正。
 * 等待 / 甩出階段斷線由 flow 處理（回 S4）；戰鬥階段斷線不重連，
 * client 收 peerLeft / close 後 free-run 本地跑完（spec §6）。
 */

import type { ClientMsg, ServerMsg } from '../../shared/protocol';

const WS_BASE = import.meta.env.VITE_ROOM_WS_URL;
const HTTP_BASE = WS_BASE.replace(/^ws/, 'http');

type Handler = (msg: ServerMsg) => void;

export class RoomClient {
  private ws: WebSocket | null = null;
  private handlers = new Set<Handler>();
  /** serverNow - clientNow，由 joined 訊息校正 */
  clockOffset = 0;
  youAre: 0 | 1 = 0;
  code = '';
  closed = false;

  static async createRoom(): Promise<string> {
    const res = await fetch(`${HTTP_BASE}/rooms`, { method: 'POST' });
    if (!res.ok) throw new Error(`createRoom failed: ${res.status}`);
    const { code } = (await res.json()) as { code: string };
    return code;
  }

  /** 連上房間，resolve 於收到 joined */
  connect(code: string): Promise<void> {
    this.code = code;
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(`${WS_BASE}/rooms/${code}/ws`);
      this.ws = ws;
      ws.addEventListener('message', (ev) => {
        let msg: ServerMsg;
        try {
          msg = JSON.parse(ev.data as string) as ServerMsg;
        } catch {
          return;
        }
        if (msg.t === 'joined') {
          this.youAre = msg.youAre;
          this.clockOffset = msg.serverNow - Date.now();
          resolve();
        }
        for (const h of [...this.handlers]) h(msg);
      });
      ws.addEventListener('close', () => {
        this.closed = true;
        for (const h of [...this.handlers]) h({ t: 'peerLeft' }); // 統一以 peerLeft 通知上層
      });
      ws.addEventListener('error', () => {
        if (ws.readyState !== WebSocket.OPEN) reject(new Error('connect failed'));
      });
    });
  }

  send(msg: ClientMsg): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  /** 訂閱所有 server 訊息；回傳取消函式 */
  onMessage(handler: Handler): () => void {
    this.handlers.add(handler);
    return () => this.handlers.delete(handler);
  }

  /** 等待特定型別的下一則訊息；timeoutMs 逾時 resolve null */
  waitFor<T extends ServerMsg['t']>(
    type: T,
    timeoutMs?: number,
  ): Promise<Extract<ServerMsg, { t: T }> | null> {
    return new Promise((resolve) => {
      const off = this.onMessage((msg) => {
        if (msg.t === type) {
          off();
          if (timer) clearTimeout(timer);
          resolve(msg as Extract<ServerMsg, { t: T }>);
        }
      });
      const timer = timeoutMs
        ? setTimeout(() => {
            off();
            resolve(null);
          }, timeoutMs)
        : null;
    });
  }

  /** server 時間戳 → 本地 performance-free 牆鐘時間 */
  localTimeFor(serverTs: number): number {
    return serverTs - this.clockOffset;
  }

  close(): void {
    this.closed = true;
    this.ws?.close();
    this.ws = null;
  }
}

/** in-app browser（LINE / FB / IG webview）偵測：DeviceMotion 授權常會失敗 */
export function isInAppBrowser(): boolean {
  const ua = navigator.userAgent;
  return /Line\/|FBAN|FB_IAB|FBAV|Instagram|MicroMessenger/i.test(ua);
}
