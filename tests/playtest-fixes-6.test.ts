// Bugs from the sixth playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, starUpHero } from "../src/core/game";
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
});
