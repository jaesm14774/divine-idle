import { describe, expect, it } from "vitest";
import { Session } from "../src/core/session";
import { MemorySaveStore } from "../src/core/save";

describe("Session.hold", () => {
  it("pauses the battle clock for the held real seconds, then resumes", () => {
    const se = new Session(new MemorySaveStore(), () => 0, 1);
    const t0 = se.battle.t;
    se.hold(2);
    se.update(1); se.update(0.9);
    expect(se.battle.t).toBe(t0);
    se.update(0.2); se.update(1);
    expect(se.battle.t).toBeGreaterThan(t0);
  });
  it("caps a hold at five seconds", () => {
    const se = new Session(new MemorySaveStore(), () => 0, 1);
    const t0 = se.battle.t;
    se.hold(60);
    for (let i = 0; i < 6; i++) se.update(1);
    se.update(1);
    expect(se.battle.t).toBeGreaterThan(t0);
  });
});
