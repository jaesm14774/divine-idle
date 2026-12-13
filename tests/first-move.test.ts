import { describe, expect, it } from "vitest";
import { Battle, firstMoveAt } from "../src/core/battle";
import { createState } from "../src/core/game";
import { HEROES } from "../src/core/data";
import { bestTeam } from "../src/core/autoteam";
import { Rng } from "../src/core/rng";

describe("妖物招式 come up early in each wave", () => {
  it("first move at 1 s for the first monster, 0.6 s apart after, never later than 60% of the cooldown", () => {
    expect(firstMoveAt(10, 0)).toBe(1);
    expect(firstMoveAt(10, 2)).toBeCloseTo(2.2);
    expect(firstMoveAt(2, 5)).toBeCloseTo(1.2);
  });

  it("a strong late team still sees named monster moves in the first 3 s of a wave (stage 153)", () => {
    const s = createState(1, 0); s.maxCleared = s.cleared = 152;
    for (const h of HEROES) s.heroes[h.id] = { level: 180, rank: 8, star: 3, shards: 0 };
    s.team = bestTeam(s, { sim: false });
    let early = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const b = new Battle(s, 153, new Rng(seed));
      const foes = new Set<number>();
      let waveAt = 0, wave = 0;
      while (b.result === "ongoing" && b.t < 120) {
        if (b.wave !== wave) { wave = b.wave; waveAt = b.t; }
        for (const e of b.enemies) foes.add(e.uid);
        const n = b.events.length; b.step(0.1);
        for (const e of b.events.slice(n)) if ((e.kind === "charge" || e.kind === "cast") && e.text && e.src != null && foes.has(e.src) && b.t - waveAt < 3) early++;
      }
    }
    expect(early).toBeGreaterThan(0); // the old timing (cd × 0.6) gave 0 named moves in the first 3 s here; now about 12
  });
});

describe("a boss's first move", () => {
  it("keeps 60% of its cooldown", () => {
    expect(firstMoveAt(10, 0, "boss")).toBe(6);
    expect(firstMoveAt(10, 0, "brute")).toBe(1);
  });
});
