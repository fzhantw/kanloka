/**
 * 玩家偏好（音效 / 震動開關），localStorage 持久化。
 * 純 render/feedback 層設定，與 engine 無關。
 */

const KEY = 'klk-settings-v1';

export interface Settings {
  sound: boolean;
  vibrate: boolean;
  /** 甩動靈敏度倍率（0.6–1.4），套在正規化後的 power/twist */
  sensitivity: number;
}

const DEFAULTS: Settings = { sound: true, vibrate: true, sensitivity: 1 };

let cache: Settings | null = null;

export function getSettings(): Settings {
  if (cache) return cache;
  try {
    const raw = localStorage.getItem(KEY);
    cache = raw ? { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) } : { ...DEFAULTS };
  } catch {
    cache = { ...DEFAULTS };
  }
  return cache;
}

export function setSetting<K extends keyof Settings>(key: K, value: Settings[K]): void {
  const s = getSettings();
  s[key] = value;
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* 無痕模式等：記憶體內仍生效 */
  }
}
