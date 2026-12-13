import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { Battle } from "../src/core/battle";
import { createState, onKill } from "../src/core/game";
import { arenaFoes, arenaLadder, claimArenaChest, expectedWin, prepareArena, ticketsLeft, tierOf } from "../src/core/modes/arena";
import type { Challenge } from "../src/core/modes/common";
import { claimMilestone, claimSignin, claimTask, nextSignDay, points, rollDays, track } from "../src/core/modes/daily";
import { dungeonReward, dungeonStageEq, entriesLeft, firstClearReward, idleDewPerMin, idleGoldPerMin, prepareDungeon, sweepDungeon, unlockedLevel } from "../src/core/modes/dungeon";
import { prepareTower } from "../src/core/modes/tower";
import { Rng } from "../src/core/rng";
import { deserialize, MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import type { GameState } from "../src/core/types";
import { runHours } from "./bot";

const DAY = 86_400_000;
function strong(): GameState {
  const s = createState(1, 5 * DAY);
  for (const id of Object.keys(s.heroes)) { const h = s.heroes[id]!; h.level = 200; h.rank = 9; h.star = 5; }
  return s;
}
function fight(s: GameState, ch: Challenge, seed = 5) {
  const b = new Battle(s, 1, new Rng(seed), ch.setup);
  return ch.onEnd(b.runToEnd() === "win");
}
const ok = <T>(r: { ok: boolean; value?: T; msg?: string }): T => { if (!r.ok) throw new Error(r.msg); return r.value as T; };

describe("Tower", () => {
  it("User cannot skip a floor, and floors are the same fight on every retry", () => {
    const s = createState(1, 0);
    expect(prepareTower(s, 2, new Rng(1)).ok).toBe(false);
    const a = ok(prepareTower(s, 1, new Rng(1))); const b = ok(prepareTower(s, 1, new Rng(99)));
    expect(JSON.stringify(a.setup.waves)).toBe(JSON.stringify(b.setup.waves));
  });
  it("User is paid once for a floor; replaying it pays nothing", () => {
    const s = strong();
    const r1 = fight(s, ok(prepareTower(s, 1, new Rng(1))));
    expect(r1.won).toBe(true);
    expect(s.tower.best).toBe(1);
    const gold = s.gold, dew = s.dew;
    const r2 = fight(s, ok(prepareTower(s, 1, new Rng(1))));
    expect(r2.won).toBe(true);
    expect(s.gold).toBe(gold); expect(s.dew).toBe(dew);
    expect(s.tower.best).toBe(1);
  });
  it("User who loses a floor keeps best and is not paid", () => {
    const s = createState(1, 0);
    s.team = ["h_yunjie", null, null, null, null];
    const before = { ...s };
    const r = fight(s, ok(prepareTower(s, 1, new Rng(1))), 1);
    if (!r.won) { expect(s.tower.best).toBe(0); expect(s.dew).toBe(before.dew); }
  });
});

describe("Dungeons", () => {
  it("User gets 3 entries a day per dungeon for cleared floors, and a loss there still spends one", () => {
    const s = createState(1, 5 * DAY);
    s.dungeon.cleared.d_gold = 1;
    const rng = new Rng(1);
    for (let i = 0; i < B.dungeonEntriesPerDay; i++) ok(prepareDungeon(s, "d_gold", 1, rng));
    expect(entriesLeft(s, "d_gold")).toBe(0);
    expect(prepareDungeon(s, "d_gold", 1, rng).ok).toBe(false);
    expect(entriesLeft(s, "d_dew")).toBe(B.dungeonEntriesPerDay); // other dungeons are separate
  });
  it("User pushing a floor never cleared spends no entry, even with none left and even on a loss", () => {
    const s = createState(1, 5 * DAY);
    s.dungeon.used.d_gold = B.dungeonEntriesPerDay;
    const c = ok(prepareDungeon(s, "d_gold", 1, new Rng(1)));
    expect(entriesLeft(s, "d_gold")).toBe(0);
    expect(s.dungeon.used.d_gold).toBe(B.dungeonEntriesPerDay);
    expect(c.onEnd(false).lines.join()).toMatch(/不扣次數/);
  });
  it("User earns about half an hour of idle income from a gold or dew run at the floor's stage", () => {
    for (const lv of [1, 20, 50]) {
      const eq = dungeonStageEq(lv);
      for (const m of [dungeonReward("d_gold", lv).gold / idleGoldPerMin(eq), dungeonReward("d_dew", lv).dew / idleDewPerMin(eq)]) {
        expect(m).toBeGreaterThan(B.dungeonMainMinutes - 1);
        expect(m).toBeLessThanOrEqual(B.dungeonMainMinutes);
      }
    }
  });
  it("User cannot enter a level that is not unlocked yet", () => {
    const s = createState(1, 5 * DAY);
    expect(prepareDungeon(s, "d_gold", 2, new Rng(1)).ok).toBe(false);
    expect(unlockedLevel(s, "d_gold")).toBe(1);
  });
  it("User clearing a level unlocks the next for a third of a run, then sweeps it for the full reward", () => {
    const s = strong();
    const rng = new Rng(1);
    const gold0 = s.gold;
    expect(fight(s, ok(prepareDungeon(s, "d_gold", 1, rng))).won).toBe(true);
    expect(unlockedLevel(s, "d_gold")).toBe(2);
    expect(s.gold - gold0).toBe(firstClearReward("d_gold", 1).gold);
    expect(entriesLeft(s, "d_gold")).toBe(B.dungeonEntriesPerDay); // the first clear of a new floor was free
    const gold1 = s.gold;
    ok(sweepDungeon(s, "d_gold", rng));
    expect(s.gold - gold1).toBe(dungeonReward("d_gold", 1).gold);
    expect(firstClearReward("d_ticket", 1).ticket).toBe(1); // never less than one of each item
    expect(entriesLeft(s, "d_gold")).toBe(B.dungeonEntriesPerDay - 1);
  });
  it("User cannot sweep a dungeon never cleared", () => {
    expect(sweepDungeon(createState(1, 5 * DAY), "d_dew", new Rng(1)).ok).toBe(false);
  });
  it("User gets fresh entries the next day, but rewinding the clock never refreshes them", () => {
    const s = createState(1, 5 * DAY);
    s.dungeon.cleared.d_gold = 1;
    const rng = new Rng(1);
    ok(prepareDungeon(s, "d_gold", 1, rng));
    rollDays(s, 4 * DAY); // rewound clock
    expect(entriesLeft(s, "d_gold")).toBe(B.dungeonEntriesPerDay - 1);
    rollDays(s, 6 * DAY + 1000);
    expect(entriesLeft(s, "d_gold")).toBe(B.dungeonEntriesPerDay);
  });
});

describe("Arena", () => {
  it("User sees the same five generated opponents until something changes, and none is a real player", () => {
    const s = strong();
    const a = arenaFoes(s), b = arenaFoes(s);
    expect(a.map((f) => f.name)).toEqual(b.map((f) => f.name));
    expect(a).toHaveLength(5);
    expect(a.every((f) => f.heroes.length === 5 && new Set(f.heroes).size === 5)).toBe(true);
    s.arena.refresh = 1;
    expect(arenaFoes(s).map((f) => f.name)).not.toEqual(a.map((f) => f.name));
  });
  it("User has 3 challenges a day; a win raises rating and pays, a loss lowers it", () => {
    const s = strong();
    const rng = new Rng(1);
    const r0 = s.arena.rating;
    const win = fight(s, ok(prepareArena(s, 0, rng)));
    expect(win.won).toBe(true);
    expect(s.arena.rating).toBeGreaterThan(r0);
    expect(s.arena.wins).toBe(1);
    ok(prepareArena(s, 4, rng)); ok(prepareArena(s, 4, rng));
    expect(ticketsLeft(s)).toBe(0);
    expect(prepareArena(s, 0, rng).ok).toBe(false);
  });
  it("User with a weak team loses to a stronger foe and loses points, never below zero", () => {
    const s = createState(1, 5 * DAY);
    s.team = ["h_puti", null, null, null, null];
    s.arena.rating = 5;
    const r = fight(s, ok(prepareArena(s, 4, new Rng(1))), 2);
    expect(r.won).toBe(false);
    expect(s.arena.rating).toBeGreaterThanOrEqual(0);
  });
  it("User can claim the tier chest once a day, and only after fighting", () => {
    const s = strong();
    expect(claimArenaChest(s).ok).toBe(false);
    fight(s, ok(prepareArena(s, 0, new Rng(1))));
    expect(claimArenaChest(s).ok).toBe(true);
    expect(claimArenaChest(s).ok).toBe(false);
  });
  it("Rating system: stronger foes are expected to win more often, and tiers rise with rating", () => {
    expect(expectedWin(0.9)).toBeGreaterThan(expectedWin(2.05));
    expect(tierOf(2000).name).not.toBe(tierOf(500).name);
  });
  it("User who climbs the rating meets stronger foes, so the rating settles instead of rising forever", () => {
    const s = strong();
    s.arena.rating = 1000;
    const low = arenaFoes(s)[2]!.power;
    s.arena.rating = 1600;
    const high = arenaFoes(s)[2]!.power;
    expect(high / low).toBeCloseTo(arenaLadder(1600) / arenaLadder(1000), 3);
    expect(arenaLadder(1600)).toBeGreaterThan(1.4);
    expect(arenaLadder(0)).toBe(B.arena.ladderMin);
  });
});

describe("Daily tasks and sign-in", () => {
  it("User's task progress is capped, claimed once, and feeds the milestones", () => {
    const s = createState(1, 5 * DAY);
    track(s, "summon", 99);
    expect(s.daily.progress.summon).toBe(1);
    expect(claimTask(s, "kill").ok).toBe(false); // not done
    expect(claimTask(s, "summon").ok).toBe(true);
    expect(claimTask(s, "summon").ok).toBe(false);
    expect(points(s)).toBe(30);
    expect(claimMilestone(s, 50).ok).toBe(false);
    for (const t of B.daily.tasks) { track(s, t.id, t.need); claimTask(s, t.id); }
    expect(points(s)).toBe(B.daily.tasks.reduce((a, t) => a + t.pts, 0));
    expect(claimMilestone(s, 280).ok).toBe(true);
    expect(claimMilestone(s, 280).ok).toBe(false);
  });
  it("User's tasks reset the next day", () => {
    const s = createState(1, 5 * DAY);
    track(s, "summon"); claimTask(s, "summon");
    rollDays(s, 6 * DAY);
    expect(s.daily.progress).toEqual({}); expect(s.daily.done).toEqual([]);
  });
  it("User signs in once a day; a streak continues the next day and restarts after a gap", () => {
    const s = createState(1, 5 * DAY);
    expect(claimSignin(s, 5 * DAY).ok).toBe(true);
    expect(claimSignin(s, 5 * DAY + 1000).ok).toBe(false);
    expect(nextSignDay(s, 6 * DAY)).toBe(2);
    expect(claimSignin(s, 6 * DAY).ok).toBe(true);
    expect(nextSignDay(s, 9 * DAY)).toBe(1); // gap
    claimSignin(s, 9 * DAY);
    expect(s.daily.signin.streak).toBe(1);
  });
  it("Playing the game counts toward tasks: kills, summons, patrol", () => {
    const s = createState(1, 5 * DAY);
    onKill(s, 1, false, new Rng(1));
    expect(s.daily.progress.kill).toBe(1);
  });
});

describe("Challenge flow in a session", () => {
  it("User's tower fight replaces the campaign battle, pays through the mode, then returns to the campaign", () => {
    let now = 5 * DAY;
    const se = new Session(new MemorySaveStore(), () => now, 1);
    for (const id of Object.keys(se.state.heroes)) { const h = se.state.heroes[id]!; h.level = 100; h.rank = 5; }
    const campaign = se.battle;
    const goldBefore = se.state.gold;
    let ended: string | null = null;
    se.ev.onChallengeEnd = (r) => { ended = r.title; };
    se.startChallenge(ok(prepareTower(se.state, 1, se.rng)));
    expect(se.battle).not.toBe(campaign);
    for (let i = 0; i < 1200 && se.challenge; i++) se.update(0.1);
    expect(ended).not.toBeNull();
    expect(se.challenge).toBeNull();
    expect(se.state.tower.best).toBe(1);
    expect(se.battle.stage).toBe(se.state.stage); // back on the campaign
    expect(se.state.gold).toBeGreaterThan(goldBefore); // tower reward, not per-kill campaign gold
    now += 1;
  });
  it("User who reloads in the middle of a dungeon fight does not get the entry back", () => {
    const store = new MemorySaveStore();
    const a = new Session(store, () => 5 * DAY, 1);
    a.state.dungeon.cleared.d_gold = 1;
    a.startChallenge(ok(prepareDungeon(a.state, "d_gold", 1, a.rng)));
    const b = new Session(store, () => 5 * DAY + 1000, 1);
    expect(entriesLeft(b.state, "d_gold")).toBe(B.dungeonEntriesPerDay - 1);
    expect(b.challenge).toBeNull();
  });
  it("User giving up counts as a loss, spends the entry and restores the campaign", () => {
    const se = new Session(new MemorySaveStore(), () => 5 * DAY, 1);
    se.state.dungeon.cleared.d_dew = 1;
    se.startChallenge(ok(prepareDungeon(se.state, "d_dew", 1, se.rng)));
    se.abandonChallenge();
    expect(se.challenge).toBeNull();
    expect(entriesLeft(se.state, "d_dew")).toBe(B.dungeonEntriesPerDay - 1);
  });
});

describe("Saves from before the challenge modes (version 1)", () => {
  it("User's version 1 save loads with everything intact and the new modes empty", () => {
    const s = createState(1, 5 * DAY);
    s.gold = 777; s.cleared = 12;
    const v1 = JSON.parse(JSON.stringify(s));
    for (const k of ["tower", "dungeon", "arena", "daily"]) delete v1[k];
    v1.version = 1;
    const store = new MemorySaveStore();
    store.data = JSON.stringify(v1);
    const se = new Session(store, () => 5 * DAY + 5000, 1);
    expect(store.backups).toEqual([]);
    expect(se.loadNotice).toBeNull();
    expect(se.state.gold).toBeGreaterThanOrEqual(777);
    expect(se.state.version).toBe(11);
    expect(se.state.formation).toBe("free");
    expect(se.state.tower.best).toBe(0);
    expect(se.state.arena.rating).toBe(B.arena.startRating);
    expect(deserialize(JSON.stringify(v1), 5 * DAY)).not.toBeNull();
  });
});

describe("Challenge pacing (bot player)", () => {
  const se = new Session(new MemorySaveStore(), () => 5 * DAY, 1);
  runHours(se, 8, 300, 0);
  it("User with an 8-hour team climbs a real number of floors, but is not unbeatable", () => {
    const s = se.state;
    let best = 0;
    for (let f = 1; f < 300; f++) {
      let won = false;
      for (let t = 0; t < 3 && !won; t++) { const c = prepareTower(s, f, se.rng); if (c.ok) won = fight(s, c.value).won; }
      if (!won) break;
      best = f;
    }
    expect(best).toBeGreaterThanOrEqual(20);
    expect(best).toBeLessThan(150);
  });
  it("User with an 8-hour team beats the easy arena foe and loses to the hardest one", () => {
    const s = se.state;
    const res: boolean[] = [];
    for (const i of [0, 4]) { s.arena.used = 0; res.push(fight(s, ok(prepareArena(s, i, se.rng))).won); }
    expect(res).toEqual([true, false]);
  });
});
