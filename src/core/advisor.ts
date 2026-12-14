// 卡關診斷 — "what should I do now?" for a player stuck on a stage.
// Two plain answers, both computed from the real rules so they never lie:
//  1. growthAdvice: try each one-tap growth action on a copy of the save and rank them by the 戰力 they actually add
//     (players of other idle games complain most about upgrades whose effect they cannot see).
//  2. stageCounters: read this stage's monster traits and check whether the team carries the tool each trait asks for
//     (範圍, 灼燒, 淨化, 眩暈, 護盾, 打後排); when it does not, name owned heroes on the bench who do.
// Pure: the real state is never changed.
import { autoEquip } from "./game";
import { dewReserve, growHero, growHeroes, growMounts, growPets, lineupTopped, offerIncenseAll, refineTeam, upgradeWornGear } from "./bulk";
import { heroById, skillById } from "./data";
import { BEATS } from "./balance";
import { stageFactions, stageTraits } from "./encounters";
import { FACTION_NAME } from "./codex";
import { teamPower } from "./formulas";
import type { TraitId } from "./traits";
import type { Faction, GameState } from "./types";

export interface GrowthTip {
  /** UI action and its id (the same data-act the normal buttons use) */
  act: "growhero" | "growteam" | "gwornup" | "gauto" | "growpets" | "growmounts" | "refineteam" | "incenseall";
  id: string;
  label: string;
  /** 戰力 the action adds right now */
  gain: number;
  /** what it spends */
  gold: number; dew: number;
}

const clone = (s: GameState): GameState => structuredClone(s);

/** the growth actions that add the most 戰力 right now, best first (at most `max`) */
export function growthAdvice(s: GameState, max = 3): GrowthTip[] {
  const base = teamPower(s);
  const tips: GrowthTip[] = [];
  const tryOne = (act: GrowthTip["act"], id: string, label: string, run: (c: GameState) => unknown): void => {
    const c = clone(s);
    run(c);
    const gain = teamPower(c) - base;
    if (gain > 0) tips.push({ act, id, label, gain, gold: Math.max(0, s.gold - c.gold), dew: Math.max(0, s.dew - c.dew) });
  };
  for (const id of s.team) {
    if (!id || !s.heroes[id]) continue;
    tryOne("growhero", id, `養成 ${heroById.get(id)?.name ?? id}`, (c) => growHero(c, id));
  }
  tryOne("growteam", "", "全隊平均升級", (c) => growHeroes(c, "team"));
  tryOne("gauto", "", "自動穿戴更好的法器", (c) => autoEquip(c));
  tryOne("gwornup", "", "強化身上的法器", (c) => upgradeWornGear(c));
  tryOne("growpets", "", "神獸升級", (c) => growPets(c));
  tryOne("growmounts", "", "坐騎升級", (c) => growMounts(c));
  const team = s.team.filter((x): x is string => !!x && !!s.heroes[x]);
  // stars from the 仙露 the next 境界 does not need, 香火 only once levels and ranks are done (the same rules 一鍵養成 uses)
  tryOne("refineteam", "", "仙露煉魂升星", (c) => refineTeam(c, team, dewReserve(c, team)));
  if (lineupTopped(s, team)) tryOne("incenseall", "", "用靈石上香火", (c) => offerIncenseAll(c));
  tips.sort((a, z) => z.gain - a.gain || a.label.localeCompare(z.label));
  return tips.slice(0, max);
}

/** a tool the team can bring against a monster trait */
export type Tool = "aoe" | "dot" | "burn" | "cleanse" | "stun" | "silence" | "shield" | "back";
export const TOOL_NAME: Record<Tool, string> = {
  aoe: "範圍技能", dot: "灼燒", burn: "範圍灼燒", cleanse: "淨化", stun: "眩暈", silence: "沉默", shield: "護盾", back: "打後排",
};
/** which tools answer which trait (any one of them is enough); traits without an entry are solved by tactics alone */
export const TRAIT_TOOLS: Partial<Record<TraitId, Tool[]>> = {
  // only answers that raised wins in sim stay here (playtest B, round 19: 28 gods swapped into fixed cores at each trait's stage).
  // Dropped: 鐵皮 → dot and 荊棘 → dot (dot gods did worse), shield against 劇毒 / 荊棘, stun against 狂怒, silence against 凝視.
  pack: ["aoe"], mend: ["back"], decoy: ["aoe"],
  silence: ["back"], poison: ["cleanse"], dodge: ["aoe", "dot"], revive: ["burn"],
  curse: ["cleanse"], guard: ["aoe"], split: ["aoe"], frenzy: ["shield"], gaze: ["stun"],
};

/** the tools one hero brings, read from its active skill and personal ultimate */
export function heroTools(heroId: string): Set<Tool> {
  const out = new Set<Tool>();
  const def = heroById.get(heroId);
  if (!def) return out;
  for (const sid of [def.active, def.ultimate]) {
    const sk = sid ? skillById.get(sid) : undefined;
    for (const e of sk?.effects ?? []) {
      if ((e.type === "damage" || e.type === "dot") && e.target === "enemy_all") out.add("aoe");
      if (e.type === "dot" || e.type === "detonate") out.add("dot");
      // 屍變 zombies stand in front; a burn that only reaches the weakest back-row foe (血月夜叉, 黑白無常) never finishes them
      if ((e.type === "dot" || e.type === "detonate") && e.target !== "enemy_back") out.add("burn");
      if (e.type === "cleanse") out.add("cleanse");
      if (e.type === "stun") out.add("stun");
      if (e.type === "silence") out.add("silence");
      if (e.type === "shield") out.add("shield");
      if ("target" in e && e.target === "enemy_back") out.add("back");
    }
  }
  return out;
}

export interface CounterLine {
  trait: string;
  tools: Tool[];
  /** team heroes that bring one of the tools */
  have: string[];
  /** true when the 後排優先 tactic already answers it */
  byTactic: boolean;
  /** owned heroes outside the team that bring one of the tools (names, at most 3) */
  bench: string[];
}

/** for each monster trait of the stage: does the team answer it, and who on the bench could */
export function stageCounters(s: GameState, stage: number): CounterLine[] {
  const team = s.team.filter((x): x is string => !!x && !!s.heroes[x]);
  const benchIds = Object.keys(s.heroes).filter((id) => !team.includes(id) && heroById.has(id));
  const out: CounterLine[] = [];
  for (const t of stageTraits(stage)) {
    const tools = TRAIT_TOOLS[t.id];
    if (!tools) continue;
    const fits = (id: string) => { const h = heroTools(id); return tools.some((x) => h.has(x)); };
    const have = team.filter(fits).map((id) => heroById.get(id)!.name);
    // 威脅優先 kills healers and silencers first too (battle.ts threat order), so it counts as handling them, not only 後排
    const byTactic = tools.includes("back") && (s.tactic.focus === "back" || (s.tactic.focus === "threat" && (t.id === "mend" || t.id === "silence")));
    const bench = have.length || byTactic ? [] : benchIds.filter(fits)
      .sort((a, z) => (s.heroes[z]!.level - s.heroes[a]!.level) || a.localeCompare(z))
      .slice(0, 3).map((id) => heroById.get(id)!.name);
    out.push({ trait: t.name, tools, have, byTactic, bench });
  }
  return out;
}

export interface FactionLine {
  faction: Faction;
  /** monsters of that faction over the stage's three waves */
  n: number;
  /** the faction it beats (my gods of it take more and deal less) and the one that beats it */
  beats: Faction; beatenBy: Faction | undefined;
  /** team gods it beats, team gods that beat it, owned bench gods that would (names, at most 3) */
  hurt: string[]; edge: string[]; bench: string[];
}

/** the faction cycle against this stage's monsters, so the stage card says who is outmatched before the fight */
export function stageFactionLines(s: GameState, stage: number): FactionLine[] {
  const team = s.team.filter((x): x is string => !!x && !!s.heroes[x]);
  const benchIds = Object.keys(s.heroes).filter((id) => !team.includes(id) && heroById.has(id));
  const of = (id: string) => heroById.get(id)!.faction;
  const name = (id: string) => heroById.get(id)!.name;
  return stageFactions(stage).map(({ faction, n }) => {
    const beats = BEATS[faction] as Faction;
    const beatenBy = (Object.keys(BEATS) as Faction[]).find((k) => BEATS[k] === faction);
    const edge = team.filter((id) => of(id) === beatenBy);
    const hurt = team.filter((id) => of(id) === beats);
    const bench = edge.length || !hurt.length ? [] : benchIds.filter((id) => of(id) === beatenBy)
      .sort((a, z) => (s.heroes[z]!.level - s.heroes[a]!.level) || a.localeCompare(z)).slice(0, 3);
    return { faction, n, beats, beatenBy, hurt: hurt.map(name), edge: edge.map(name), bench: bench.map(name) };
  });
}

/** why a plan brings gods in or out, in a few words, from facts the stage card shows too (faction cycle, monster traits).
 *  Round 19 playtest A: the simulator swapped gods back and forth with no reason, so the change read as random. At most two reasons. */
export function swapReasons(stage: number, added: string[], removed: string[], team: string[]): string[] {
  const name = (id: string) => heroById.get(id)?.name ?? id;
  const out: string[] = [];
  const facs = stageFactions(stage).filter((f) => f.n >= 2).map((f) => f.faction);
  for (const id of removed) {
    const f = facs.find((x) => BEATS[x] === heroById.get(id)?.faction);
    if (f) out.push(`${name(id)}被${FACTION_NAME[f]}剋`);
  }
  for (const id of added) {
    const f = facs.find((x) => BEATS[heroById.get(id)?.faction ?? ""] === x);
    if (f) { out.push(`${name(id)}剋${FACTION_NAME[f]}`); continue; }
    // a monster trait the line-up had no answer for, which this god brings
    const before = new Set(team.filter((x) => !added.includes(x)).flatMap((x) => [...heroTools(x)]));
    const tools = heroTools(id);
    const t = stageTraits(stage).find((tr) => { const need = TRAIT_TOOLS[tr.id]; return !!need && need.some((x) => tools.has(x)) && !need.some((x) => before.has(x)); });
    if (t) out.push(`${name(id)}能對付${t.name}`);
  }
  return out.slice(0, 2);
}
