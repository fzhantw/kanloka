/**
 * 監控：Sentry 只抓 error 與 unhandledrejection（關 replay / tracing）。
 * DSN 由 VITE_SENTRY_DSN 注入；未設定則全部 no-op，且動態載入 SDK
 * 不進首屏 bundle。desync 以 custom event 上報 —— lockstep 健康度指標。
 */

const DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;

type SentryMod = typeof import('@sentry/browser');
let sentry: SentryMod | null = null;
let ready: Promise<void> | null = null;

export function initMonitoring(): void {
  if (!DSN || ready) return;
  ready = import('@sentry/browser')
    .then((mod) => {
      mod.init({
        dsn: DSN,
        integrations: [], // 不要 replay / tracing
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
      });
      sentry = mod;
    })
    .catch(() => {
      /* SDK 載入失敗不影響遊戲 */
    });
}

/** lockstep 對戰雙方 checksum 不一致 —— 關鍵健康度事件 */
export function reportDesync(detail: {
  seed: number;
  myChecksum: number;
  myWinner: number;
}): void {
  if (!DSN) return;
  void ready?.then(() => {
    sentry?.captureMessage('lockstep-desync', {
      level: 'warning',
      extra: detail,
    });
  });
}
