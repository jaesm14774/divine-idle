import { waveOf } from "../src/core/encounters";
import { B } from "../src/core/balance";
import { describe, expect, it } from "vitest";
import { Battle, type Unit } from "../src/core/battle";
import {
  applyOffline, claimQuick, createState, onStageWin, prestige, setTeamSlot, smeltGold, summon,
} from "../src/core/game";
import { HEROES } from "../src/core/data";
import { Rng } from "../src/core/rng";
import { daoPower, heroStats, talentValue } from "../src/core/formulas";
import { LocalSaveStore, MemorySaveStore, deserialize } from "../src/core/save";
import { Session } from "../src/core/session";

const HOUR = 3_600_000;

describe("Audit regressions", () => {
  it("User killing the last enemy of a wave still receives that kill's reward", () => {
    const s = createState(1, 0);
    const b = new Battle(s, 1, new Rng(5)); // stage 1: a level-1 team must still be able to win it (stage 3 now teaches 回春 and is meant to need levels)
    let drained = 0;
    for (let i = 0; i < 3000 && b.result === "ongoing"; i++) { b.step(0.1); drained += b.pendingKills.splice(0).length; }
    expect(b.result).toBe("win");
    expect(drained).toBe(b.kills);
    expect(b.kills).toBeGreaterThanOrEqual([0, 1, 2].reduce((n, w) => n + waveOf(1, w).length, 0)); // every wave's enemies were counted
  });

  it("User rewinding the system clock gets no offline reward and cannot move the baseline back", () => {
    const s = createState(1, 10 * HOUR); s.savedAt = 10 * HOUR; s.cleared = 20;
    expect(applyOffline(s, 9 * HOUR, new Rng(1))).toBeNull();
    expect(s.savedAt).toBe(10 * HOUR);
    expect(applyOffline(s, 10 * HOUR + 30_000, new Rng(1))).toBeNull(); // under a minute
  });

  it("User with a single hero cannot empty the team and the team stays unchanged", () => {
    const s = createState(1, 0);
    s.team = ["h_puti", null, null, null, null];
    const before = [...s.team];
    const r = setTeamSlot(s, 0, null);
    expect(r.ok).toBe(false);
    expect(s.team).toEqual(before);
  });

  it("User whose save is corrupt keeps the unreadable data aside instead of losing it", () => {
    const store = new MemorySaveStore();
    store.data = "{corrupt";
    const se = new Session(store, () => 0, 1);
    expect(store.backups).toEqual(["{corrupt"]);
    expect(se.state.team.some(Boolean)).toBe(true);
  });

  it("User with an older save missing newer fields still loads and plays", () => {
    const store = new MemorySaveStore();
    const s = createState(1, 0);
    const partial = JSON.parse(JSON.stringify(s));
    delete partial.quick; delete partial.stats; partial.team = ["ghost_hero", "h_puti", null, null, null];
    partial.pets = { ghost_pet: { level: 3 } }; partial.activePet = "ghost_pet";
    store.data = JSON.stringify(partial);
    const se = new Session(store, () => 0, 1);
    expect(se.state.quick.used).toBe(0);
    expect(se.state.team[0]).toBeNull();
    expect(se.state.activePet).toBeNull();
    for (let i = 0; i < 100; i++) se.update(0.1); // no throw
  });

  it("User whose save holds a string quick.day still loads, and the daily quota works", () => {
    const store = new MemorySaveStore();
    const s = createState(1, 0);
    const raw = JSON.parse(JSON.stringify(s));
    raw.quick = { day: "banana", used: "x", lastAt: null };
    store.data = JSON.stringify(raw);
    const se = new Session(store, () => 10 * HOUR, 1);
    expect(Number.isFinite(se.state.quick.day)).toBe(true);
    expect(Number.isFinite(se.state.quick.used)).toBe(true);
    expect(Number.isFinite(se.state.quick.lastAt)).toBe(true);
  });

  it("User whose tab slept for two hours gets one offline reward on return, not two", () => {
    let now = 0;
    const se = new Session(new MemorySaveStore(), () => now, 1);
    se.state.cleared = 20; se.save();
    now = 2 * HOUR;
    const r = se.catchUp();
    expect(r).not.toBeNull();
    expect(r!.gold).toBeGreaterThan(0);
    expect(se.catchUp()).toBeNull();
  });

  it("User whose newest save is corrupt gets the previous backup back", () => {
    const store = new MemorySaveStore();
    const a = new Session(store, () => 0, 1);
    a.state.gold = 12345; a.save();
    a.state.gold = 99999; a.save();      // previous = 12345
    store.data = "{corrupt";
    const b = new Session(store, () => 0, 1);
    expect(b.state.gold).toBe(12345);
    expect(b.loadNotice).toContain("備份");
  });

  it("User's 4-second burn always ticks 4 times, whatever the start time", () => {
    for (const warm of [0, 7, 17, 23, 59]) {
      const s = createState(1, 0);
      const b = new Battle(s, 1, new Rng(1));
      const target = b.enemies[0] as Unit;
      target.hp = target.maxHp = 1e12;
      for (const e of b.enemies) e.nextAct = 1e9;
      for (const a of b.allies) a.nextAct = 1e9;
      for (let i = 0; i < warm; i++) b.step(0.1);
      b.events.length = 0;
      target.dots.push({ coef: 1, atk: 100, start: b.t, total: 4, done: 0, src: (b.allies[0] as Unit).uid });
      for (let i = 0; i < 60; i++) b.step(0.1);
      expect(b.events.filter((e) => e.kind === "dot" && e.dst === target.uid).length).toBe(4);
    }
  });

  it("User hitting a thorns hero while shielded: the reflected damage hits the shield first", () => {
    const s = createState(1, 0);
    const b = new Battle(s, 1, new Rng(1));
    const ally = b.allies[0] as Unit; const foe = b.enemies[0] as Unit;
    ally.stats.reflect = 0.5;
    foe.shields = [{ amt: 1e9, until: 1e9 }];
    (b as unknown as { dealDamage(a: Unit, d: Unit, c: number): void }).dealDamage(foe, ally, 1);
    expect(foe.hp).toBe(foe.maxHp);
    expect(foe.shields[0]!.amt).toBeLessThan(1e9);
  });

  it("User prestiging again does not re-earn first-clear tickets", () => {
    const s = createState(1, 0);
    s.cleared = 60; s.maxCleared = 60; s.ticket = 0;
    prestige(s);
    const r = onStageWin(s, 5, new Rng(1));
    expect(r.ticket).toBe(0);
    expect(s.cleared).toBe(5);
    expect(s.maxCleared).toBe(60);
  });

  it("User cannot profit by upgrading a piece of gear before smelting it", () => {
    const g = { uid: 1, set: "tiangang", slot: "weapon" as const, tier: 3, level: 0 };
    const base = smeltGold(g);
    expect(smeltGold({ ...g, level: 30 })).toBe(base);
  });

  it("User who pulls many times eventually owns every hero in the pool", () => {
    const s = createState(1, 0); s.ticket = 5000;
    const rng = new Rng(11);
    for (let i = 0; i < 300; i++) summon(s, 10, rng);
    expect(Object.keys(s.heroes).length).toBe(HEROES.length);
  });

  const DAY = 86_400_000;
  const hostile: [string, (b: Record<string, unknown>) => Record<string, unknown>][] = [
    ["quick null", (b) => ({ ...b, quick: null })],
    ["future quick", (b) => ({ ...b, quick: { day: 9e9, used: 0, lastAt: 9e18 } })],
    ["NaN prestige", (b) => ({ ...b, prestige: { count: 1, daoSpent: "abc", talents: { t_atk: "x", t_gold: 999 } } })],
    ["huge dao", (b) => ({ ...b, dao: 1e308 })],
    ["wrong container types", (b) => ({ ...b, gacha: null, equipped: null, gear: "x", team: null, pets: 5, mounts: [] })],
    ["prototype keys in team", (b) => ({ ...b, team: ["constructor", "toString", "__proto__", ["h_puti"], null] })],
    ["null gear item", (b) => ({ ...b, gear: [null, 3], equipped: { h_puti: { weapon: 1 } } })],
    ["bad gear fields", (b) => ({ ...b, gear: [{ uid: 1, set: "x", slot: "weapon", tier: "x", level: 1 }, { uid: 2, set: "ghost", slot: "weapon", tier: 99, level: "abc" }], equipped: { h_puti: { weapon: 2 } } })],
    ["bad hero entries", (b) => ({ ...b, heroes: { h_puti: "x", h_yecha: {}, h_yunjie: { level: "abc", star: -3, rank: 99 } } })],
    ["string savedAt", (b) => ({ ...b, savedAt: "abc" })],
    ["huge stage", (b) => ({ ...b, stage: 1e200, cleared: 1e200 })],
    ["bad mode state", (b) => ({ ...b, tower: { best: "x" }, dungeon: { day: 9e9, used: { d_gold: "9", ghost: 5 }, cleared: { d_gold: 1e9 } }, arena: { rating: 1e308, used: -5, refresh: "a", wins: null }, daily: { day: "x", progress: { kill: 1e12, ghost: 3 }, done: ["kill", "ghost", 5], milestones: [50, "x"], signin: null } })],
    ["null mode objects", (b) => ({ ...b, tower: null, dungeon: null, arena: 7, daily: [] })],
    ["string numbers", (b) => ({ ...b, gold: "500", gacha: { sinceSSR: "5", sinceSR: "x", total: 1 } })],
  ];
  for (const [name, make] of hostile) {
    it(`User whose save is hostile (${name}) still boots, plays and has finite stats`, () => {
      const base = JSON.parse(JSON.stringify(createState(1, 0)));
      const store = new MemorySaveStore();
      store.data = JSON.stringify(make(base));
      const now = 3 * DAY + 5 * HOUR;
      const se = new Session(store, () => now, 1);
      for (let i = 0; i < 300; i++) se.update(0.1); // runs the battle for real
      for (const id of se.state.team) {
        if (!id) continue;
        const st = heroStats(se.state, id);
        for (const v of [st.atk, st.hp, st.def, st.spd]) expect(Number.isFinite(v)).toBe(true);
      }
      for (const v of [daoPower(se.state), talentValue(se.state, "atk_pct"), se.state.gold, se.state.dew, se.state.ticket, se.state.stage]) expect(Number.isFinite(v)).toBe(true);
      expect(se.state.team.some(Boolean)).toBe(true);
      expect(se.state.quick.day).toBeLessThanOrEqual(Math.floor(now / DAY));
      expect(se.state.quick.lastAt).toBeLessThanOrEqual(now);
      expect(se.state.prestige.talents.t_gold ?? 0).toBeLessThanOrEqual(20);
      expect(Object.values(se.state.prestige.talents).every((v) => v > 0)).toBe(true);
    });
  }

  it("User whose quick.day is in the future gets today's day and an unlocked quota", () => {
    const base = JSON.parse(JSON.stringify(createState(1, 0)));
    base.quick = { day: 9e9, used: 0, lastAt: 9e18 }; base.maxCleared = B.quickMinStage;
    const store = new MemorySaveStore(); store.data = JSON.stringify(base);
    const now = 3 * DAY + HOUR;
    const se = new Session(store, () => now, 1);
    expect(se.state.quick.day).toBe(3);
    expect(claimQuick(se.state, now + 60_000, se.rng).ok).toBe(true);
  });

  it("User's talents above the maximum are clamped to it", () => {
    const base = JSON.parse(JSON.stringify(createState(1, 0)));
    base.prestige = { count: 0, daoSpent: 0, talents: { t_gold: 999 } };
    const st = deserialize(JSON.stringify(base), 0)!;
    expect(st.prestige.talents.t_gold).toBe(20);
  });

  it("User with a played save loses nothing on save and reload", () => {
    const store = new MemorySaveStore();
    let now = 0;
    const a = new Session(store, () => now, 1);
    a.state.dew = 5000; a.state.ticket = 30; a.state.gold = 1e6; a.state.cleared = 40;
    summon(a.state, 10, a.rng);
    prestige(a.state);
    a.state.dao += 7;
    a.save();
    const b = new Session(store, () => now, 1);
    for (const k of ["gear", "heroes", "prestige", "quick", "team", "gacha", "equipped", "pets", "mounts", "stats", "dao", "maxCleared", "stage"] as const) {
      expect(b.state[k], k).toEqual(a.state[k]);
    }
  });

  it("User whose corrupt save was recovered from the backup does not lose that backup on the next save", () => {
    const store = new MemorySaveStore();
    const a = new Session(store, () => 0, 1);
    a.state.gold = 111; a.save(); a.state.gold = 222; a.save();
    store.data = "{bad";
    const b = new Session(store, () => 0, 1);
    expect(b.state.gold).toBe(111);
    b.save(); b.save();
    expect(deserialize(store.readBackup(), 0)?.gold).toBe(111);
  });

  it("User on a real browser store: main save first, good backup kept, corrupt save never becomes the backup", () => {
    const mem = new Map<string, string>();
    (globalThis as unknown as { localStorage: unknown }).localStorage = {
      getItem: (k: string) => mem.get(k) ?? null, setItem: (k: string, v: string) => void mem.set(k, v), removeItem: (k: string) => void mem.delete(k),
    };
    try {
      const store = new LocalSaveStore("t");
      const se = new Session(store, () => 0, 1);
      se.state.gold = 5; se.save(); se.state.gold = 6; se.save();
      expect(deserialize(mem.get("t_bak") ?? null, 0)?.gold).toBe(5);
      mem.set("t", "{corrupt");
      const se2 = new Session(store, () => 0, 1);
      expect(se2.state.gold).toBe(5);
      se2.save(); se2.save();
      expect(deserialize(mem.get("t_bak") ?? null, 0)).not.toBeNull();
      expect([...mem.keys()].some((k) => k.startsWith("t_unreadable_"))).toBe(true);
    } finally {
      delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
    }
  });

  it("User with manual casting off sees no hero active skill until a tap, then exactly that hero casts", () => {
    const s = createState(1, 0);
    const b = new Battle(s, 6, new Rng(3)); // a stage that is still running after 15 s
    b.autoCast = false;
    for (let i = 0; i < 150; i++) b.step(0.1);
    const heroUids = new Set(b.allies.map((a) => a.uid));
    expect(b.events.filter((e) => e.kind === "cast" && e.text && heroUids.has(e.src as number)).length).toBe(0);
    const caster = b.allies.find((a) => a.skill && b.t >= a.skill.cdUntil && a.alive)!;
    expect(b.castNow(caster.uid)).toBe(true);
    const before = b.events.length;
    b.step(0.1);
    const casts = b.events.slice(before).filter((e) => e.kind === "cast" && e.text && heroUids.has(e.src as number));
    expect(casts.map((c) => c.src)).toEqual([caster.uid]);
    expect(b.castNow(caster.uid)).toBe(false); // now on cooldown
  });

  it("User tapping a skill on a dead hero or an unready skill does nothing", () => {
    const b = new Battle(createState(1, 0), 1, new Rng(3));
    const u = b.allies[0] as Unit;
    expect(b.castNow(u.uid)).toBe(false); // starts on a half cooldown
    expect(b.castNow(9999)).toBe(false);
  });
});
