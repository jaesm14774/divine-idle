// 每日祝福: each UTC day one of the five factions is blessed (+8% attack and HP).
// Derived deterministically from the daily day counter (`daily.day`) so it requires no extra stored state.
import { HEROES } from "./data";
import type { Faction, GameState } from "./types";

export const BLESS_FACTIONS: Faction[] = ["tian", "fan", "xuan", "you", "yao"];
export const BLESS_BONUS = 0.08;
export const BLESS_NAME: Record<Faction, string> = { tian: "天界", fan: "梵境", xuan: "玄門", you: "幽冥", yao: "妖魔" };

const dayOf = (s: GameState) => (Number.isFinite(s.daily.day) ? Math.floor(s.daily.day) : 0);
export const blessedFaction = (s: GameState): Faction => BLESS_FACTIONS[((dayOf(s) % 5) + 5) % 5] as Faction;
/** attack/HP fraction this hero gets today (0 if its faction is not the blessed one) */
export function blessingFor(s: GameState, heroId: string): number {
  const h = HEROES.find((x) => x.id === heroId);
  return h && h.faction === blessedFaction(s) ? BLESS_BONUS : 0;
}
/** day offset (0 = today) → faction, for the "coming days" line */
export const blessedOn = (s: GameState, offset: number): Faction => BLESS_FACTIONS[(((dayOf(s) + offset) % 5) + 5) % 5] as Faction;
