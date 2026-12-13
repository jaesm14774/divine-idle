// Bugs from the sixth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, offerIncense, prestige, starUpHero, syncUnlocks } from "../src/core/game";
import { heroStats } from "../src/core/formulas";
import { deserialize, serialize } from "../src/core/save";
import { offerIncenseAll, oneClickGrow } from "../src/core/bulk";
import { advById, choiceBlocked, maybeTriggerAdventure, resolveAdventure } from "../src/core/modes/adventure";
import { claimMilestone, scaledReward } from "../src/core/modes/daily";
import { WAR, advanceWar, ensureWar, warSeasonNo, warSeasonOf } from "../src/core/modes/war";
import { Rng } from "../src/core/rng";
import { B } from "../src/core/balance";

describe("playtest fixes, round 6", () => {
  it("養成 daily task: a star-up counts, so the task can be finished once every god is at its level cap", () => {
    const s = createState(3, 0);
    const id = s.team.find(Boolean)!;
    const h = s.heroes[id]!;
    h.shards = B.starShards[h.star] as number;
    const before = s.daily.progress.levelup ?? 0;
    expect(starUpHero(s, id).ok).toBe(true);
    expect(s.daily.progress.levelup).toBe(before + 1);
  });

  it("爭鋒: the season count starts at 1 for the player, not at the number of 3-day spans since 1970", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = WAR.unlock;
    const now = Date.UTC(2026, 11, 13, 12);
    const b = ensureWar(s, now);
    expect(warSeasonOf(now)).toBeGreaterThan(6000);
    expect(warSeasonNo(b, warSeasonOf(now))).toBe(1);
    const later = now + 3 * 86_400_000;
    advanceWar(s, later);
    const b2 = ensureWar(s, later);
    expect(warSeasonNo(b2, warSeasonOf(later))).toBe(2);
  });

  it("奇遇: the same event does not come back within the next 3", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 60;
    const rng = new Rng(5); const ids: string[] = [];
    for (let i = 0; i < 24; i++) {
      s.adventure.nextStage = 0;
      const ev = maybeTriggerAdventure(s, 1000 + i, rng);
      if (!ev) break;
      ids.push(ev.id);
      const c = advById.get(ev.id)!.choices.find((x) => !choiceBlocked(s, x)) ?? advById.get(ev.id)!.choices.at(-1)!;
      resolveAdventure(s, c.id, 1000 + i, rng);
      s.adventure.pending = null;
    }
    expect(ids.length).toBeGreaterThan(10);
    for (let i = 1; i < ids.length; i++) expect(ids.slice(Math.max(0, i - 3), i)).not.toContain(ids[i]);
  });

  it("一鍵養成 also stars up bench gods that have the shards", () => {
    const s = createState(3, 0);
    const bench = "h_chiyan";
    s.heroes[bench] = { level: 1, star: 0, rank: 0, shards: 0 };
    const h = s.heroes[bench]!;
    h.shards = B.starShards[h.star] as number;
    const star = h.star;
    const r = oneClickGrow(s, "team");
    expect(h.star).toBe(star + 1);
    expect(r.lines.join()).toContain("候補神明升星");
  });

  it("unlock toast says whether it is a 神獸 or a 坐騎", () => {
    const s = createState(3, 0); s.maxCleared = 300;
    const got = syncUnlocks(s);
    expect(got.some((x) => x.startsWith("神獸・"))).toBe(true);
    expect(got.some((x) => x.startsWith("坐騎・"))).toBe(true);
  });

  it("香火: opens after the story, multiplies attack and HP, has no cap and survives 輪迴 and a save round trip", () => {
    const s = createState(3, 0); s.gold = 1e12;
    expect(offerIncense(s).ok).toBe(false);
    s.maxCleared = s.cleared = B.incenseUnlock;
    const id = s.team.find(Boolean)!;
    const before = heroStats(s, id);
    const gold = s.gold;
    expect(offerIncense(s).ok).toBe(true);
    expect(gold - s.gold).toBe(B.incenseCost(0));
    const after = heroStats(s, id);
    expect(after.atk / before.atk).toBeCloseTo(B.incenseStep, 2);
    expect(after.hp / before.hp).toBeCloseTo(B.incenseStep, 2);
    const r = offerIncenseAll(s);
    expect(r.ok).toBe(true);
    const lv = s.prestige.incense!;
    expect(lv).toBeGreaterThan(30);
    expect(B.incenseCost(lv)).toBeGreaterThan(s.gold);
    expect(prestige(s).ok).toBe(true);
    expect(s.prestige.incense).toBe(lv);
    expect(deserialize(serialize(s), 0)!.prestige.incense).toBe(lv);
  });

  it("一鍵養成 offers 香火 only once the line-up is at top level and rank", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.incenseUnlock; s.gold = 1e10;
    oneClickGrow(s, "team");
    expect(s.prestige.incense ?? 0).toBe(0);
    for (const id of s.team) if (id) { const h = s.heroes[id]!; h.rank = B.maxRank; h.level = B.rankLevelCap(B.maxRank); }
    s.gold = 1e10;
    const r = oneClickGrow(s, "team");
    expect(s.prestige.incense ?? 0).toBeGreaterThan(0);
    expect(r.lines.join()).toContain("香火");
  });

  it("活躍度 chests grow with progress: worth minutes of idle income, never less than the old flat amount", () => {
    const early = createState(3, 0), late = createState(3, 0);
    late.maxCleared = 300;
    const m = B.daily.milestones.find((x) => x.gold > 0)!;
    expect(scaledReward(early, m).gold).toBeGreaterThanOrEqual(m.gold);
    expect(scaledReward(late, m).gold).toBeGreaterThan(m.gold * 100);
    late.daily.done = B.daily.tasks.map((t) => t.id);
    const g = late.gold;
    expect(claimMilestone(late, m.pts).ok).toBe(true);
    expect(late.gold - g).toBe(scaledReward(late, m).gold);
  });
});
