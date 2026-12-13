import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { createState, refineCost, refineShards, shardsToMax } from "../src/core/game";

const setup = (cleared: number) => {
  const s = createState(1, 0); s.maxCleared = s.cleared = cleared;
  s.heroes.h_zeus = { level: 1, rank: 0, star: 0, shards: 0 };
  return s;
};

describe("仙露煉魂 (late-game dew sink)", () => {
  it("is closed before the opening stage", () => {
    const s = setup(B.refineOpenStage - 1); s.dew = 1e6;
    expect(refineCost(s, "h_zeus")).toBeNull();
    expect(refineShards(s, "h_zeus").ok).toBe(false);
    expect(s.dew).toBe(1e6);
  });

  it("buys shards for dew up to the next star, stars up at once, and the next star costs more per shard", () => {
    const s = setup(B.refineOpenStage); s.dew = 1e7;
    const c0 = refineCost(s, "h_zeus")!;
    expect(c0.shards).toBe(Math.min(B.refineBatch, B.starShards[0] as number));
    const r = refineShards(s, "h_zeus");
    expect(r.ok).toBe(true);
    expect(s.dew).toBe(1e7 - c0.dew);
    expect(s.heroes.h_zeus!.star).toBe(1);
    const c1 = refineCost(s, "h_zeus")!;
    expect(c1.dew / c1.shards).toBeGreaterThan(c0.dew / c0.shards);
  });

  it("never sells past the next star: with a full bar it asks to star up first", () => {
    const s = setup(B.refineOpenStage); s.dew = 1e7;
    s.heroes.h_zeus!.shards = (B.starShards[0] as number) - 3;
    expect(refineCost(s, "h_zeus")!.shards).toBe(3);
    s.heroes.h_zeus!.shards = B.starShards[0] as number;
    expect(refineCost(s, "h_zeus")).toBeNull();
    expect(refineShards(s, "h_zeus").ok).toBe(false);
  });

  it("never sells more shards than full stars need, and refuses without enough dew", () => {
    const s = setup(B.refineOpenStage); s.dew = 1e9;
    const h = s.heroes.h_zeus!;
    for (let i = 0; i < 100 && refineShards(s, "h_zeus").ok; i++) {/* */}
    expect(h.star).toBe(B.maxStar);
    expect(shardsToMax(h)).toBe(0);
    expect(refineCost(s, "h_zeus")).toBeNull();
    const t = setup(B.refineOpenStage); t.dew = 10;
    expect(refineShards(t, "h_zeus").ok).toBe(false);
    expect(t.heroes.h_zeus!.shards).toBe(0);
  });
});
