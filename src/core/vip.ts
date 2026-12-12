// VIP levels and perks (simulated purchases only). No imports besides types, so formulas.ts / game.ts can read perks without cycles.
import type { GameState } from "./types";

/** VIP thresholds in simulated NT$ (level = index; capped at 10,000 for single-player realism) */
export const VIP_AT = [0, 30, 300, 990, 2000, 4000, 7000, 10000];
export interface Perks { offline: number; quick: number; speed4: boolean; rift: number; wb: number }
export const VIP_PERKS: Perks[] = [
  { offline: 0, quick: 0, speed4: false, rift: 0, wb: 0 },
  { offline: 1, quick: 0, speed4: false, rift: 0, wb: 0 },
  { offline: 1, quick: 1, speed4: false, rift: 0, wb: 0 },
  { offline: 1, quick: 1, speed4: true, rift: 0, wb: 0 },
  { offline: 2, quick: 1, speed4: true, rift: 1, wb: 0 },
  { offline: 2, quick: 2, speed4: true, rift: 1, wb: 0 },
  { offline: 3, quick: 2, speed4: true, rift: 1, wb: 1 },
  { offline: 4, quick: 3, speed4: true, rift: 2, wb: 1 },
];

export function vipLevel(s: GameState): number {
  const paid = s.premium?.paid ?? 0;
  let lv = 0;
  for (let i = 0; i < VIP_AT.length; i++) if (paid >= (VIP_AT[i] as number)) lv = i;
  return lv;
}
/** perks from progression (×4 speed free at stage 20), VIP, and lifetime card */
export function perks(s: GameState): Perks {
  const p = { ...(VIP_PERKS[vipLevel(s)] as Perks) };
  if ((s.maxCleared ?? 0) >= 20) p.speed4 = true;
  if (s.premium?.lifetime) { p.speed4 = true; p.offline += 2; p.quick += 1; }
  return p;
}
/** 仙玉 extra entries bought today */
export const extraBought = (s: GameState, kind: "rift" | "wb" | "quick", now: number) =>
  s.premium && s.premium.buys.day === Math.floor(now / 86_400_000) ? s.premium.buys[kind] : 0;
