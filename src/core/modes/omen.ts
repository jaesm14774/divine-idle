// 天降祥瑞 — a lucky spirit that now and then flies over a campaign battle. The player taps it for a boon;
// sometimes two appear at once and only one can be caught (a real choice: help this fight, or bank currency).
// Pure core: no DOM, no Date.now. Uses its own derived Rng so the campaign RNG (and every bot / pacing test
// that never taps) is untouched. Nothing here is saved: a missed or unclaimed spirit simply flies away.
import { fmtNum } from "../fmt";
import { idleRatePerHour } from "../formulas";
import { Rng } from "../rng";
import type { Battle } from "../battle";
import type { GameState } from "../types";

export const OMEN = {
  /** shows up once this many stages have been cleared */
  unlock: 5,
  /** seconds of campaign battle before the first spirit of a session */
  firstAfter: 30,
  /** seconds of campaign battle between spirits */
  gapMin: 70,
  gapMax: 120,
  /** real seconds a spirit stays tappable */
  life: 9,
  /** chance that two different spirits appear together (catch one, the other leaves) */
  pairChance: 0.25,
  /** boon sizes: catching every spirit adds roughly half the idle rate on top of battle income (tuned with a 10-minute sim) */
  ultGauge: 40,
  spirit: 50,
  goldMinutes: 3,
  dewMinutes: 3,
} as const;

export type OmenKind = "ult" | "spirit" | "gold" | "dew";
export interface OmenDef { kind: OmenKind; name: string; glyph: string; desc: string; weight: number }

export const OMENS: Record<OmenKind, OmenDef> = {
  ult: { kind: "ult", name: "雷鳳銜火", glyph: "鳳", desc: `神通氣 +${OMEN.ultGauge}`, weight: 30 },
  spirit: { kind: "spirit", name: "白澤吐瑞", glyph: "澤", desc: `全隊神威 +${OMEN.spirit}`, weight: 30 },
  gold: { kind: "gold", name: "金蟾送寶", glyph: "蟾", desc: `${OMEN.goldMinutes} 分鐘放置靈石`, weight: 28 },
  dew: { kind: "dew", name: "仙鶴銜露", glyph: "鶴", desc: `${OMEN.dewMinutes} 分鐘放置仙露`, weight: 12 },
};
export const OMEN_KINDS = Object.keys(OMENS) as OmenKind[];

/** the n-th spirit of this save: derived from progress, never from the campaign RNG */
export function omenRng(s: GameState, n: number): Rng {
  return new Rng(((s.stats.kills + 1) * 2246822519 ^ (s.maxCleared + 7) * 3266489917 ^ (n + 1) * 668265263 ^ 0x9e3779b9) >>> 0);
}

function pick(rng: Rng, from: OmenKind[]): OmenKind {
  const tot = from.reduce((a, k) => a + OMENS[k].weight, 0);
  let r = rng.next() * tot;
  for (const k of from) { r -= OMENS[k].weight; if (r < 0) return k; }
  return from[from.length - 1] as OmenKind;
}

/** which spirit(s) appear: one, or (pairChance) two different ones */
export function rollOmens(s: GameState, n: number): OmenKind[] {
  const rng = omenRng(s, n);
  const a = pick(rng, OMEN_KINDS);
  if (rng.next() >= OMEN.pairChance) return [a];
  return [a, pick(rng, OMEN_KINDS.filter((k) => k !== a))];
}

/** seconds of campaign battle until the next spirit */
export function nextOmenGap(s: GameState, n: number): number {
  const rng = omenRng(s, n + 1000);
  return OMEN.gapMin + Math.floor(rng.next() * (OMEN.gapMax - OMEN.gapMin + 1));
}

export function omenUnlocked(s: GameState): boolean { return s.maxCleared >= OMEN.unlock; }

/** grant a caught spirit's boon; the battle ones only help the fight in progress */
export function applyOmen(s: GameState, b: Battle, kind: OmenKind): { title: string; lines: string[] } {
  const d = OMENS[kind];
  const rate = idleRatePerHour(s, Math.max(1, s.cleared));
  const lines: string[] = [];
  switch (kind) {
    case "ult": {
      const before = b.ult?.gauge ?? 0;
      b.boostUlt(OMEN.ultGauge);
      const got = Math.round((b.ult?.gauge ?? 0) - before);
      if (got > 0) { lines.push(`神通氣 +${got}`); break; }
      // gauge already full (or no 神通 yet): the phoenix's fire turns into 神威 so the catch is never wasted
      lines.push("神通氣已滿，化為神威");
    }
    // falls through
    case "spirit": {
      let n = 0;
      for (const u of b.allies) if (u.alive) { u.spirit = Math.min(100, (u.spirit ?? 0) + OMEN.spirit); n++; }
      lines.push(`${n} 位神明神威 +${OMEN.spirit}`);
      break;
    }
    case "gold": {
      const g = Math.max(50, Math.floor((rate.gold / 60) * OMEN.goldMinutes));
      s.gold += g; lines.push(`靈石 +${fmtNum(g)}`);
      break;
    }
    case "dew": {
      const v = Math.max(3, Math.round((rate.dew / 60) * OMEN.dewMinutes));
      s.dew += v; lines.push(`仙露 +${fmtNum(v)}`);
      break;
    }
  }
  return { title: d.name, lines };
}
