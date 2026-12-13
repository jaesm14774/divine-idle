import { describe, expect, it } from "vitest";
import { hitTier } from "../src/ui/vfx/feel";
import { readFileSync } from "node:fs";

describe("hit tiers", () => {
  it("chip hits stay small, big bites get louder", () => {
    expect(hitTier(10, 1000)).toBe(0);
    expect(hitTier(79, 1000)).toBe(0);
    expect(hitTier(80, 1000)).toBe(1);
    expect(hitTier(219, 1000)).toBe(1);
    expect(hitTier(220, 1000)).toBe(2);
    expect(hitTier(5000, 1000)).toBe(2);
  });
  it("bad input never counts as a heavy hit", () => {
    expect(hitTier(0, 1000)).toBe(0);
    expect(hitTier(-5, 1000)).toBe(0);
    expect(hitTier(100, 0)).toBe(0);
    expect(hitTier(Number.NaN, 1000)).toBe(0);
  });
});

describe("cinematic wiring", () => {
  const view = readFileSync("src/ui/arena-view.ts", "utf8");
  const app = readFileSync("src/ui/app.ts", "utf8");
  const css = readFileSync("src/style.css", "utf8");
  it("slow motion slows both the battle clock and the effect clock", () => {
    expect(app).toMatch(/se\.update\(dt \* this\.view\.timeScale\(\)/);
    expect(view).toMatch(/stepDt = .*\* this\.timeScale\(\)/);
  });
  it("slow motion and the letterbox are skipped on fast-forward and reduced motion", () => {
    const slow = view.slice(view.indexOf("private slowmo("), view.indexOf("private ascend("));
    expect(slow).toMatch(/this\.reduced \|\| this\.speed > 1/);
  });
  it("every new number style has its keyframes", () => {
    for (const k of ["pop-arc", "pop-crit-arc", "pop-heavy", "stamp"]) expect(css).toContain(`@keyframes ${k} `);
  });
});
