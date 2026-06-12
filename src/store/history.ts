/**
 * 甩動歷史：localStorage JSON 持久化 + 匯出 CSV / JSON。
 * 每筆含峰值區間 ±200ms 的原始樣本切片，無效甩動也照存（定 noise floor 用）。
 */

import type { MotionSample } from '../sensor/sampler';

export const SAMPLE_SLICE_PAD_MS = 200;
const STORAGE_KEY = 'klk-swing-history-v1';

/** 存檔用的精簡樣本：t 改為相對 peakStart 的 ms，數值取 3 位小數 */
export interface StoredSample {
  t: number;
  ax: number;
  ay: number;
  az: number;
  accelMag: number;
  rotAlpha: number;
  rotBeta: number;
  rotGamma: number;
  rotMag: number;
  orientAlpha: number | null;
}

export interface SwingRecord {
  id: number;
  at: string; // ISO 時間
  valid: boolean;
  powerRaw: number;
  angle: number | null;
  twistRaw: number;
  power: number;
  twist: number;
  calibrated: boolean;
  peakMeanAccel: number;
  sampleRateHz: number;
  /** 峰值區間長度（ms），樣本切片從 -PAD 到 peakDuration+PAD */
  peakDurationMs: number;
  samples: StoredSample[];
}

const r3 = (x: number): number => Math.round(x * 1000) / 1000;

export function makeSampleSlice(
  samples: MotionSample[],
  peakStart: number,
  peakEnd: number,
): StoredSample[] {
  return samples
    .filter((s) => s.t >= peakStart - SAMPLE_SLICE_PAD_MS && s.t <= peakEnd + SAMPLE_SLICE_PAD_MS)
    .map((s) => ({
      t: r3(s.t - peakStart),
      ax: r3(s.ax),
      ay: r3(s.ay),
      az: r3(s.az),
      accelMag: r3(s.accelMag),
      rotAlpha: r3(s.rotAlpha),
      rotBeta: r3(s.rotBeta),
      rotGamma: r3(s.rotGamma),
      rotMag: r3(s.rotMag),
      orientAlpha: s.orientAlpha == null ? null : r3(s.orientAlpha),
    }));
}

export class SwingHistory {
  private records: SwingRecord[] = [];
  private changeListeners: Array<() => void> = [];

  constructor() {
    this.load();
  }

  onChange(fn: () => void): void {
    this.changeListeners.push(fn);
  }

  private emit(): void {
    for (const fn of this.changeListeners) fn();
  }

  private load(): void {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) this.records = JSON.parse(raw) as SwingRecord[];
    } catch {
      this.records = [];
    }
  }

  private save(): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
    } catch {
      // quota 滿：丟掉最舊一半的樣本切片再試一次
      const half = Math.floor(this.records.length / 2);
      for (let i = 0; i < half; i++) this.records[i].samples = [];
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.records));
      } catch {
        /* 放棄持久化，但記憶體內仍可用 */
      }
    }
  }

  add(record: Omit<SwingRecord, 'id' | 'at'>): SwingRecord {
    const full: SwingRecord = { id: Date.now(), at: new Date().toISOString(), ...record };
    this.records.push(full);
    this.save();
    this.emit();
    return full;
  }

  all(): readonly SwingRecord[] {
    return this.records;
  }

  /** 正規化校準用：有效甩動的原始值 */
  validPowerRaws(): number[] {
    return this.records.filter((r) => r.valid).map((r) => r.powerRaw);
  }

  validTwistRaws(): number[] {
    return this.records.filter((r) => r.valid).map((r) => r.twistRaw);
  }

  clear(): void {
    this.records = [];
    localStorage.removeItem(STORAGE_KEY);
    this.emit();
  }

  exportJSON(): string {
    return JSON.stringify(this.records, null, 2);
  }

  exportCSV(): string {
    const header =
      'id,at,valid,powerRaw,angle,twistRaw,power,twist,calibrated,peakMeanAccel,sampleRateHz';
    const rows = this.records.map((r) =>
      [
        r.id,
        r.at,
        r.valid,
        r.powerRaw,
        r.angle ?? '',
        r.twistRaw,
        r.power,
        r.twist,
        r.calibrated,
        r.peakMeanAccel,
        r.sampleRateHz,
      ].join(','),
    );
    return [header, ...rows].join('\n');
  }
}

export function downloadText(filename: string, text: string, mime: string): void {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
