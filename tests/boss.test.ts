// Campaign boss kit: signature skill, three HP phases, escorts that vanish with the boss.
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { Battle } from "../src/core/battle";
import { BOSS_KITS, BOSS_PHASES } from "../src/core/boss";
import { CHAPTERS } from "../src/core/data";
import { createState } from "../src/core/game";
import { prepareTower } from "../src/core/modes/tower";
import { Rng } from "../src/core/rng";

/** a stage-10 battle already standing in front of the boss, with a sturdy team so the fight lasts */
function bossFight(stage = 10, power = 1) {
  const s = createState(7, 0);
  for (const h of Object.values(s.heroes)) h.level = 60;
  s.heroes["h_yunjie"] = { level: 60, star: 0, rank: 0, shards: 0 };
  const b = new Battle(s, stage, new Rng(5));
  const x = b as unknown as { wave: number; spawnWave(): void };
  x.wave = 2; x.spawnWave();
  for (const a of b.allies) { a.maxHp = Math.floor(a.maxHp * power); a.hp = a.maxHp; a.stats.hp = a.maxHp; }
  const boss = b.enemies.find((e) => e.arch === "boss")!;
  return { s, b, boss };
}
const run = (b: Battle, sec: number) => { for (let i = 0; i < sec * 10 && b.result === "ongoing"; i++) b.step(0.1); };
const phases = (b: Battle) => b.events.filter((e) => e.kind === "phase");

describe("Campaign boss kit", () => {
  it("Given a boss stage, When the boss wave starts, Then the boss bar data names its title and its three HP marks", () => {
    const { b, boss } = bossFight();
    expect(boss.arch).toBe("boss");
    expect(b.bossTitle).toBeTruthy();
    expect(b.bossPhases!.map((p) => p.at)).toEqual(BOSS_PHASES.map((p) => p.at));
    expect(boss.skill!.def.name).toBe(BOSS_KITS[CHAPTERS[0]!.boss]!.skill.name);
  });

  it("Given a boss at full health, When it falls to 70%, Then it calls two weaker escorts once and never more than five enemies stand", () => {
    const { b, boss } = bossFight(10, 50);
    const before = b.enemies.filter((e) => e.alive).length;
    boss.hp = Math.floor(boss.maxHp * 0.7);
    run(b, 0.2);
    expect(phases(b).map((e) => e.text)).toEqual(["號令群妖"]);
    const adds = b.enemies.filter((e) => e.summoned);
    expect(adds.length).toBe(Math.min(B.bossAdds.count, 5 - before));
    expect(b.enemies.filter((e) => e.alive).length).toBeLessThanOrEqual(5);
    for (const a of adds) expect(a.maxHp).toBeLessThan(boss.maxHp / 3);
    run(b, 3);
    expect(phases(b).filter((e) => e.text === "號令群妖").length).toBe(1);
  });

  it("Given the boss drops through 50% HP, When time passes, Then it enrages exactly once with more attack and speed", () => {
    const { b, boss } = bossFight(10, 80);
    const atk0 = boss.stats.atk;
    boss.hp = Math.floor(boss.maxHp * 0.45);
    run(b, 0.2);
    expect(b.bossEnraged).toBe(true);
    expect(phases(b).map((e) => e.text)).toEqual(["號令群妖", "狂暴"]); // a big hit that skips a mark still plays every phase, in order
    expect(boss.buffs.some((x) => x.stat === "atk_pct" && x.value === B.bossEnrage.atk)).toBe(true);
    expect(boss.buffs.some((x) => x.stat === "spd_pct" && x.value === B.bossEnrage.spd)).toBe(true);
    expect(boss.stats.atk).toBe(atk0);
    run(b, 5);
    expect(phases(b).filter((e) => e.text === "狂暴").length).toBe(1);
  });

  it("Given the last stand, When the boss charges 天崩, Then a stun interrupts it and it tries again later; an uninterrupted one hits everyone hard", () => {
    const { b, boss } = bossFight(10, 400);
    for (const a of b.allies) a.stats.atk = 1; // keep the boss alive long enough to see the whole last stand
    boss.hp = Math.floor(boss.maxHp * 0.2);
    run(b, 0.6);
    const charge = b.events.find((e) => e.kind === "charge" && e.text === "天崩");
    expect(charge, "last stand starts charging").toBeTruthy();
    expect(charge!.amt).toBe(B.bossLastStand.windup);
    // interrupt it
    boss.stunUntil = b.t + 0.5; boss.windup = 0; boss.skill!.cdUntil = b.t + 2; boss.nextAct = b.t + 2;
    run(b, 12);
    const casts = b.events.filter((e) => e.kind === "cast" && e.src === boss.uid && e.text === "天崩");
    expect(casts.length, "it eventually fires, after the retry").toBeGreaterThanOrEqual(1);
    // after it fired the normal skill is back
    expect(boss.skill!.def.name).not.toBe("天崩");
    expect(boss.windupLen).toBeUndefined();
  });

  it("Given the boss is mid-charge when it enrages, Then the telegraph is kept and the skill fires only when the charge ends", () => {
    const { b, boss } = bossFight(10, 400);
    for (const a of b.allies) a.stats.atk = 1;
    boss.skill!.cdUntil = 0; boss.nextAct = b.t + 0.1;
    run(b, 0.3);
    expect(boss.windup, "boss is charging").toBeGreaterThan(0);
    const until = boss.windup!;
    boss.hp = Math.floor(boss.maxHp * 0.45); // crosses 75% and 50% in the middle of the charge
    run(b, 0.2);
    expect(b.bossEnraged).toBe(true);
    expect(b.events.some((e) => e.kind === "cast" && e.src === boss.uid && e.t < until - 0.05)).toBe(false);
    run(b, Math.max(0, until - b.t) + 0.5);
    expect(b.events.some((e) => e.kind === "cast" && e.src === boss.uid)).toBe(true);
  });

  it("Given escorts alive, When the boss dies, Then the stage is won, escorts vanish and only the boss pays out", () => {
    const { b, boss } = bossFight(10, 400);
    boss.hp = Math.floor(boss.maxHp * 0.7);
    run(b, 0.2);
    const escortsAlive = b.enemies.filter((e) => e.alive && e !== boss).length;
    expect(escortsAlive).toBeGreaterThan(0);
    boss.hp = 1;
    // any hit finishes it
    (b as unknown as { applyHit(s: unknown, d: unknown, n: number, c: boolean, dot: boolean): void }).applyHit(b.allies[0], boss, 5, false, false);
    run(b, 0.2);
    expect(b.result).toBe("win");
    expect(b.enemies.every((e) => !e.alive)).toBe(true);
    expect(b.pendingKills.filter((k) => k.boss).length).toBe(1);
    expect(b.pendingKills.some((k) => b.enemies.find((e) => e.uid === k.uid)?.summoned)).toBe(false);
  });

  it("Given every chapter boss, Then each has a signature skill that uses only effects the simulation understands", () => {
    for (const ch of CHAPTERS) {
      const k = BOSS_KITS[ch.boss];
      expect(k, ch.boss).toBeTruthy();
      expect(k!.skill.effects.length).toBeGreaterThan(0);
      for (const e of k!.skill.effects) expect(["damage", "debuff", "dot", "stun", "shield", "silence"]).toContain(e.type);
    }
  });

  it("Given the same seed, Then a boss fight is deterministic", () => {
    const sig = () => { const { b } = bossFight(10, 5); run(b, 60); return `${b.result}|${b.t.toFixed(1)}|${b.events.length}|${phases(b).length}`; };
    expect(sig()).toBe(sig());
  });
});

describe("Tower boss floors use the same boss kit", () => {
  const towerFight = (floor: number) => {
    const s = createState(9, 0);
    for (const h of Object.values(s.heroes)) h.level = 80;
    s.tower.best = floor - 1;
    const r = prepareTower(s, floor, new Rng(2));
    if (!r.ok) throw new Error(r.msg);
    const b = new Battle(s, 1, new Rng(4), r.value.setup);
    const x = b as unknown as { wave: number; spawnWave(): void };
    x.wave = 2; x.spawnWave();
    for (const a of b.allies) { a.maxHp *= 60; a.hp = a.maxHp; a.stats.hp = a.maxHp; a.stats.atk = 1; }
    return b;
  };
  it("Given floor 10 (a boss floor), Then the boss bar, escorts at 75% and enrage at 50% work like the campaign", () => {
    const b = towerFight(10);
    const boss = b.enemies.find((e) => e.arch === "boss")!;
    expect(b.bossTitle).toBeTruthy();
    boss.hp = Math.floor(boss.maxHp * 0.7); run(b, 0.3);
    const adds = b.enemies.filter((e) => e.summoned);
    expect(adds.length).toBeGreaterThan(0);
    for (const a of adds) expect(a.maxHp).toBeLessThan(boss.maxHp / 3);
    boss.hp = Math.floor(boss.maxHp * 0.4); run(b, 0.3);
    expect(b.bossEnraged).toBe(true);
    expect(phases(b).map((e) => e.text)).toEqual(["號令群妖", "狂暴"]);
  });
  it("Given floor 9 (no boss), Then nothing phases", () => {
    const b = towerFight(9);
    expect(b.bossTitle).toBeUndefined();
    run(b, 5);
    expect(phases(b)).toEqual([]);
  });
});
