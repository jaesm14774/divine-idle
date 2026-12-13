// 一鍵養成 / 自動穿戴 report how many slots changed item, not how many are worn
import { describe, expect, it } from "vitest";
import { HEROES } from "../src/core/data";
import { addGear, autoEquip, createState, rollGear } from "../src/core/game";
import { Rng } from "../src/core/rng";

describe("autoEquip", () => {
  it("counts changes: a second press changes nothing", () => {
    const s = createState(1, 0);
    for (const h of HEROES.slice(0, 5)) s.heroes[h.id] = { level: 10, rank: 0, star: 1, shards: 0 };
    s.team = HEROES.slice(0, 5).map((h) => h.id);
    const rng = new Rng(7);
    for (let i = 0; i < 40; i++) addGear(s, rollGear(s, 50, rng));
    expect(autoEquip(s)).toBeGreaterThan(0);
    expect(autoEquip(s)).toBe(0);
  });
});
