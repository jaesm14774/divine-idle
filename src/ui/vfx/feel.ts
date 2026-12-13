// Game-feel tiers shared by the battle view. Thresholds follow the small / medium / heavy feedback table in
// opengame's game-feel-craft guide (Apache-2.0): the bigger the bite out of an enemy's life, the louder the hit.
/** 0 = chip hit, 1 = medium (≥ 8 % of max life), 2 = heavy (≥ 22 %) */
export function hitTier(amt: number, maxHp: number): 0 | 1 | 2 {
  if (!(maxHp > 0) || !(amt > 0)) return 0;
  const r = amt / maxHp;
  return r >= 0.22 ? 2 : r >= 0.08 ? 1 : 0;
}
