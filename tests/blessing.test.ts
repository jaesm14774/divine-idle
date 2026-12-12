import { describe, expect, it } from "vitest";
import { BLESS_BONUS, BLESS_FACTIONS, blessedFaction, blessedOn, blessingFor } from "../src/core/blessing";
import { HEROES } from "../src/core/data";
import { heroStats } from "../src/core/formulas";
import { createState } from "../src/core/game";

describe("每日祝福", () => {
  it("rotates through all five factions, one per day, and repeats weekly-ish (every 5 days)", () => {
    const s = createState(1, 0);
    const seen: string[] = [];
    for (let d = 100; d < 105; d++) { s.daily.day = d; seen.push(blessedFaction(s)); }
    expect(new Set(seen).size).toBe(BLESS_FACTIONS.length);
    s.daily.day = 105; expect(blessedFaction(s)).toBe(seen[0]);
    expect(blessedOn(s, 1)).toBe(blessedFaction({ ...s, daily: { ...s.daily, day: 106 } }));
  });
  it("only the blessed faction's gods get the bonus, and it raises attack and HP but not defence", () => {
    const s = createState(1, 0); s.daily.day = 100;
    const f = blessedFaction(s);
    const inF = HEROES.find((h) => h.faction === f)!, other = HEROES.find((h) => h.faction !== f)!;
    for (const h of [inF, other]) s.heroes[h.id] ??= { level: 60, star: 0, rank: 0, shards: 0 };
    s.heroes[inF.id]!.level = 60; s.heroes[other.id]!.level = 60;
    expect(blessingFor(s, inF.id)).toBe(BLESS_BONUS);
    expect(blessingFor(s, other.id)).toBe(0);
    const on = heroStats(s, inF.id);
    s.daily.day = 101; // another faction is blessed now
    const off = heroStats(s, inF.id);
    expect(blessedFaction(s)).not.toBe(f);
    expect(on.atk).toBeGreaterThan(off.atk); expect(on.hp).toBeGreaterThan(off.hp); expect(on.def).toBe(off.def);
  });
  it("a hostile day value cannot break it", () => {
    const s = createState(1, 0);
    for (const d of [-7, 0, 1e15, 2.5, NaN, Infinity, -Infinity]) { s.daily.day = d; expect(BLESS_FACTIONS).toContain(blessedFaction(s)); }
  });
});
