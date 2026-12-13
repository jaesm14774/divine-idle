import { B } from "../balance";
import type { Battle, BattleSetup, FoeSpec } from "../battle";
import { monsterSkill } from "../battle";
import { chapterIndexOf, chapterOf, enemyById, isEndless } from "../data";
import { enemyStats } from "../formulas";
import type { Arch } from "../types";

export type MResult<T = unknown> = { ok: true; value: T } | { ok: false; msg: string };
export const mok = <T>(value: T): MResult<T> => ({ ok: true, value });
export const mfail = (msg: string): MResult<never> => ({ ok: false, msg });

/** what a finished challenge tells the UI */
export interface ChallengeResult { won: boolean; title: string; lines: string[]; /** a score fight (世界王): no 勝利／敗北 badge */ neutral?: boolean }
/** a prepared fight: the battle layout plus what happens when it ends */
export interface Challenge { setup: BattleSetup; title: string; onEnd: (won: boolean, battle?: Battle) => ChallengeResult }

/** a monster scaled to a campaign-stage-equivalent strength (so every mode shares the campaign's calibration) */
export function monsterFoe(defId: string, stageEq: number, strength = 1, campaign = true): FoeSpec {
  const def = enemyById.get(defId);
  if (!def) throw new Error(`unknown enemy ${defId}`);
  const st = enemyStats(def.arch, stageEq);
  // the same threat as the campaign at that depth (its HP and late toughness too): monsters that cannot hurt make every mode a formality.
  // `campaign = false` keeps the bare stats for a mode tuned on them (爬塔).
  const tough = campaign ? B.campaignTough(stageEq) : 1;
  const hpK = campaign ? B.campaignHp * tough : 1;
  // 萬界回潮: past the last chapter the pool is an earlier chapter's simpler monsters, made as much tougher as in the campaign
  const at = Math.max(1, Math.round(stageEq));
  const guest = isEndless(at) ? B.endlessTough(chapterIndexOf(at)) : 1;
  const s = { ...st, hp: Math.floor(st.hp * strength * hpK * guest), atk: Math.floor(st.atk * strength * B.campaignAtk(stageEq) * tough * guest), def: Math.floor(st.def * strength) };
  return { defId, name: def.name, faction: def.faction, arch: def.arch, role: def.arch, stats: s, img: "enemies", skill: monsterSkill(def.arch, defId) };
}

/** waves of monsters for a stage-equivalent strength; the last wave ends with the chapter boss when `boss` is set */
export function monsterWaves(stageEq: number, strength: number, boss: boolean, pick: () => number): FoeSpec[][] {
  const ch = chapterOf(Math.max(1, Math.round(stageEq)));
  const pool = ch.enemies;
  const sizes = [3, 4, 4];
  const waves: FoeSpec[][] = [];
  for (let w = 0; w < 3; w++) {
    const last = w === 2;
    const foes: FoeSpec[] = [];
    if (last && boss) {
      foes.push(monsterFoe(ch.boss, stageEq, strength));
      for (let i = 0; i < 2; i++) foes.push(monsterFoe(pool[Math.floor(pick() * pool.length)] as string, stageEq, strength));
    } else {
      for (let i = 0; i < (sizes[w] as number); i++) foes.push(monsterFoe(pool[Math.floor(pick() * pool.length)] as string, stageEq, strength));
    }
    waves.push(foes);
  }
  return waves;
}

/**
 * A themed gauntlet (原創): like a campaign puzzle, a mode floor has a fixed composition written with the chapter's letters
 * (A / B / C = the chapter's three ordinary monsters, see encounters.ts), so each dungeon and tower floor asks a question
 * (who first? which skill?) instead of rolling a random mix.
 */
export interface Theme { id: string; name: string; tip: string; waves: [string, string, string] }
export function themedWaves(stageEq: number, strength: number, boss: boolean, theme: Theme, campaign = true): FoeSpec[][] {
  const ch = chapterOf(Math.max(1, Math.round(stageEq)));
  const at = (l: string) => ch.enemies[l.charCodeAt(0) - 65] as string;
  return theme.waves.map((letters, w) => {
    if (w === 2 && boss) return [monsterFoe(ch.boss, stageEq, strength, campaign), ...[0, 1].map(() => monsterFoe(ch.enemies[0] as string, stageEq, strength, campaign))];
    return [...letters].map((l) => monsterFoe(at(l), stageEq, strength, campaign));
  });
}
/** the traits a theme brings at this strength (for the panel) */
export function themeTraitIds(stageEq: number, theme: Theme): string[] {
  const ch = chapterOf(Math.max(1, Math.round(stageEq)));
  const seen: string[] = [];
  for (const l of theme.waves.join("")) { const id = ch.enemies[l.charCodeAt(0) - 65] as string; if (!seen.includes(id)) seen.push(id); }
  return seen;
}

export const towerStageEq = (floor: number) => B.tower.baseStage + B.tower.stagePerFloor * floor;
export type { Arch };
