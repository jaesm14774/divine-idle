// Bugs from the sixth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, starUpHero, syncUnlocks } from "../src/core/game";
import { oneClickGrow } from "../src/core/bulk";
import { advById, choiceBlocked, maybeTriggerAdventure, resolveAdventure } from "../src/core/modes/adventure";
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
});
