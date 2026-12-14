// 戰報 — a short summary of one finished fight, built from the battle's own event list.
// Players of idle games keep asking "why did I lose?" and "who actually does the damage?"; the event log already holds the
// answer, this module only adds it up. Pure and deterministic: it reads a Battle and never changes it.
import type { Battle, BEvent, Unit } from "./battle";
import { BEATS } from "./balance";
import { FACTION_NAME } from "./codex";
import { stageFactions } from "./encounters";

export interface HeroLine {
  uid: number; defId: string; name: string;
  /** damage this hero dealt to enemies (before shields), burns included */
  dealt: number;
  /** damage this hero took (before its own shields) */
  taken: number;
  /** healing it gave (overheal is not counted) and shields it put on allies */
  heal: number; shield: number;
  alive: boolean;
  /** share of the team's damage, 0..1 */
  share: number;
}

export interface BattleReport {
  result: "win" | "lose" | "ongoing";
  /** seconds the fight lasted */
  time: number;
  /** waves reached (1-based) out of the total */
  wave: number; waves: number;
  /** what was left of the current wave when the fight ended, as a fraction of its total max HP (0 on a win) */
  foeHpLeft: number;
  heroes: HeroLine[];
  /** the hero with the most damage, or null */
  mvp: string | null;
  /** short plain-language observations for a lost fight (empty on a win) */
  notes: string[];
}

const DMG = new Set<BEvent["kind"]>(["hit", "crit", "dot"]);

export function battleReport(b: Battle): BattleReport {
  const lines = new Map<number, HeroLine>();
  for (const u of b.allies) {
    lines.set(u.uid, { uid: u.uid, defId: u.defId, name: u.name, dealt: 0, taken: 0, heal: 0, shield: 0, alive: u.alive, share: 0 });
  }
  for (const e of b.events) {
    const amt = Math.max(0, e.amt ?? 0);
    if (!amt) continue;
    if (DMG.has(e.kind)) {
      const src = e.src !== undefined ? lines.get(e.src) : undefined;
      const dst = e.dst !== undefined ? lines.get(e.dst) : undefined;
      if (src && !dst) src.dealt += amt; // a hero hitting an enemy (self-damage and friendly reflect are not "dealt")
      if (dst) dst.taken += amt;
    } else if (e.kind === "heal") {
      const src = e.src !== undefined ? lines.get(e.src) : undefined;
      if (src && e.dst !== undefined && lines.has(e.dst)) src.heal += amt;
    } else if (e.kind === "shield") {
      const src = e.src !== undefined ? lines.get(e.src) : undefined;
      if (src && e.dst !== undefined && lines.has(e.dst)) src.shield += amt;
    }
  }
  const heroes = [...lines.values()];
  const total = heroes.reduce((a, h) => a + h.dealt, 0);
  for (const h of heroes) h.share = total > 0 ? h.dealt / total : 0;
  heroes.sort((a, z) => z.dealt - a.dealt);
  const foes = b.enemies.filter((u: Unit) => !u.summoned);
  const maxHp = foes.reduce((a, u) => a + u.maxHp, 0);
  const hpLeft = foes.reduce((a, u) => a + (u.alive ? Math.max(0, u.hp) : 0), 0);
  const foeHpLeft = b.result === "win" || maxHp <= 0 ? 0 : hpLeft / maxHp;
  const rep: BattleReport = {
    result: b.result, time: Math.round(b.t), wave: Math.min(b.waves, b.wave + 1), waves: b.waves,
    foeHpLeft, heroes, mvp: heroes[0] && heroes[0].dealt > 0 ? heroes[0].name : null, notes: [],
  };
  if (b.result === "lose") rep.notes = lossNotes(b, rep);
  return rep;
}

/** a few plain observations a player can act on; ordered from most to least useful */
function lossNotes(b: Battle, r: BattleReport): string[] {
  const out: string[] = [];
  if (r.wave === 1 && r.foeHpLeft > 0.7 && b.t < b.limit / 3) out.push("第一波就被打垮，這關明顯超出目前的實力：先回去刷關存靈石，用「一鍵養成」升級後再挑戰。");
  else if (b.t >= b.limit - 0.05) out.push(`時間到才輸：火力不夠，停在第 ${r.wave}/${r.waves} 波，這波敵人還剩 ${Math.round(r.foeHpLeft * 100)}% 血。優先升級輸出最高的神明，或換上範圍技能。`);
  else if (r.wave === r.waves && r.foeHpLeft < 0.2) out.push(`差一點：最後一波敵人只剩 ${Math.round(r.foeHpLeft * 100)}% 血，再升幾級或換個戰術通常就能過。`);
  const sustain = r.heroes.reduce((a, h) => a + h.heal + h.shield, 0);
  const taken = r.heroes.reduce((a, h) => a + h.taken, 0);
  if (taken > 0 && sustain < taken * 0.1) {
    // with a support already fielded, "add a support" is wrong advice (live run: 幽泉引魂使 in the team, note still said it)
    const sup = b.allies.find((u) => u.role === "support");
    const pct = Math.round((sustain / taken) * 100);
    out.push(sup
      ? `治療和護盾${pct < 1 ? "幾乎沒補到血" : `只補回受到傷害的 ${pct}%`}，${sup.name} 一個人跟不上：升級祂，或換上能補全隊、上護盾的輔助。`
      : "隊伍幾乎沒有治療或護盾，硬吃傷害撐不久：試著放一位輔助上場。");
  }
  const top = r.heroes[0];
  if (top && top.share >= 0.6 && r.heroes.length > 2) {
    // the stage card can say this god is outmatched by the monsters' faction: the two notes used to read as opposite advice
    // (round 20 live: 「資源先給通天」 next to 「通天 吃虧：可換成其他陣營」)
    const u = b.allies.find((x) => x.name === top.name);
    const campaign = !(b as unknown as { setup?: unknown }).setup;
    const foe = campaign && u ? stageFactions(b.stage).find((f) => f.n >= 2 && BEATS[f.faction] === u.faction) : undefined;
    out.push(foe
      ? `${top.name} 一人打了 ${Math.round(top.share * 100)}% 的傷害，但這關的${FACTION_NAME[foe.faction]}妖物剋祂：換上剋${FACTION_NAME[foe.faction]}的神明分擔輸出，通常比只練祂快。`
      : `${top.name} 一人打了 ${Math.round(top.share * 100)}% 的傷害，養成資源先給祂最划算。`);
  }
  const firstDown = r.heroes.filter((h) => !h.alive).sort((a, z) => z.taken - a.taken)[0];
  if (firstDown && firstDown.taken > taken * 0.4) out.push(`${firstDown.name} 承受了大部分傷害後倒下：補強祂的生命或防禦，或換一位坦克。`);
  return out.slice(0, 3);
}
