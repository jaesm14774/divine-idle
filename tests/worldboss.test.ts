import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { oneClickDaily } from "../src/core/bulk";
import { CHAPTERS } from "../src/core/data";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { Battle } from "../src/core/battle";
import { MemorySaveStore, deserialize, normalize, serialize } from "../src/core/save";
import { Session } from "../src/core/session";
import { claimWbAll, claimWbTier, prepareWorldBoss, wbAttemptsLeft, wbBossId, wbReady, wbRoll, wbTarget, wbUnit, wbUnlocked } from "../src/core/modes/worldboss";

const DAY = 86_400_000;
const strong = () => { const s = createState(1, 10 * DAY); s.maxCleared = 20; s.cleared = 20; return s; };

describe("世界王", () => {
  it("opens only after stage 8, with a clear reason, and costs nothing before that", () => {
    const s = createState(1, 10 * DAY);
    expect(wbUnlocked(s)).toBe(false);
    const r = prepareWorldBoss(s, 10 * DAY, new Rng(1));
    expect(r.ok).toBe(false);
    expect(s.worldBoss.used).toBe(0);
  });

  it("the boss rotates through all chapter bosses, one per day", () => {
    const ids = Array.from({ length: CHAPTERS.length }, (_, d) => wbBossId((10 + d) * DAY));
    expect(new Set(ids).size).toBe(CHAPTERS.length);
    for (const id of ids) expect(CHAPTERS.some((c) => c.boss === id)).toBe(true);
    expect(wbBossId(10 * DAY + 1000)).toBe(wbBossId(10 * DAY));
  });

  it("gives three attempts a day; the fourth is refused; a new day restores them and clears the claims but keeps the all-time best", () => {
    const s = strong(); const now = 10 * DAY + 1000;
    for (let i = 0; i < B.worldBoss.attempts; i++) expect(prepareWorldBoss(s, now, new Rng(1)).ok).toBe(true);
    expect(prepareWorldBoss(s, now, new Rng(1)).ok).toBe(false);
    expect(wbAttemptsLeft(s, now)).toBe(0);
    s.worldBoss.best = wbTarget(s, 1); s.worldBoss.top = s.worldBoss.best; claimWbTier(s, now, 0);
    expect(wbAttemptsLeft(s, now + DAY)).toBe(B.worldBoss.attempts);
    expect(s.worldBoss.claimed).toEqual([]);
    expect(s.worldBoss.best).toBe(0);
    expect(s.worldBoss.top).toBeGreaterThan(0);
  });

  it("turning the clock back does not hand out a fresh day", () => {
    const s = strong(); const now = 10 * DAY;
    prepareWorldBoss(s, now, new Rng(1));
    wbRoll(s, now - 3 * DAY);
    expect(s.worldBoss.used).toBe(1);
    expect(s.worldBoss.day).toBe(10);
  });

  it("a fight lasts the time limit, is scored by the damage dealt, and the result is stored as the day's best", () => {
    const store = new MemorySaveStore();
    const se = new Session(store, () => 10 * DAY, 1);
    se.state.maxCleared = 20; se.state.cleared = 20;
    const ends: { title: string; lines: string[] }[] = [];
    se.ev.onChallengeEnd = (r) => ends.push(r);
    const r = prepareWorldBoss(se.state, 10 * DAY, se.rng);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    se.startChallenge(r.value);
    for (let i = 0; i < 2000 && se.challenge; i++) se.update(0.1, 1);
    expect(se.challenge).toBeNull();
    expect(ends.length).toBe(1);
    expect(ends[0]!.lines[0]).toMatch(/本次傷害/);
    expect(se.state.worldBoss.best).toBeGreaterThan(0);
    expect(se.state.worldBoss.top).toBe(se.state.worldBoss.best);
    expect(se.state.worldBoss.used).toBe(1);
  });

  it("reward tiers are paid once each, in order of the damage reached, and the claim-all button takes every ready tier", () => {
    const s = strong(); const now = 10 * DAY;
    s.worldBoss.best = wbTarget(s, 2);
    expect(wbReady(s, now)).toEqual([0, 1, 2]);
    const dew = s.dew;
    expect(claimWbTier(s, now, 1).ok).toBe(true);
    expect(claimWbTier(s, now, 1).ok).toBe(false);
    expect(claimWbTier(s, now, 4).ok).toBe(false); // not reached
    expect(claimWbTier(s, now, 9).ok).toBe(false);
    const all = claimWbAll(s, now);
    expect(all.ok).toBe(true);
    expect(s.worldBoss.claimed.sort()).toEqual([0, 1, 2]);
    expect(s.dew).toBeGreaterThan(dew + (B.worldBoss.tiers[1]!.dew));
    expect(claimWbAll(s, now).ok).toBe(false);
  });

  it("the tiers get harder and pay more, and are measured in boss HP so they follow the player's progress", () => {
    const t = B.worldBoss.tiers;
    for (let i = 1; i < t.length; i++) { expect(t[i]!.x).toBeGreaterThan(t[i - 1]!.x); expect(t[i]!.dew).toBeGreaterThanOrEqual(t[i - 1]!.dew); }
    const a = strong(), b = strong(); b.maxCleared = 120;
    expect(wbUnit(b)).toBeGreaterThan(wbUnit(a));
  });

  it("一鍵日常 also takes the ready world boss tiers", () => {
    const s = strong(); const now = 10 * DAY;
    s.worldBoss.best = wbTarget(s, 1);
    oneClickDaily(s, now, new Rng(1));
    expect(s.worldBoss.claimed.sort()).toEqual([0, 1]);
  });

  it("a version 6 save loads with a clean world boss row, and hostile rows are cleaned", () => {
    const base = createState(1, 10 * DAY);
    const v6 = JSON.parse(serialize(base)); delete v6.worldBoss; v6.version = 6;
    const back = deserialize(JSON.stringify(v6), 10 * DAY)!;
    expect(back.version).toBe(11);
    expect(back.worldBoss).toEqual({ day: 10, used: 0, best: 0, claimed: [], top: 0, eq: 0, carry: 0 });
    const h = JSON.parse(serialize(base));
    h.worldBoss = { day: 9e9, used: -4, best: "NaN", top: -1, claimed: [0, 0, 99, "x", 2] };
    const n = normalize(h, 10 * DAY);
    expect(n.worldBoss.day).toBe(10);
    expect(n.worldBoss.used).toBe(0);
    expect(n.worldBoss.best).toBe(0);
    expect(n.worldBoss.claimed).toEqual([0, 2]);
    h.worldBoss = "boom";
    expect(normalize(h, 10 * DAY).worldBoss.claimed).toEqual([]);
  });

  it("the day's targets and rewards are frozen at the first attempt: clearing more stages afterwards does not move them", () => {
    const s = strong(); const now = 10 * DAY;
    prepareWorldBoss(s, now, new Rng(1));
    const t = wbTarget(s, 1), unit = wbUnit(s);
    s.maxCleared = 140;
    expect(wbTarget(s, 1)).toBe(t);
    expect(wbUnit(s)).toBe(unit);
    s.worldBoss.best = t;
    expect(wbReady(s, now)).toContain(1);
    wbRoll(s, now + DAY); // a new day starts from the new strength
    prepareWorldBoss(s, now + DAY, new Rng(1));
    expect(wbUnit(s)).toBeGreaterThan(unit);
  });

  it("a fight that crosses UTC midnight is not credited to the next day's boss and gives no extra attempt", () => {
    const se = new Session(new MemorySaveStore(), () => 10 * DAY + DAY - 5000, 1);
    se.state.maxCleared = 20; se.state.cleared = 20;
    const ends: { title: string; lines: string[]; neutral?: boolean }[] = [];
    se.ev.onChallengeEnd = (r) => ends.push(r);
    const r = prepareWorldBoss(se.state, 10 * DAY + DAY - 5000, se.rng);
    if (!r.ok) throw new Error(r.msg);
    se.startChallenge(r.value);
    for (let i = 0; i < 100; i++) se.update(0.1, 1);
    wbRoll(se.state, 11 * DAY + 10); // the HUD ticks over midnight while the fight is still running
    for (let i = 0; i < 2000 && se.challenge; i++) se.update(0.1, 1);
    expect(ends[0]!.title).toMatch(/跨日/);
    expect(se.state.worldBoss.best).toBe(0);
    expect(se.state.worldBoss.day).toBe(11);
    expect(se.state.worldBoss.used).toBe(0); // the new day still has its own three attempts (the fight itself was day 10's)
  });

  it("an edited score is capped at what a 60-second fight could do, so it cannot claim every tier", () => {
    const base = strong();
    const h = JSON.parse(serialize(base));
    h.worldBoss = { day: 10, used: 0, best: 1e15, top: 1e15, claimed: [], eq: 0 };
    const n = normalize(h, 10 * DAY);
    expect(n.worldBoss.best).toBeLessThan(1e15);
    expect(n.worldBoss.best).toBeLessThanOrEqual(wbUnit(n) * 30 + 1);
    expect(wbReady(n, 10 * DAY).length).toBeLessThan(B.worldBoss.tiers.length);
  });
});

describe("世界王・快速挑戰", () => {
  it("stays closed until the first real fight, then spends every attempt instantly and claims what the best run earned", async () => {
    const { quickWorldBoss, wbQuickOpen } = await import("../src/core/modes/worldboss");
    const s = strong(); const now = 10 * DAY + 1000;
    expect(wbQuickOpen(s)).toBe(false);
    expect(quickWorldBoss(s, now, new Rng(3)).ok).toBe(false);
    expect(s.worldBoss.used).toBe(0);
    s.worldBoss.top = 1; // one real fight on an earlier day
    const dew0 = s.dew;
    const r = quickWorldBoss(s, now, new Rng(3));
    expect(r.ok).toBe(true);
    expect(wbAttemptsLeft(s, now)).toBe(0);
    expect(s.worldBoss.best).toBeGreaterThan(0);
    expect(wbReady(s, now)).toEqual([]); // everything earned is already claimed
    if (s.worldBoss.claimed.length) expect(s.dew).toBeGreaterThan(dew0);
    expect(r.ok && r.lines[0]).toMatch(/快速挑戰 3 次/);
    expect(quickWorldBoss(s, now, new Rng(3)).ok).toBe(false);
  });
});

describe("一鍵日常 and 世界王", () => {
  it("fights the attempts left instantly once quick fights are open, and leaves them alone before", () => {
    const s = strong(); const now = 10 * DAY + 1000;
    oneClickDaily(s, now, new Rng(5));
    expect(wbAttemptsLeft(s, now)).toBe(B.worldBoss.attempts); // never fought for real: the first fight stays the player's
    s.worldBoss.top = 1;
    oneClickDaily(s, now, new Rng(5));
    expect(wbAttemptsLeft(s, now)).toBe(0);
    expect(s.worldBoss.best).toBeGreaterThan(0);
  });
});

describe("world boss strength", () => {
  it("is set at 85% of the record stage", async () => {
    const { wbStageEq } = await import("../src/core/modes/worldboss");
    const s = createState(1, 10 * DAY); s.maxCleared = 200; s.cleared = 200;
    expect(wbStageEq(s)).toBe(170);
  });
});

describe("world boss break window", () => {
  const fight = () => {
    const s = strong();
    const r = prepareWorldBoss(s, 10 * DAY, new Rng(3));
    if (!r.ok) throw new Error(r.msg);
    const b = new Battle(s, 1, new Rng(3), r.value.setup);
    const boss = b.enemies[0]!, god = b.allies[0]!;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const apply = (type: string) => (b as any).applyEffect(god, type === "stun" ? { type, target: "enemy_all", dur: 1 } : { type, target: "enemy_all", dur: 2 }, 1, new Map());
    return { b, boss, apply };
  };
  it("a stun during the charge breaks it even after 抗控, and opens 破綻 for the window", () => {
    const { b, boss, apply } = fight();
    boss.ccDr = { n: B.bossCcDr.length + 1, until: 1e9 }; // every later stun is shrugged off
    boss.windup = b.t + 2;
    apply("stun");
    expect(boss.windup).toBe(0);
    expect(boss.brokenUntil).toBeCloseTo(b.t + B.worldBoss.breakWindow.dur);
    expect(b.isExposed(boss)).toBe(true);
  });
  it("outside a charge 抗控 still holds and opens nothing", () => {
    const { boss, apply } = fight();
    boss.ccDr = { n: B.bossCcDr.length + 1, until: 1e9 };
    boss.windup = 0;
    apply("stun");
    expect(boss.brokenUntil ?? 0).toBe(0);
  });
  it("a 神通 that can interrupt waits for the charge when it fires by itself", () => {
    const { b, boss } = fight();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const ult = (b as any).ult as { def: { effects: { type: string }[] }; gauge: number; fullAt: number; casts: number };
    ult.def = { ...ult.def, effects: [{ type: "stun", target: "enemy_all", dur: 1 } as never] };
    b.autoUlt = false; b.autoCast = true;
    ult.gauge = 100; ult.fullAt = b.t;
    boss.windup = 0; boss.nextAct = 1e9; // the boss is not charging and will not start by itself
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const step = () => (b as any).ultStep();
    b.t += 2; step();
    expect(ult.casts).toBe(0); // past the usual 1 s, but no charge yet: held
    boss.windup = b.t + 2; step();
    expect(ult.casts).toBe(1);
    expect(b.interrupts).toBeGreaterThan(0);
  });
});

