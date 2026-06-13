/**
 * Seeded PRNG（mulberry32）：全案唯一隨機來源。
 * engine 內出現 Math.random 視為 bug；UI 層需要隨機也從這裡拿。
 */

export type Rng = () => number;

/** 回傳 [0, 1) 的確定性亂數函式。同 seed 必產生同序列。 */
export function mulberry32(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function randRange(rng: Rng, min: number, max: number): number {
  return min + (max - min) * rng();
}

export function randInt(rng: Rng, minIncl: number, maxExcl: number): number {
  return minIncl + Math.floor(rng() * (maxExcl - minIncl));
}
