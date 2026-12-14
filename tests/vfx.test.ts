// Smoke test for the battle VFX: every skill recipe must run on a mock canvas without throwing, call land() for every
// target (so damage numbers always appear), and finish (no effect is left running forever).
// This checks that nothing crashes or hangs. It says nothing about how the effects LOOK; use /?fxlab for that.
import { describe, expect, it } from "vitest";

const mockCtx = (): CanvasRenderingContext2D => {
  const store: Record<string, unknown> = {};
  return new Proxy(store, {
    get: (t, k: string) => (k === "createLinearGradient" || k === "createRadialGradient" ? () => ({ addColorStop() {} }) : k === "canvas" ? { width: 400, height: 380 } : k in t ? t[k] : () => {}),
    set: (t, k: string, v) => { t[k] = v; return true; },
  }) as unknown as CanvasRenderingContext2D;
};
(globalThis as unknown as { document: unknown }).document = { createElement: () => ({ width: 0, height: 0, getContext: () => mockCtx() }) };

import { Vfx, type Pt } from "../src/ui/vfx/engine";
import { RECIPES, basicBolt, basicSlash, castCircleFx, deathFx, dotFx, healFx, hitFx, shieldFx, stunFx, ultFx, type FxCtx } from "../src/ui/vfx/recipes";
import type { Faction } from "../src/core/types";

const ally: Pt[] = [{ x: 158, y: 160 }, { x: 98, y: 90 }, { x: 98, y: 236 }, { x: 46, y: 124 }, { x: 46, y: 214 }];
const foe: Pt[] = [{ x: 240, y: 160 }, { x: 290, y: 90 }, { x: 290, y: 236 }, { x: 338, y: 124 }, { x: 338, y: 214 }];
const SINGLE = new Set(["s_leiding_a", "s_banruo_a", "s_puti_a", "s_panguan_a", "s_yecha_a"]);
const ONE_ALLY = new Set(["s_duee_a", "s_yinhun_a"]);
const SELF = new Set(["s_fumo_a", "s_lingui_a"]);
const MATES = new Set(["s_yaochi_a", "s_yunjie_a", "s_danlu_a"]);

function run(v: Vfx, secs: number): void {
  for (let i = 0; i < secs * 60; i++) { v.update(1 / 60); if (i % 5 === 0) v.draw(); }
}
function make(): Vfx {
  const v = new Vfx(); v.seed(11);
  v.attach(mockCtx(), mockCtx(), 400, 380, 1);
  return v;
}

describe("skill VFX recipes", () => {
  for (const id of Object.keys(RECIPES)) {
    it(`${id} lands every target and finishes`, () => {
      const v = make();
      const tgts = SINGLE.has(id) ? [foe[0] as Pt] : ONE_ALLY.has(id) ? [ally[1] as Pt] : SELF.has(id) ? [ally[0] as Pt] : MATES.has(id) ? ally : foe;
      const landed = new Set<number>();
      const ctx: FxCtx = { v, from: ally[0] as Pt, tgts, foes: foe, mates: ally, faction: "tian", dir: 1, W: 400, H: 380, land: (i) => landed.add(i), dash: () => {} };
      const dur = (RECIPES[id] as (c: FxCtx) => number)(ctx);
      expect(dur).toBeGreaterThan(0.5);
      expect(dur).toBeLessThan(3.5);
      run(v, dur + 3);
      expect([...landed].sort()).toEqual(tgts.map((_, i) => i));
      expect(v.busy).toBe(false);
    });
  }

  it("generic effects for every faction run and finish", () => {
    const v = make();
    for (const f of ["tian", "fan", "xuan", "you", "yao"] as Faction[]) {
      let arrived = 0;
      basicSlash(v, foe[0] as Pt, f, 1, false); basicSlash(v, foe[1] as Pt, f, -1, true);
      basicBolt(v, ally[0] as Pt, foe[0] as Pt, f, 0.3, () => arrived++);
      hitFx(v, foe[0] as Pt, f, false, 1); hitFx(v, foe[0] as Pt, f, true, -1);
      healFx(v, ally[0] as Pt); shieldFx(v, ally[1] as Pt); stunFx(v, foe[0] as Pt); dotFx(v, foe[1] as Pt, f); deathFx(v, foe[2] as Pt, f, f === "yao");
      run(v, 4);
      expect(arrived).toBe(1);
    }
    expect(v.busy).toBe(false);
  });

  it("bespoke faction ultimates (ultFx) and castCircleFx run cleanly and finish", () => {
    const v = make();
    for (const f of ["tian", "fan", "xuan", "you"] as Faction[]) {
      castCircleFx(v, ally[0] as Pt, f);
      ultFx(v, f, foe, ally, 400, 380);
      run(v, 3.5);
      expect(v.busy).toBe(false);
    }
  });

  it("ultFx with no live target (all foes already dead) does not throw", () => {
    const v = make();
    for (const f of ["tian", "fan", "xuan", "you", "yao"] as Faction[]) {
      expect(() => { ultFx(v, f, [], ally, 400, 380); run(v, 3.5); }).not.toThrow();
    }
    expect(v.busy).toBe(false);
  });

  it("is deterministic for a seed", () => {
    const snap = (): string => {
      const v = make();
      const ctx: FxCtx = { v, from: ally[0] as Pt, tgts: foe, foes: foe, mates: ally, faction: "tian", dir: 1, W: 400, H: 380, land: () => {} };
      (RECIPES.s_yujian_a as (c: FxCtx) => number)(ctx);
      run(v, 1.2);
      return JSON.stringify([v.t.toFixed(3), v.rng.next().toFixed(6)]);
    };
    expect(snap()).toBe(snap());
  });

  it("caps particles so a 5-target AoE cannot run away", () => {
    const v = make();
    for (let i = 0; i < 40; i++) hitFx(v, foe[i % 5] as Pt, "you", true, 1);
    const ctx: FxCtx = { v, from: ally[0] as Pt, tgts: foe, foes: foe, mates: ally, faction: "you", dir: 1, W: 400, H: 380, land: () => {} };
    (RECIPES.s_fenyu_a as (c: FxCtx) => number)(ctx);
    run(v, 1.0);
    const parts = (v as unknown as { parts: unknown[] }).parts.length;
    expect(parts).toBeLessThanOrEqual(900);
  });
});

describe("light budget", () => {
  it("dims a flare stacked on another one and when the screen is already busy", () => {
    const v = make();
    const first = v.lightBudget(100, 100), second = v.lightBudget(105, 100), far = v.lightBudget(300, 300);
    expect(first).toBe(1);
    expect(second).toBeLessThan(first);
    expect(far).toBe(1);
    for (let i = 0; i < 30; i++) v.add(1, "front", () => {});
    expect(v.lightBudget(10, 300)).toBeLessThan(0.6);
    expect(v.lightBudget(10, 300)).toBeGreaterThanOrEqual(0.15);
  });
});

describe("hidden arena", () => {
  it("drawing into a zero-size canvas (arena tab hidden) does not throw", () => {
    const v = new Vfx(); v.seed(1);
    v.attach(mockCtx(), mockCtx(), 0, 0, 1);
    hitFx(v, { x: 10, y: 10 }, "tian", true, 1);
    expect(() => { v.update(0.1); v.draw(); }).not.toThrow();
  });
});

import { ALL_RECIPES, RECIPES_X } from "../src/ui/vfx/recipes-x";
import heroesJson from "../src/data/heroes.json";
import skillsJson from "../src/data/skills.json";

describe("2D recipes for the cross-pantheon heroes (no-WebGL devices)", () => {
  const skills = new Map((skillsJson as Array<{ id: string; effects: Array<{ target: string }> }>).map((s) => [s.id, s]));
  /** the units the battle would report for a cast: enemies first, then allies, as the effect targets say */
  const targetsOf = (id: string): Pt[] => {
    const tg = new Set((skills.get(id)?.effects ?? []).map((e) => e.target));
    const out: Pt[] = [];
    if (tg.has("enemy_all")) out.push(...foe); else if (tg.has("enemy_row") || tg.has("enemy_line")) out.push(foe[0] as Pt, foe[1] as Pt); else if (tg.has("enemy_one") || tg.has("enemy_back")) out.push(foe[0] as Pt);
    if (tg.has("ally_all")) out.push(...ally); else if (tg.has("self") || tg.has("ally_lowhp")) out.push(ally[0] as Pt);
    return out;
  };

  it("every hero's active skill has a 2D recipe", () => {
    for (const h of heroesJson as Array<{ id: string; active: string }>) expect(ALL_RECIPES[h.active], `${h.id} ${h.active}`).toBeTypeOf("function");
  });

  for (const id of Object.keys(RECIPES_X)) {
    it(`${id} lands every target and finishes`, () => {
      const v = make();
      const tgts = targetsOf(id);
      expect(tgts.length).toBeGreaterThan(0);
      const landed = new Set<number>();
      const ctx: FxCtx = { v, from: ally[0] as Pt, tgts, foes: foe, mates: ally, faction: "tian", dir: 1, W: 400, H: 380, land: (i) => landed.add(i), dash: () => {} };
      const dur = (RECIPES_X[id] as (c: FxCtx) => number)(ctx);
      expect(dur).toBeGreaterThan(0.5);
      expect(dur).toBeLessThan(3.5);
      run(v, dur + 3);
      expect([...landed].sort((a, b) => a - b)).toEqual(tgts.map((_, i) => i));
      expect(v.busy).toBe(false);
    });
  }

  it("a recipe also lands a lone ally or a lone foe it was not built around", () => {
    for (const id of Object.keys(RECIPES_X)) for (const tgts of [[foe[2] as Pt], [ally[3] as Pt]]) {
      const v = make(); const landed = new Set<number>();
      (RECIPES_X[id] as (c: FxCtx) => number)({ v, from: ally[0] as Pt, tgts, foes: foe, mates: ally, faction: "you", dir: 1, W: 400, H: 380, land: (i) => landed.add(i) });
      run(v, 6);
      expect([...landed], id).toEqual([0]);
      expect(v.busy).toBe(false);
    }
  });

  it("stays under the particle cap with five targets", () => {
    for (const id of Object.keys(RECIPES_X)) {
      const v = make();
      (RECIPES_X[id] as (c: FxCtx) => number)({ v, from: ally[0] as Pt, tgts: [...foe, ...ally], foes: foe, mates: ally, faction: "yao", dir: 1, W: 400, H: 380, land: () => {} });
      for (let i = 0; i < 90; i++) { v.update(1 / 60); expect((v as unknown as { parts: unknown[] }).parts.length).toBeLessThanOrEqual(900); }
    }
  });
});
