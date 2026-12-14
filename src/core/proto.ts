// 對策章原型 (core-loop prototype, Dec 14): in the chapters listed here a fight lasts long enough to make choices, and every
// stage has ONE rule (one of its monsters' traits made decisive) that a specific kind of god answers. The rule is shown before
// the fight with its counter. Switch it off by emptying `chapters`. Measured targets (see docs/GAME_DESIGN.md §對策章原型):
// a team that brings the counter wins ≥70% at 20% less power, a team without it wins ≤30% at 30% more power.
import { chapterIndexOf, heroById, isBossStage, isEndless, skillById } from "./data";
import { waveOf } from "./encounters";
import { enemyById } from "./data";
import { TRAIT_OF, type TraitId } from "./traits";

export const PROTO = {
  /** 0-based chapter indexes that use the prototype rules (1 = 幽冥古道, stages 31-60) */
  chapters: [1] as number[],
  /** fewer, longer fights: monsters get this much more HP and this much of their attack (time to kill ×hp, danger per second ×atk) */
  hp: 1.7,
  atk: 0.85,
  /** 荊棘 as the stage rule: reflects this share of every direct hit; burns and poison are not reflected and hurt thorns monsters ×thornsDotAmp */
  thornsReflect: 0.35,
  /** and takes only this share of direct hits */
  thornsDirect: 0.5,
  thornsDotAmp: 3.5,
  /** 水咒 as the stage rule: the water ghost charges 溺魂水咒 (silenceWindup s, every silenceCd s): damage ×drownCoef to every god and
   *  silenceAll s of silence, unless a stun or silence breaks the charge. Gods that can break it save their skill for it (up to holdMax s). */
  silenceAll: 5,
  silenceWindup: 3,
  silenceCd: 12,
  drownCoef: 4,
  holdMax: 6,
  /** 替身 as the stage rule: while it taunts (decoyDur s, every 7 s, so always) it takes this share of damage */
  decoyTaken: 0.12,
  decoyDur: 8,
};

/** sims only: scale every monster's HP and attack (a power check at "x% more / less power" without touching the team) */
export const PROTO_TUNE = { enemyMul: 1 };

export const protoStage = (stage: number): boolean =>
  !isEndless(stage) && !isBossStage(stage) && PROTO.chapters.includes(chapterIndexOf(stage));

export type Need = "dot" | "interrupt" | "aoe";
/** the traits that can be a stage rule: its name on the card, what happens, and the kind of god that answers it */
export const RULES: Partial<Record<TraitId, { name: string; what: string; counter: string; need: Need; needName: string }>> = {
  thorns: { name: "荊棘反傷", what: "枯骨的樹皮只吃一半直接傷害，還反彈三成多回來。", counter: "帶會灼燒或下毒的神明：持續傷害不反彈，還多 3.5 倍。", need: "dot", needName: "會灼燒或下毒的神明" },
  silence: { name: "溺魂水咒", what: "溺水鬼會蓄力施咒：重創全隊，並讓全隊 5 秒放不了技能。", counter: "牠蓄力時用眩暈或沉默打斷。", need: "interrupt", needName: "主動技能會眩暈或沉默的神明" },
  decoy: { name: "替身挑釁", what: "替身一直挑釁，普通攻擊和單體技能都會被它吸走，打它幾乎沒有傷害。", counter: "帶會放全體技能、或無視挑釁直取後排的神明。", need: "aoe", needName: "會放全體技能或直取後排的神明" },
};

/** what kind of rule counter a god brings (from its active skill; dots from any of its skills) */
export function needsOf(heroId: string): Set<Need> {
  const h: any = heroById.get(heroId); const f = new Set<Need>();
  if (!h) return f;
  for (const k of ["active", "ultimate", "passive"] as const) {
    const sk = skillById.get(h[k]); if (!sk) continue;
    for (const e of (sk.effects ?? []) as any[]) {
      if (e.type === "dot") f.add("dot");
      if ((e.type === "stun" || e.type === "silence") && k === "active") f.add("interrupt");
      if (e.type === "damage" && (e.target === "enemy_all" || e.target === "enemy_back") && k === "active") f.add("aoe"); // hits past the decoy
    }
  }
  return f;
}
/** the gods in a team that answer the stage rule */
/** owned gods off the team that answer the rule, highest level first */
export const benchAnswerers = (s: { team: readonly (string | null)[]; heroes: Record<string, { level: number } | undefined> }, rule: TraitId): string[] => {
  const need = RULES[rule]?.need; if (!need) return [];
  return Object.keys(s.heroes).filter((id) => heroById.has(id) && !s.team.includes(id) && needsOf(id).has(need))
    .sort((a, z) => (s.heroes[z]!.level - s.heroes[a]!.level) || a.localeCompare(z));
};
/** the names of this stage's monsters that carry the rule trait */
export const ruleMonsters = (stage: number, rule: TraitId): string[] => {
  const out = new Set<string>();
  for (let w = 0; w < 3; w++) for (const id of waveOf(stage, w)) if (TRAIT_OF[id] === rule) out.add(enemyById.get(id)?.name ?? id);
  return [...out];
};
export const answerers = (team: readonly (string | null)[], rule: TraitId): string[] => { const need = RULES[rule]?.need; return need ? team.filter((id): id is string => !!id && needsOf(id).has(need)) : []; };

/** this stage's one rule: the rule trait with the most monsters in the stage (a tie goes by stage number) */
export function ruleOf(stage: number): TraitId | null {
  if (!protoStage(stage)) return null;
  const n = new Map<TraitId, number>();
  for (let w = 0; w < 3; w++) for (const id of waveOf(stage, w)) { const t = TRAIT_OF[id]; if (t && RULES[t]) n.set(t, (n.get(t) ?? 0) + 1); }
  if (!n.size) return null;
  const top = Math.max(...n.values());
  const ts = [...n.keys()].filter((t) => n.get(t) === top);
  return ts[stage % ts.length] as TraitId;
}
