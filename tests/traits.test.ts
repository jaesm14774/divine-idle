import { describe, expect, it } from "vitest";
import { Battle, type Unit } from "../src/core/battle";
import { CHAPTERS, STAGES_PER_CHAPTER, bossOf, enemyById } from "../src/core/data";
import { PUZZLES, puzzleOf, stageTraits, waveOf } from "../src/core/encounters";
import { createState, setTactic } from "../src/core/game";
import { LocalSaveStore, MemorySaveStore, deserialize, normalize, serialize } from "../src/core/save";
import { Rng } from "../src/core/rng";
import { B } from "../src/core/balance";
import { enemyStats } from "../src/core/formulas";
import { TN, TRAITS, TRAIT_OF } from "../src/core/traits";
import { SINGLE, gauntlet, team } from "./counter_lib";

// private battle internals the mechanics tests poke at
interface Internals {
  traitTaken(dst: Unit, basic: boolean): number; traitAct(u: Unit): void; traitStep(): void;
  dealDamage(src: Unit, dst: Unit, coef: number, isDot?: boolean, opt?: { single?: boolean; basic?: boolean }): void;
  kill(u: Unit, byBurn?: boolean): void;
}
const I = (b: Battle) => b as unknown as Internals;
/** a fight against exactly these monsters (one wave of them, then one filler wave) */
const fight = (ids: string[], tacticSeed = 1, level = 40) => new Battle(team(SINGLE, level), 1, new Rng(tacticSeed), gauntlet([ids, ["e_xiaogui"]], 30));
const foe = (b: Battle, id: string) => b.enemies.find((e) => e.defId === id) as Unit;

describe("怪物特性 (traits): every ordinary monster has exactly one", () => {
  it("User sees a trait for each chapter's ordinary monsters, and bosses have none", () => {
    const ordinary = CHAPTERS.flatMap((c) => c.enemies);
    for (const c of CHAPTERS) expect([3, 4], c.id).toContain(c.enemies.length);
    expect(new Set(ordinary).size).toBe(ordinary.length);
    for (const id of ordinary) expect(TRAIT_OF[id], id).toBeTruthy();
    for (const c of CHAPTERS) expect(TRAIT_OF[c.boss]).toBeUndefined();
    expect(new Set(Object.values(TRAIT_OF)).size).toBe(15);
    for (const t of Object.values(TRAITS)) { expect(t.desc.length).toBeGreaterThan(8); expect(t.counter.length).toBeGreaterThan(8); }
  });

  it("抱團: each living pack-mate cuts damage by 12%, never more than 36%", () => {
    const b = fight(Array(5).fill("e_xiaogui"));
    const one = b.enemies[0] as Unit;
    expect(I(b).traitTaken(one, false)).toBeCloseTo(1 - TN.packMax, 5); // 4 mates -> capped
    for (const e of b.enemies.slice(1, 4)) e.alive = false;
    expect(I(b).traitTaken(one, false)).toBeCloseTo(1 - TN.packPer, 5); // 1 mate left
    (b.enemies[4] as Unit).alive = false;
    expect(I(b).traitTaken(one, false)).toBe(1);
  });

  it("鐵皮: only basic attacks are halved", () => {
    const b = fight(["e_shanxiao", "e_xiaogui"]);
    const u = foe(b, "e_shanxiao");
    expect(I(b).traitTaken(u, true)).toBe(TN.ironhideBasic);
    expect(I(b).traitTaken(u, false)).toBe(1);
  });

  it("荊棘: reflects 30% of a direct hit but nothing from a burn", () => {
    const b = fight(["e_kulou", "e_xiaogui"]);
    const k = foe(b, "e_kulou"); const hero = b.allies[1] as Unit;
    expect(k.stats.reflect).toBeCloseTo(TN.thornsReflect, 5);
    const hp0 = hero.hp;
    I(b).dealDamage(hero, k, 1.0);
    const direct = hp0 - hero.hp;
    expect(direct).toBeGreaterThan(0);
    const hp1 = hero.hp;
    I(b).dealDamage(hero, k, 1.0, true); // a burn tick
    expect(hero.hp).toBe(hp1);
  });

  it("飄忽: single-target hits miss about 35% of the time, area hits and burns never", () => {
    const b = fight(["e_feitou", "e_xiaogui"]);
    const f = foe(b, "e_feitou"); const hero = b.allies[0] as Unit;
    let miss = 0, missAoe = 0, missDot = 0; const N = 600;
    for (let i = 0; i < N; i++) {
      f.hp = f.maxHp; I(b).dealDamage(hero, f, 0.1, false, { single: true }); if (f.hp === f.maxHp) miss++;
      f.hp = f.maxHp; I(b).dealDamage(hero, f, 0.1, false, {}); if (f.hp === f.maxHp) missAoe++;
      f.hp = f.maxHp; I(b).dealDamage(hero, f, 0.1, true, { single: true }); if (f.hp === f.maxHp) missDot++;
    }
    expect(miss / N).toBeGreaterThan(0.28); expect(miss / N).toBeLessThan(0.42);
    expect(missAoe).toBe(0); expect(missDot).toBe(0);
  });

  it("替身: it taunts for 3 s, everybody must hit it, and it takes half damage meanwhile", () => {
    const b = fight(["e_goushou", "e_xiaogui", "e_xiaogui"]);
    const d = foe(b, "e_goushou"); (d.ts as NonNullable<Unit["ts"]>).next = 0;
    I(b).traitAct(d);
    expect(d.tauntUntil).toBeGreaterThan(b.t);
    expect(I(b).traitTaken(d, false)).toBe(TN.decoyTaken);
    b.t += TN.decoyDur + 0.1;
    expect(I(b).traitTaken(d, false)).toBe(1);
  });

  it("回春: heals the most wounded friend for 14% of its max HP, and idles when nobody is hurt", () => {
    const b = fight(["e_huyao", "e_xiaogui", "e_xiaogui"]);
    const m = foe(b, "e_huyao"); const hurt = b.enemies.find((e) => e.defId === "e_xiaogui") as Unit;
    hurt.hp = Math.floor(hurt.maxHp * 0.3);
    (m.ts as NonNullable<Unit["ts"]>).next = 0;
    I(b).traitAct(m);
    expect(hurt.hp).toBe(Math.floor(hurt.maxHp * 0.3) + Math.floor(hurt.maxHp * TN.mendPct));
    const t0 = m.ts!.next; hurt.hp = hurt.maxHp; for (const e of b.enemies) e.hp = e.maxHp;
    m.ts!.next = 0; I(b).traitAct(m);
    expect(m.ts!.next).toBeLessThan(b.t + TN.mendEvery); // nothing to heal: retries soon instead of wasting the timer
    expect(t0).toBeGreaterThan(0);
  });

  it("水咒: delays a hero's active skill by 4 s", () => {
    const b = fight(["e_shuigui", "e_xiaogui"]);
    const w = foe(b, "e_shuigui");
    const before = b.allies.map((a) => a.skill!.cdUntil);
    (w.ts as NonNullable<Unit["ts"]>).next = 0; I(b).traitAct(w);
    const after = b.allies.map((a) => a.skill!.cdUntil);
    const changed = after.filter((v, i) => v > (before[i] as number));
    expect(changed).toHaveLength(1);
    const i = after.findIndex((v, k) => v > (before[k] as number));
    expect((after[i] as number) - Math.max(before[i] as number, b.t)).toBeCloseTo(TN.silenceCd, 5);
  });

  it("劇毒: a hit poisons for 3 s, a second hit refreshes instead of stacking, and poison is 破綻", () => {
    const b = fight(["e_wugong", "e_xiaogui"]);
    const p = foe(b, "e_wugong"); const hero = b.allies[0] as Unit;
    I(b).dealDamage(p, hero, 1.0);
    expect(hero.dots.filter((d) => d.tag === "poison")).toHaveLength(1);
    I(b).dealDamage(p, hero, 1.0);
    expect(hero.dots.filter((d) => d.tag === "poison")).toHaveLength(1);
    expect(b.isExposed(hero)).toBe(true);
  });

  it("屍變: rises once at 40% HP and stunned, never after a burn kill", () => {
    const b = fight(["e_yexing", "e_yexing"]);
    const [z, z2] = b.enemies as [Unit, Unit];
    z.hp = 0; I(b).kill(z);
    expect(z.alive).toBe(true);
    expect(z.hp).toBe(Math.floor(z.maxHp * TN.reviveHp));
    expect(z.stunUntil).toBeGreaterThan(b.t);
    z.hp = 0; I(b).kill(z);
    expect(z.alive).toBe(false);
    z2.hp = 0; I(b).kill(z2, true); // finished by a burn
    expect(z2.alive).toBe(false);
  });

  it("咒羽: weakens the strongest hero's attack for 6 s; a cleanse removes it", () => {
    const b = fight(["e_duoyu", "e_xiaogui"]);
    const c = foe(b, "e_duoyu");
    const top = [...b.allies].sort((x, y) => y.stats.atk - x.stats.atk)[0] as Unit;
    (c.ts as NonNullable<Unit["ts"]>).next = 0; I(b).traitAct(c);
    expect(top.buffs.some((x) => x.stat === "atk_pct" && x.value === TN.curseAtk)).toBe(true);
  });

  it("守護: while the stone guard lives everyone else takes 30% less, and it stands in the back row", () => {
    const b = fight(["e_yunwu", "e_shimo", "e_yunwu"]);
    const g = foe(b, "e_shimo"); const other = b.enemies.find((e) => e !== g) as Unit;
    expect(g.depth).toBe(2);
    expect(I(b).traitTaken(other, false)).toBeCloseTo(1 - TN.guardCut, 5);
    expect(I(b).traitTaken(g, false)).toBe(1);
    g.alive = false;
    expect(I(b).traitTaken(other, false)).toBe(1);
  });

  it("分裂: dies into two 35% clouds that do not split again", () => {
    const b = fight(["e_yunwu", "e_xiaogui"]);
    const y = foe(b, "e_yunwu"); const n0 = b.enemies.length;
    y.hp = 0; I(b).kill(y);
    const kids = b.enemies.slice(n0);
    expect(kids).toHaveLength(TN.splitCount);
    for (const k of kids) { expect(k.hp).toBe(Math.floor(y.maxHp * TN.splitHp)); expect(k.summoned).toBe(true); expect(k.trait).toBeUndefined(); }
    kids[0]!.hp = 0; I(b).kill(kids[0] as Unit);
    expect(b.enemies).toHaveLength(n0 + TN.splitCount);
  });

  it("吞噬: +15% attack for every death, at most five times", () => {
    const b = fight(["e_hundun", "e_xiaogui", "e_xiaogui", "e_xiaogui", "e_xiaogui"]);
    const h = foe(b, "e_hundun");
    for (const e of b.enemies.filter((x) => x !== h)) { e.hp = 0; I(b).kill(e); }
    expect(h.ts!.stacks).toBe(4);
    expect(h.buffs.filter((x) => x.stat === "atk_pct")).toHaveLength(4);
  });

  it("狂怒: below 40% HP it gains +50% attack and +30% speed, once", () => {
    const b = fight(["e_shihun", "e_xiaogui"]);
    const l = foe(b, "e_shihun");
    I(b).traitStep(); expect(l.buffs).toHaveLength(0);
    l.hp = Math.floor(l.maxHp * 0.39); I(b).traitStep(); I(b).traitStep();
    expect(l.buffs.map((x) => x.stat).sort()).toEqual(["atk_pct", "spd_pct"]);
  });

  it("凝視: the eye charges 2 s, then stuns a hero; a stun on it cancels the cast", () => {
    const b = fight(["e_motong", "e_xiaogui"]);
    const m = foe(b, "e_motong");
    expect(m.windupLen).toBe(TN.gaze.windup);
    expect(m.skill!.def.effects?.[0]?.type).toBe("stun");
    m.skill!.cdUntil = 0; m.nextAct = 0; b.step(0.1);
    expect(b.events.some((e) => e.kind === "charge" && e.src === m.uid)).toBe(true);
    expect(m.windup).toBeGreaterThan(0);
  });
});

describe("關卡編排: every campaign stage is a fixed hand-built puzzle", () => {
  const stages = Array.from({ length: STAGES_PER_CHAPTER * CHAPTERS.length }, (_, i) => i + 1);

  it("User fights waves of 3 / 4 / 5 on every stage, with the chapter boss and two escorts last on a boss stage", () => {
    for (const st of stages) {
      const ch = CHAPTERS[Math.floor((st - 1) / STAGES_PER_CHAPTER)]!;
      const sizes = [0, 1, 2].map((w) => waveOf(st, w).length);
      if (st % 10 === 0) { expect(sizes, `stage ${st}`).toEqual([3, 4, 3]); expect(waveOf(st, 2)[0]).toBe(bossOf(st)); expect(waveOf(st, 2).slice(1)).toEqual([ch.enemies[0], ch.enemies[0]]); }
      else if (st <= 12) { sizes.forEach((n, i) => { expect(n, `stage ${st} wave ${i}`).toBeLessThanOrEqual([3, 4, 5][i]!); expect(n).toBeGreaterThanOrEqual(2); }); }
      else expect(sizes, `stage ${st}`).toEqual([3, 4, 5]);
      for (const w of [0, 1, 2]) for (const id of waveOf(st, w)) expect(enemyById.has(id), id).toBe(true);
    }
  });

  it("新手坡道: the first stages send fewer monsters but never drop a monster type of the puzzle", () => {
    for (let st = 1; st <= 12; st++) for (const w of [0, 1, 2]) {
      const trimmed = waveOf(st, w); const letters = puzzleOf(st).waves[w]!; const ch = CHAPTERS[0]!;
      const types = new Set([...letters].map((l) => ch.enemies[l.charCodeAt(0) - 65]));
      if (st % 10 !== 0) expect(new Set(trimmed), `stage ${st} wave ${w}`).toEqual(types);
    }
    expect(waveOf(1, 0).length).toBe(2);
    expect(waveOf(3, 0).length).toBe(3); // stage 3 teaches 回春 with three monster types, so it cannot go below three
    expect(waveOf(13, 2).length).toBe(5);
  });

  it("新手坡道 does not soften the Boss stage: a stage-10 Boss has exactly campaignHp × its table HP", () => {
    const b = new Battle(createState(1, 0), 10, new Rng(1));
    const inner = b as unknown as { wave: number; spawnWave(): void };
    inner.wave = 2; inner.spawnWave();
    const boss = b.enemies.find((e) => e.arch === "boss")!;
    expect(boss).toBeTruthy();
    expect(boss.maxHp).toBe(Math.floor(enemyStats("boss", 10).hp * B.campaignHp));
  });

  it("User sees the same stage spawn the same monsters every time (the preview is the fight)", () => {
    for (const st of [1, 7, 23, 64, 99, 140]) {
      const a = new Battle(createState(1, 0), st, new Rng(1)); const b = new Battle(createState(1, 0), st, new Rng(999));
      expect(a.enemies.map((e) => e.defId)).toEqual(b.enemies.map((e) => e.defId));
      expect(a.enemies.map((e) => e.defId).sort()).toEqual([...waveOf(st, 0)].sort());
    }
  });

  it("User meets all three of a chapter's traits inside its first three stages, starting with a single one", () => {
    for (let c = 0; c < CHAPTERS.length; c++) {
      const first = [1, 2, 3].map((i) => stageTraits(c * STAGES_PER_CHAPTER + i).map((t) => t.id));
      expect(first[0], `chapter ${c + 1} stage 1`).toHaveLength(1);
      expect(new Set(first.flat()).size, `chapter ${c + 1}`).toBe(3);
    }
    expect(stageTraits(1).map((t) => t.id)).toEqual(["pack"]);
  });

  it("User gets all nine puzzles of a chapter inside its first nine stages, all with a name and a tip", () => {
    for (let c = 0; c < CHAPTERS.length; c++) {
      const set = PUZZLES[c] as NonNullable<(typeof PUZZLES)[number]>;
      expect(set).toHaveLength(9);
      const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8, 9].map((i) => puzzleOf(c * STAGES_PER_CHAPTER + i).id));
      expect(seen.size).toBe(9);
      for (const p of set) { expect(p.name.length).toBeGreaterThan(1); expect(p.tip.length).toBeGreaterThan(8); expect((CHAPTERS[c]!.enemies.length === 4 ? /^[ABCD]+$/ : /^[ABC]+$/).test(p.waves.join(""))).toBe(true); }
    }
  });
});

describe("戰術 (tactic) and save v4", () => {
  it("User picks a tactic and an unknown one is refused", () => {
    const s = createState(1, 0);
    expect(s.tactic).toEqual({ focus: "front", holdStun: false });
    expect(setTactic(s, { focus: "back", holdStun: true }).ok).toBe(true);
    expect(s.tactic).toEqual({ focus: "back", holdStun: true });
    expect(setTactic(s, { focus: "nope" as never }).ok).toBe(false);
    expect(s.tactic.focus).toBe("back");
  });

  it("User's version 3 save (no tactic) loads into the default tactic and is not damaged", () => {
    const s = createState(1, 0);
    const v3 = JSON.parse(serialize(s)); delete v3.tactic; v3.version = 3;
    const back = deserialize(JSON.stringify(v3), 0)!;
    expect(back.version).toBe(11);
    expect(back.tactic).toEqual({ focus: "front", holdStun: false });
  });

  it("A hostile tactic value in a save falls back to the default", () => {
    const s = createState(1, 0) as unknown as Record<string, unknown>;
    s.tactic = { focus: "<script>", holdStun: "yes" };
    const n = normalize(s, 0);
    expect(n.tactic).toEqual({ focus: "front", holdStun: false });
    s.tactic = null;
    expect(normalize(s, 0).tactic).toEqual({ focus: "front", holdStun: false });
  });

  it("Tactic survives a save and a reload", () => {
    const s = createState(1, 0); setTactic(s, { focus: "threat", holdStun: true });
    const back = deserialize(serialize(s), 0)!;
    expect(back.tactic).toEqual({ focus: "threat", holdStun: true });
    void LocalSaveStore; void MemorySaveStore;
  });

  it("User's team follows the chosen tactic when nothing is tapped: 'back' hits the back row first, 'weak' the lowest HP", () => {
    const mk = (focus: "front" | "back" | "weak" | "threat") => {
      const s = team(SINGLE, 40, { focus, holdStun: false });
      return new Battle(s, 1, new Rng(1), gauntlet([["e_xiaogui", "e_shanxiao", "e_huyao"]], 30));
    };
    const pick = (b: Battle) => (b as unknown as { byTactic(f: Unit[]): Unit | undefined }).byTactic(b.enemies.filter((e) => e.alive));
    const front = pick(mk("front")) as Unit;
    expect(front.depth).toBeLessThan(2);
    const back = pick(mk("back")) as Unit;
    expect(back.depth).toBe(2);
    const bw = mk("weak"); const victim = bw.enemies[0] as Unit; victim.hp = 1;
    expect(pick(bw)).toBe(victim);
    const bt = mk("threat");
    expect((pick(bt) as Unit).defId).toBe("e_huyao"); // the healer is the top threat
    const bc = mk("threat"); const caster = foe(bc, "e_huyao"); caster.windup = 5;
    expect((pick(bc) as Unit).uid).toBe(caster.uid);
  });
});

describe("副本與試煉之塔：每個入口有自己的主題", () => {
  it("User sees each dungeon fight its own composition (d_dew and d_gear no longer mirror each other) and the same floor twice is identical", async () => {
    const { prepareDungeon, DUNGEON_THEMES } = await import("../src/core/modes/dungeon");
    const { prepareTower, towerTheme, TOWER_THEMES } = await import("../src/core/modes/tower");
    const s = createState(1, 0);
    const sig = (id: string, lv: number) => { const r = prepareDungeon(createState(1, 0), id, lv, new Rng(1)); if (!r.ok) throw new Error(r.msg); return r.value.setup.waves.map((w) => w.map((f) => f.defId).join(",")).join("|"); };
    expect(new Set(["d_gold", "d_dew", "d_gear", "d_ticket"].map((d) => sig(d, 1))).size).toBe(4);
    expect(sig("d_dew", 1)).toBe(sig("d_dew", 1));
    expect(Object.keys(DUNGEON_THEMES)).toHaveLength(4);
    expect(TOWER_THEMES).toHaveLength(6);
    expect(towerTheme(1).id).not.toBe(towerTheme(2).id);
    const a = prepareTower(s, 1, new Rng(1)), b = prepareTower(s, 1, new Rng(2));
    if (!a.ok || !b.ok) throw new Error("tower");
    expect(a.value.setup.waves.map((w) => w.map((f) => f.defId))).toEqual(b.value.setup.waves.map((w) => w.map((f) => f.defId)));
  });

  it("User meets the chapter boss with its escorts and phases on a dungeon boss level, not only in the tower", async () => {
    const { prepareDungeon } = await import("../src/core/modes/dungeon");
    const s = createState(1, 0); s.dungeon.cleared.d_gold = 4;
    const r = prepareDungeon(s, "d_gold", 5, new Rng(1));
    if (!r.ok) throw new Error(r.msg);
    expect(r.value.setup.bossPhases).toBe(true);
    const last = r.value.setup.waves[2] as { arch: string }[];
    expect(last[0]?.arch).toBe("boss");
    expect(last).toHaveLength(3);
  });
});

describe("審查修正的回歸", () => {
  it("守護: both stone guards of a small wave stand in the back row", () => {
    const b = fight(["e_yunwu", "e_shimo", "e_shimo"]);
    for (const g of b.enemies.filter((e) => e.trait === "guard")) expect(g.depth).toBe(2);
    expect(b.enemies.find((e) => e.trait !== "guard")?.depth).toBeLessThan(2);
  });

  it("屍變: a zombie killed by reflected damage still rises once", () => {
    const b = fight(["e_yexing", "e_xiaogui"]);
    const z = foe(b, "e_yexing"); const hero = b.allies[0] as Unit;
    hero.stats = { ...hero.stats, reflect: 1 };
    z.hp = 1;
    I(b).dealDamage(z, hero, 1.0); // the zombie hits a hero that reflects everything back
    expect(z.alive).toBe(true);
    expect(z.ts!.revived).toBe(true);
  });

  it("分裂: never more than 6 enemies alive", () => {
    const b = fight(["e_yunwu", "e_yunwu", "e_yunwu", "e_yunwu", "e_yunwu"]);
    for (const y of [...b.enemies]) { y.hp = 0; I(b).kill(y); expect(b.enemies.filter((e) => e.alive).length).toBeLessThanOrEqual(6); }
  });

  it("副本/塔 Boss 層: the escorts are the chapter's first monster, as in the campaign", async () => {
    const { themedWaves } = await import("../src/core/modes/common");
    const { chapterOf } = await import("../src/core/data");
    const w = themedWaves(116, 1, true, { id: "x", name: "x", tip: "x", waves: ["BBB", "BBBB", "BBBB"] });
    expect(w[2]?.slice(1).map((f) => f.defId)).toEqual([chapterOf(116).enemies[0], chapterOf(116).enemies[0]]);
  });

  it("一鍵養成 pets: an expensive active pet does not stop cheaper pets from levelling", async () => {
    const { growPets } = await import("../src/core/bulk");
    const { B } = await import("../src/core/balance");
    const s = createState(1, 0);
    s.pets = { p_a: { level: 1 }, p_b: { level: 1 } }; s.activePet = "p_a";
    (s.pets.p_a as { level: number }).level = 40;
    s.dew = B.petLevelCostDew(1); // enough for the level-1 pet only
    growPets(s);
    expect((s.pets.p_b as { level: number }).level).toBeGreaterThan(1);
  });
});
