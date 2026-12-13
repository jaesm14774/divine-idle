import { describe, expect, it } from "vitest";
import { dailyAgenda } from "../src/core/agenda";
import { B } from "../src/core/balance";
import { applyOffline, createState } from "../src/core/game";
import { offlineCapHours } from "../src/core/formulas";
import { rollDays } from "../src/core/modes/daily";
import { Rng } from "../src/core/rng";

const DAY = 86_400_000;
const HOUR = 3_600_000;

describe("今日行程 (daily agenda)", () => {
  it("User on a fresh day Then the agenda lists the open daily modes and something to collect, without changing the save", () => {
    const s = createState(1, 0); s.cleared = 30; s.maxCleared = 30;
    const now = 3 * DAY + HOUR; rollDays(s, now);
    const before = JSON.stringify(s);
    const a = dailyAgenda(s, now);
    expect(JSON.stringify(s)).toBe(before);
    const keys = a.items.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["boss", "tower", "dungeon", "arena"]));
    expect(a.collect).toBe(true);
    expect(a.points).toBe(0);
    expect(a.maxPoints).toBe(Math.max(...B.daily.milestones.map((m) => m.pts)));
  });
  it("User before stage 8 Then the world boss is not on the list", () => {
    const s = createState(1, 0); s.cleared = 3; s.maxCleared = 3;
    expect(dailyAgenda(s, DAY).items.some((x) => x.key === "boss")).toBe(false);
  });
  it("User who finished today's tower task Then it leaves the list", () => {
    const s = createState(1, 0);
    const now = 2 * DAY; rollDays(s, now);
    s.daily.progress.tower = 3;
    expect(dailyAgenda(s, now).items.some((x) => x.key === "tower")).toBe(false);
  });
});

describe("離線結算說明 (offline result explains itself)", () => {
  it("User away longer than the cap Then the reward says how long they were away, the cap and the efficiency", () => {
    const s = createState(1, 0); s.cleared = 20; s.savedAt = 0;
    const cap = offlineCapHours(s);
    const r = applyOffline(s, (cap + 5) * HOUR, new Rng(5))!;
    expect(r.away).toBe((cap + 5) * 3600);
    expect(r.capHours).toBe(cap);
    expect(r.efficiency).toBe(B.offlineEfficiency);
    expect(r.seconds).toBe(cap * 3600);
    expect(r.capped).toBe(true);
  });
});
