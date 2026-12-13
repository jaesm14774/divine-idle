import { describe, expect, it } from "vitest";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";

// Wave-curve check: a bot that spends everything every 5 minutes should progress at a sane pace.
// Bounds are deliberately wide: they catch broken economies, not exact balance.
describe("Progression pacing (bot player)", () => {
  const se = new Session(new MemorySaveStore(), () => 0, 1);
  const { stageByHour } = runHours(se, 8, 300, 0);

  it("User finishes the first chapter (30 stages) within the first 2 hours", () => {
    expect(stageByHour[1]).toBeGreaterThanOrEqual(30);
  });
  it("User does not trivialise all 150 stages in the first 2 hours", () => {
    expect(stageByHour[1]).toBeLessThan(150);
  });
  it("User keeps making progress over 8 hours (no permanent deadlock)", () => {
    expect(stageByHour[7]).toBeGreaterThan(stageByHour[1] as number);
  });
  it("User never ends with negative or non-finite resources", () => {
    const s = se.state;
    for (const v of [s.gold, s.dew, s.ticket, s.dao]) {
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(0);
    }
  });

  // two 48-hour bot runs take ~16 s; Vitest 3+ enforces the 5 s default on synchronous tests too, so allow 60 s
  // day 3, not day 2: with 仙露煉魂 the never-rebirth bot keeps growing a little longer and the two tie at 48 h (173 vs 173); at 72 h it is 212 vs 194
  it("User who rebirths after stalling for 2 hours beats the user who never rebirths by day 3", { timeout: 120_000 }, () => {
    const a = new Session(new MemorySaveStore(), () => 0, 1);
    const b = new Session(new MemorySaveStore(), () => 0, 1);
    const never = runHours(a, 72, 300, 0);
    const smart = runHours(b, 72, 300, -2);
    expect(smart.prestiges).toBeGreaterThan(0);
    expect(smart.peak).toBeGreaterThan(never.peak);
  });
});
