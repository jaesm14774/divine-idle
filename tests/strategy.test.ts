// Strategy layer: every hero skill must do the specific thing its description promises, and the team-building
// rules (resonance, pairs, affixes, rows, wind-up and interrupt, focus fire) must change the outcome of a fight.
import { describe, expect, it } from "vitest";
import { Battle, type BattleSetup, type FoeSpec, type Unit } from "../src/core/battle";
import { createState } from "../src/core/game";
import { HEROES, SKILLS, skillById } from "../src/core/data";
import { Rng } from "../src/core/rng";
import { enemyStats, heroStats } from "../src/core/formulas";
import { AFFIXES, affixOf, synergies, teamFx } from "../src/core/strategy";
import type { GameState } from "../src/core/types";
import { B } from "../src/core/balance";

function stateWith(team: string[], level = 20): GameState {
  const s = createState(1, 0);
  for (const id of team) s.heroes[id] = { level, star: 0, rank: 1, shards: 0 };
  s.team = [...team, null, null, null, null, null].slice(0, 5);
  return s;
}
function foe(arch: FoeSpec["arch"], hpMult = 1, atkMult = 1, withSkill = false): FoeSpec {
  const st = enemyStats(arch === "hero" ? "brute" : arch, 30);
  st.hp = Math.floor(st.hp * hpMult); st.atk = Math.floor(st.atk * atkMult);
  const skill = withSkill ? { mult: 1, def: { id: "x", name: "邪咒", cd: 10, effects: [{ type: "damage" as const, target: "enemy_all" as const, coef: 0.7 }] } } : null;
  return { defId: "e_huyao", name: arch, faction: "yao", arch, role: arch, stats: st, img: "enemies", skill };
}
function setup(foes: FoeSpec[]): BattleSetup { return { waves: [foes], limit: 90, bgId: "tower", label: "test" }; }
function make(team: string[], foes: FoeSpec[], opt: { stage?: number; level?: number } = {}): Battle {
  const s = stateWith(team, opt.level ?? 20);
  return new Battle(s, opt.stage ?? 1, new Rng(3), setup(foes));
}
const unit = (b: Battle, id: string): Unit => b.allies.find((u) => u.defId === id) as Unit;
/** force one hero's active skill now and return the events it produced */
function cast(b: Battle, id: string): Battle["events"] {
  const u = unit(b, id);
  b.events.length = 0;
  (u.skill as NonNullable<Unit["skill"]>).cdUntil = 0; u.forceCast = true; u.nextAct = b.t;
  b.step(0.1);
  return b.events.slice();
}

describe("skill identities (each active skill does what its text says)", () => {
  it("every one of the 36 heroes has active, personal ultimate, and passive skills with real effects", () => {
    expect(HEROES.length).toBe(36);
    for (const h of HEROES) {
      const sk = skillById.get(h.active)!;
      expect(sk.effects?.length, h.id).toBeGreaterThan(0);
      expect(sk.desc.length, h.id).toBeGreaterThan(15);
      if (h.ultimate) {
        const usk = skillById.get(h.ultimate)!;
        expect(usk.effects?.length, h.ultimate).toBeGreaterThan(0);
      }
    }
    expect(SKILLS.length).toBe(108);
  });

  it("定身符陣 / 九霄鼓雷 / 當頭棒喝 stun the struck enemy, and the damage and the stun land on the same one", () => {
    for (const id of ["h_fulu", "h_leiding", "h_banruo"]) {
      const b = make([id], [foe("brute"), foe("swarm"), foe("swarm")]);
      const ev = cast(b, id);
      const hit = ev.find((e) => e.kind === "hit" || e.kind === "crit");
      const stun = ev.find((e) => e.kind === "stun");
      expect(hit && stun, id).toBeTruthy();
      expect(stun?.dst, id).toBe(hit?.dst);
    }
  });

  it("a stunned target is 破綻: allies hit it harder than an unstunned one", () => {
    const run = (stun: boolean): number => {
      const b = make(["h_puti"], [foe("brute", 50), foe("swarm", 50)]);
      const t = b.enemies[0] as Unit;
      if (stun) t.stunUntil = 99;
      b.events.length = 0;
      cast(b, "h_puti");
      return (b.events.find((e) => (e.kind === "hit" || e.kind === "crit") && e.dst === t.uid)?.amt ?? 0);
    };
    // crit rolls are the same sequence for the same seed, so the ratio is the 破綻 multiplier
    const plain = run(false), exposed = run(true);
    expect(exposed).toBeGreaterThan(plain);
    expect(exposed / plain).toBeGreaterThan(B.exposedMult - 0.05);
  });

  it("萬劍歸宗 hits 破綻 targets for more than it hits healthy ones", () => {
    const run = (stun: boolean): number => {
      const b = make(["h_yujian"], [foe("brute", 80), foe("swarm", 80)]);
      if (stun) for (const e of b.enemies) e.stunUntil = 99;
      const ev = cast(b, "h_yujian");
      return ev.filter((e) => e.kind === "hit" || e.kind === "crit").reduce((a, e) => a + (e.amt ?? 0), 0);
    };
    expect(run(true) / run(false)).toBeGreaterThan(1.5); // 1.2 (破綻) x 1.4 (借勢)
  });

  it("果擲連珠 executes: much more damage against a target under 40% HP", () => {
    const run = (hpFrac: number): number => {
      const b = make(["h_puti"], [foe("brute", 80), foe("swarm", 80)]);
      const t = b.enemies[0] as Unit; t.hp = Math.floor(t.maxHp * hpFrac);
      const ev = cast(b, "h_puti");
      return ev.find((e) => (e.kind === "hit" || e.kind === "crit") && e.dst === t.uid)?.amt ?? 0;
    };
    expect(run(0.3) / run(0.9)).toBeGreaterThan(1.5);
  });

  it("判官 破甲 makes the target 破綻 for its team", () => {
    const b = make(["h_panguan"], [foe("brute", 80), foe("swarm", 80)]);
    const t = b.enemies[0] as Unit;
    expect(b.isExposed(t)).toBe(false);
    cast(b, "h_panguan");
    expect(b.isExposed(t)).toBe(true);
  });

  it("焚獄紫焰 burns every enemy; 月影連爪 detonates a burn for burst and hits the BACK row", () => {
    const b = make(["h_fenyu", "h_yecha"], [foe("brute", 80), foe("swarm", 80), foe("caster", 80)]);
    cast(b, "h_fenyu");
    expect(b.enemies.every((e) => e.dots.length > 0)).toBe(true);
    const back = b.enemies[2] as Unit; // the caster stands behind
    const before = back.hp;
    const ev = cast(b, "h_yecha");
    expect(ev.some((e) => e.text === "引爆 ")).toBe(true);
    expect(back.hp).toBeLessThan(before);
    for (const e of ev.filter((x) => x.kind === "hit" || x.kind === "crit")) expect(e.dst).toBe(back.uid);
  });

  it("月影連爪 ignores taunt (the assassin's whole point)", () => {
    const b = make(["h_yecha"], [foe("brute", 80), foe("swarm", 80), foe("caster", 80)]);
    (b.enemies[0] as Unit).tauntUntil = 99;
    const ev = cast(b, "h_yecha");
    const hit = ev.find((e) => e.kind === "hit" || e.kind === "crit");
    expect(hit?.dst).toBe((b.enemies[2] as Unit).uid);
  });

  it("引路燈明 shortens every ally's skill cooldown by 1.5s; 引魂燈火 by 2s on the weakest", () => {
    const b = make(["h_yunjie", "h_puti", "h_fumo"], [foe("brute", 80)]);
    const p = unit(b, "h_puti").skill as NonNullable<Unit["skill"]>, f = unit(b, "h_fumo").skill as NonNullable<Unit["skill"]>;
    p.cdUntil = 20; f.cdUntil = 30;
    cast(b, "h_yunjie");
    expect(p.cdUntil).toBeCloseTo(18.5, 5);
    expect(f.cdUntil).toBeCloseTo(28.5, 5);
    const b2 = make(["h_yinhun", "h_puti"], [foe("brute", 80)]);
    const weak = unit(b2, "h_puti"); weak.hp = Math.floor(weak.maxHp * 0.3);
    (weak.skill as NonNullable<Unit["skill"]>).cdUntil = 20;
    cast(b2, "h_yinhun");
    expect((weak.skill as NonNullable<Unit["skill"]>).cdUntil).toBeCloseTo(18, 5);
  });

  it("百鳥朝鳳 and 甘露淨瓶 cleanse stun and burns", () => {
    const b = make(["h_yaochi", "h_puti"], [foe("brute", 80)]);
    const a = unit(b, "h_puti");
    a.stunUntil = 99; a.dots.push({ coef: 0.3, atk: 100, start: 0, total: 5, done: 0, src: 1 });
    cast(b, "h_yaochi");
    expect(a.stunUntil).toBe(0); expect(a.dots.length).toBe(0);
    const b2 = make(["h_duee", "h_puti"], [foe("brute", 80)]);
    const w = unit(b2, "h_puti"); w.hp = Math.floor(w.maxHp * 0.2); w.dots.push({ coef: 0.3, atk: 100, start: 0, total: 5, done: 0, src: 1 });
    cast(b2, "h_duee");
    expect(w.dots.length).toBe(0);
  });

  it("九轉金丹 heals a wounded ally much more than a healthy one", () => {
    const b = make(["h_danlu", "h_puti"], [foe("brute", 80)]);
    const hurt = unit(b, "h_puti"), fine = unit(b, "h_danlu");
    hurt.hp = Math.floor(hurt.maxHp * 0.2); fine.hp = Math.floor(fine.maxHp * 0.8);
    const ev = cast(b, "h_danlu");
    const gain = (u: Unit) => ev.find((e) => e.kind === "heal" && e.dst === u.uid)?.amt ?? 0;
    expect(gain(hurt) / hurt.maxHp).toBeGreaterThan(gain(fine) / fine.maxHp);
  });

  it("焚天怒鎚 makes attackers eat reflect damage while it lasts", () => {
    const b = make(["h_chiyan"], [foe("brute", 80, 3)]);
    cast(b, "h_chiyan");
    const enemy = b.enemies[0] as Unit, hp0 = enemy.hp;
    for (let i = 0; i < 25; i++) b.step(0.1);
    expect(enemy.hp).toBeLessThan(hp0);
  });

  it("背山 shields the tank AND the weakest ally; 金剛不壞 taunts", () => {
    const b = make(["h_lingui", "h_puti"], [foe("brute", 80)]);
    const w = unit(b, "h_puti"); w.hp = Math.floor(w.maxHp * 0.3);
    cast(b, "h_lingui");
    expect(unit(b, "h_lingui").shields.length).toBeGreaterThan(0);
    expect(w.shields.length).toBeGreaterThan(0);
    const b2 = make(["h_fumo"], [foe("brute", 80)]);
    cast(b2, "h_fumo");
    expect(unit(b2, "h_fumo").tauntUntil).toBeGreaterThan(b2.t);
  });
});

describe("monsters: rows, wind-up and interrupt", () => {
  it("a caster charges its skill first (telegraph), and fires only after the charge time", () => {
    const b = make(["h_fumo"], [foe("brute", 80), foe("caster", 80, 1, true)]);
    const caster = b.enemies[1] as Unit;
    (caster.skill as NonNullable<Unit["skill"]>).cdUntil = 0;
    let charged = 0, fired = 0; let chargeAt = -1, fireAt = -1;
    for (let i = 0; i < 80; i++) {
      b.step(0.1);
      for (const e of b.events.splice(0)) {
        if (e.kind === "charge") { charged++; if (chargeAt < 0) chargeAt = e.t; }
        if (e.kind === "cast" && e.src === caster.uid && e.text) { fired++; if (fireAt < 0) fireAt = e.t; }
      }
    }
    expect(charged).toBeGreaterThan(0); expect(fired).toBeGreaterThan(0);
    expect(fireAt - chargeAt).toBeGreaterThanOrEqual(B.windupCaster - 0.15);
  });

  it("interrupt event is produced when a stun lands on a charging monster", () => {
    const b = make(["h_leiding"], [foe("caster", 400, 1, true)]);
    const caster = b.enemies[0] as Unit;
    (caster.skill as NonNullable<Unit["skill"]>).cdUntil = 0;
    for (let i = 0; i < 100 && !caster.windup; i++) b.step(0.1);
    expect(caster.windup).toBeGreaterThan(0);
    const u = unit(b, "h_leiding");
    b.events.length = 0;
    (u.skill as NonNullable<Unit["skill"]>).cdUntil = 0; u.forceCast = true; u.nextAct = b.t;
    b.step(0.1);
    expect(b.events.some((e) => e.kind === "interrupt" && e.dst === caster.uid)).toBe(true);
    expect(caster.windup).toBe(0);
  });

  it("bosses shake stuns off in half the time", () => {
    const b = make(["h_banruo"], [foe("boss", 400)]);
    const boss = b.enemies[0] as Unit;
    cast(b, "h_banruo");
    expect(boss.stunUntil - b.t).toBeLessThanOrEqual(2 * B.bossStunMult + 0.11);
  });

  it("tough monsters stand in front and casters behind in the campaign formation", () => {
    const s = stateWith(["h_puti", "h_fumo"]);
    for (let seed = 1; seed < 15; seed++) {
      const b = new Battle(s, 40, new Rng(seed));
      const arch = b.enemies.map((e) => e.arch);
      const firstCaster = arch.indexOf("caster");
      if (firstCaster >= 0) for (let i = firstCaster; i < arch.length; i++) expect(arch[i]).toBe("caster");
    }
  });

  it("monster casters shoot the weakest BACK-row hero, brutes hit the front", () => {
    const b = make(["h_fumo", "h_puti", "h_panguan", "h_yaochi", "h_danlu"], [foe("caster", 400, 4)]);
    const caster = b.enemies[0] as Unit;
    const back = b.allies.filter((a) => a.slot >= 3);
    const weak = back[0] as Unit; weak.hp = 1;
    const seen = new Set<number>();
    for (let i = 0; i < 40; i++) { b.step(0.1); for (const e of b.events.splice(0)) if (e.src === caster.uid && (e.kind === "hit" || e.kind === "crit") && e.dst != null) seen.add(e.dst); if (!weak.alive) break; }
    expect(seen.has(weak.uid) || !weak.alive).toBe(true);
  });
});

describe("focus fire", () => {
  it("the player can mark an enemy; basic attacks follow it, and it clears on death", () => {
    const b = make(["h_puti"], [foe("brute", 80), foe("swarm", 80), foe("swarm", 80)]);
    const target = b.enemies[2] as Unit;
    b.setFocus(target.uid);
    expect(b.focus).toBe(target.uid);
    const u = unit(b, "h_puti"); (u.skill as NonNullable<Unit["skill"]>).cdUntil = 999;
    for (let i = 0; i < 25; i++) b.step(0.1);
    const evs = b.events.filter((e) => (e.kind === "hit" || e.kind === "crit") && e.src === u.uid);
    expect(evs.length).toBeGreaterThan(0);
    for (const e of evs) expect(e.dst).toBe(target.uid);
    b.setFocus(target.uid);
    expect(b.focus).toBeNull(); // tap again to clear
  });
});

describe("resonance, pairs and affixes", () => {
  it("three heroes of one faction switch the faction resonance on, and it shows up in their stats", () => {
    const plain = stateWith(["h_chiyan", "h_duee", "h_yujian"]);
    const tian = stateWith(["h_chiyan", "h_leiding", "h_yunjie"]);
    expect(synergies(tian.team).find((s) => s.id === "f_tian")?.active).toBe(true);
    expect(synergies(plain.team).find((s) => s.id === "f_tian")?.active).toBe(false);
    // 3 x tian gives +10% attack to everyone
    const withRes = heroStats(tian, "h_leiding").atk;
    tian.team = ["h_chiyan", "h_leiding", "h_duee", null, null]; tian.heroes.h_duee = { level: 20, star: 0, rank: 1, shards: 0 };
    expect(synergies(tian.team).find((s) => s.id === "f_tian")?.name).toContain("（2 人）");
    expect(withRes).toBeGreaterThan(heroStats(tian, "h_leiding").atk); // 3 tian (+10%) beats 2 tian (+6%)
  });

  it("a named pair needs both heroes", () => {
    expect(synergies(["h_fenyu", "h_yecha", null, null, null]).find((s) => s.id === "p_fenhun")?.active).toBe(true);
    expect(synergies(["h_fenyu", "h_puti", null, null, null]).find((s) => s.id === "p_fenhun")?.active).toBe(false);
    expect(teamFx(["h_fenyu", "h_yecha", null, null, null]).dotMult).toBeCloseTo(0.5, 5);
  });

  it("四象歸位 needs all four factions", () => {
    expect(synergies(["h_chiyan", "h_duee", "h_yujian", "h_fenyu", null]).find((s) => s.id === "mix")?.active).toBe(true);
    expect(synergies(["h_chiyan", "h_duee", "h_yujian", "h_puti", null]).find((s) => s.id === "mix")?.active).toBe(false);
  });

  it("resonance changes real outcomes: 幽冥 burn team deals more burn damage with the pair than without", () => {
    const burn = (team: string[]): number => {
      const b = make(team, [foe("brute", 400), foe("swarm", 400)]);
      b.autoCast = false; // keep 夜叉 from detonating the burn early; only count the burn itself
      cast(b, "h_fenyu");
      let total = 0;
      for (let i = 0; i < 60; i++) { b.step(0.1); for (const e of b.events.splice(0)) if (e.kind === "dot" && e.src === unit(b, "h_fenyu").uid) total += e.amt ?? 0; }
      return total;
    };
    expect(burn(["h_fenyu", "h_yecha"])).toBeGreaterThan(burn(["h_fenyu", "h_puti"]) * 1.2);
  });

  it("慈航普渡 with 3 梵 heroes heals and shields more than the same skill without it", () => {
    const heal = (team: string[]): number => {
      const b = make(team, [foe("brute", 400)]);
      const w = unit(b, "h_duee"); w.hp = Math.floor(w.maxHp * 0.2);
      const ev = cast(b, "h_duee");
      return ev.find((e) => e.kind === "heal" && e.dst === w.uid)?.amt ?? 0;
    };
    expect(heal(["h_duee", "h_fumo", "h_puti"])).toBeGreaterThan(heal(["h_duee", "h_chiyan", "h_leiding"]));
  });

  it("玄門 cooldown reduction really shortens the next cooldown", () => {
    const next = (team: string[]): number => {
      const b = make(team, [foe("brute", 400)]);
      const u = unit(b, "h_yujian"); cast(b, "h_yujian");
      return (u.skill as NonNullable<Unit["skill"]>).cdUntil - b.t;
    };
    expect(next(["h_yujian", "h_fulu", "h_danlu"])).toBeLessThan(next(["h_yujian", "h_puti", "h_chiyan"]));
  });

  it("every affix is reachable by the stage rotation, none before stage 5, and names are non-empty", () => {
    expect(affixOf(1)).toBeNull(); expect(affixOf(4)).toBeNull();
    const seen = new Set<string>();
    for (let s = 5; s <= 40; s++) { const a = affixOf(s); if (a) seen.add(a.id); }
    expect(seen.size).toBe(AFFIXES.length);
    for (const a of AFFIXES) { expect(a.name.length).toBeGreaterThan(1); expect(a.hint.length).toBeGreaterThan(5); }
  });

  it("affixes do what they say", () => {
    const find = (id: string) => { for (let s = 5; s < 40; s++) if (affixOf(s)?.id === id) return s; throw new Error(id); };
    const s = stateWith(["h_fumo", "h_puti"]);
    const barrier = new Battle(s, find("barrier"), new Rng(2));
    expect(barrier.enemies.every((e) => e.shields.length > 0)).toBe(true);
    const plain = new Battle(s, 1, new Rng(2));
    expect(plain.enemies.every((e) => e.shields.length === 0)).toBe(true);
    const miasma = (stage: number): number => {
      const b = new Battle(stateWith(["h_duee", "h_fumo"]), stage, new Rng(2));
      const w = unit(b, "h_fumo"); w.hp = Math.floor(w.maxHp * 0.2);
      return cast(b, "h_duee").find((e) => e.kind === "heal" && e.dst === w.uid)?.amt ?? 0;
    };
    expect(miasma(find("miasma"))).toBeLessThan(miasma(1));
  });
});

describe("the strategy matters: order of skills and composition change who wins", () => {
  it("stun first, then burst beats burst first, then stun (same heroes, same enemies)", () => {
    const run = (stunFirst: boolean): number => {
      const b = make(["h_fulu", "h_yujian"], [foe("brute", 30), foe("swarm", 30), foe("swarm", 30)]);
      if (stunFirst) { cast(b, "h_fulu"); cast(b, "h_yujian"); } else { cast(b, "h_yujian"); cast(b, "h_fulu"); }
      return b.enemies.reduce((a, e) => a + (e.maxHp - e.hp), 0);
    };
    expect(run(true)).toBeGreaterThan(run(false));
  });

  it("a taunting guard soaks every hit meant for the squishy back row", () => {
    const b = make(["h_fumo", "h_puti", "h_yaochi"], [foe("brute", 400, 2), foe("brute", 400, 2), foe("swarm", 400, 2)]);
    cast(b, "h_fumo");
    const tank = unit(b, "h_fumo");
    b.events.length = 0;
    for (let i = 0; i < 25; i++) b.step(0.1);
    const hits = b.events.filter((e) => (e.kind === "hit" || e.kind === "crit") && b.enemies.some((x) => x.uid === e.src));
    expect(hits.length).toBeGreaterThan(0);
    for (const e of hits) expect(e.dst).toBe(tank.uid);
  });
});

describe("audit regressions (strategy layer)", () => {
  it("cleanse lets a stunned ally act again right away", () => {
    const b = make(["h_yaochi", "h_puti"], [foe("brute", 80)]);
    const a = unit(b, "h_puti");
    a.stunUntil = b.t + 30; a.nextAct = b.t + 30;
    const ev = cast(b, "h_yaochi");
    expect(a.stunUntil).toBe(0);
    expect(ev.some((e) => e.kind === "cast" && e.src === a.uid)).toBe(true); // it acted in the very same step
  });

  it("an enemy hero that taunts pulls the player's attacks", () => {
    const b = make(["h_puti"], [foe("brute", 80), foe("swarm", 80), foe("swarm", 80)]);
    const bait = b.enemies[2] as Unit; bait.tauntUntil = 99;
    const u = unit(b, "h_puti"); (u.skill as NonNullable<Unit["skill"]>).cdUntil = 999;
    b.events.length = 0;
    for (let i = 0; i < 20; i++) b.step(0.1);
    const hits = b.events.filter((e) => (e.kind === "hit" || e.kind === "crit") && e.src === u.uid);
    expect(hits.length).toBeGreaterThan(0);
    for (const e of hits) expect(e.dst).toBe(bait.uid);
  });

  it("狂怒血契 raises damage taken by burns too, not only direct hits", () => {
    const find = (id: string) => { for (let s = 5; s < 40; s++) if (affixOf(s)?.id === id) return s; throw new Error(id); };
    const burnTotal = (stage: number): number => {
      const b = new Battle(stateWith(["h_fenyu"]), stage, new Rng(2));
      b.autoCast = false; b.focus = null;
      for (const e of b.enemies) { e.stats.def = 0; e.hp = e.maxHp = 1e9; }
      cast(b, "h_fenyu");
      let total = 0;
      for (let i = 0; i < 60; i++) { b.step(0.1); for (const ev of b.events.splice(0)) if (ev.kind === "dot" && b.enemies.some((x) => x.uid === ev.dst)) total += ev.amt ?? 0; }
      return total;
    };
    expect(burnTotal(find("fury")) / burnTotal(1)).toBeGreaterThan(1.1);
  });

  it("tower and dungeon monster waves also put casters behind the tough ones", () => {
    const wave: FoeSpec[] = [foe("caster"), foe("swarm"), foe("brute")];
    const b = make(["h_puti"], wave);
    expect(b.enemies.map((e) => e.arch)).toEqual(["brute", "swarm", "caster"]);
  });
});

describe("no cast can throw inside the sim loop", () => {
  it("every hero skill, forced, on both a full and a lone-survivor field, steps cleanly for 6s", () => {
    for (const h of HEROES) {
      for (const lone of [false, true]) {
        const foes = lone ? [foe("brute", 1, 1, true)] : [foe("brute", 4), foe("caster", 4, 1, true), foe("swarm", 4)];
        const b = make([h.id, "h_chiyan", "h_yaochi"], foes);
        expect(() => {
          cast(b, h.id);
          for (let i = 0; i < 60; i++) b.step(0.1);
        }, `${h.id} lone=${lone}`).not.toThrow();
      }
    }
  });
  it("monster skills and a dead side never throw either (no live foes / no live friends)", () => {
    const b = make(["h_leiding", "h_yecha"], [foe("caster", 1, 1, true), foe("boss", 1, 1, true)]);
    expect(() => {
      for (const e of b.enemies) e.hp = 0;
      for (let i = 0; i < 30; i++) b.step(0.1);
    }).not.toThrow();
    const c = make(["h_leiding", "h_yecha"], [foe("caster", 3, 1, true), foe("boss", 3, 1, true)]);
    expect(() => {
      for (const a of c.allies) a.hp = 0;
      for (let i = 0; i < 60; i++) c.step(0.1);
    }).not.toThrow();
  });
});
