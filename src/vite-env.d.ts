/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 房間 server 的 WebSocket base，例如 wss://kanloka-server.xxx.workers.dev */
  readonly VITE_ROOM_WS_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
