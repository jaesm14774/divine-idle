// 對策章原型: one decisive rule per stage in the prototype chapter, shown before the fight, and 自動找打法 only suggests there
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { Rng } from "../src/core/rng";
import { PROTO, RULES, answerers, needsOf, protoStage, ruleOf } from "../src/core/proto";
import { planIsPlayers } from "../src/core/autoteam";
import { team } from "./counter_lib";

// the prototype is switched off in the game (Dec 14, see GAME_DESIGN §3.11); these tests switch it on to keep it working
const chapters = [...PROTO.chapters];
beforeEach(() => { PROTO.chapters = [1]; });
afterEach(() => { PROTO.chapters = [...chapters]; });
const comp = ["h_lingui", "h_yujian", "h_fenyu", "h_guanyin", "h_yunjie"];

describe("對策章原型 (off in the game, kept switchable)", () => {
  it("gives every non-boss stage of chapter 2 one rule, and nothing elsewhere", () => {
    for (let st = 31; st <= 59; st++) {
      if (st % 10 === 0) continue; // boss stages keep their boss
      const r = ruleOf(st);
      expect(r, `stage ${st}`).not.toBeNull();
      expect(RULES[r!]).toBeTruthy();
    }
    expect(ruleOf(32)).toBe("thorns");
    expect(ruleOf(33)).toBe("silence");
    for (const st of [5, 29, 30, 40, 50, 60, 61, 90]) expect(ruleOf(st), `stage ${st}`).toBeNull();
  });

  it("the flag off leaves the stage as it was", () => {
    const hp = () => new Battle(team(comp, 40), 32, new Rng(5)).enemies.reduce((a, e) => a + e.maxHp, 0);
    const on = hp();
    PROTO.chapters = [];
    expect(protoStage(32)).toBe(false);
    expect(ruleOf(32)).toBeNull();
    const off = hp();
    expect(on).toBeCloseTo(off * PROTO.hp, -1);
    expect(new Battle(team(comp, 40), 32, new Rng(5)).rule).toBeNull();
  });

  it("the water ghost charges a team-wide drowning spell under its rule", () => {
    const b = new Battle(team(comp, 40), 33, new Rng(5));
    expect(b.rule).toBe("silence");
    const ghost = b.enemies.find((e) => e.skill?.def.id === "em_nihun_all");
    expect(ghost?.windupLen).toBe(PROTO.silenceWindup);
  });

  it("names the gods that answer the rule", () => {
    const dots = comp.filter((id) => needsOf(id).has("dot"));
    expect(answerers(comp, "thorns")).toEqual(dots);
    expect(answerers([null, ...comp], "decoy").every((id) => needsOf(id).has("aoe"))).toBe(true);
  });

  it("leaves the choice to the player on rule and boss walls of the prototype chapter", () => {
    expect(planIsPlayers(32)).toBe(true);
    expect(planIsPlayers(40)).toBe(true);
    expect(planIsPlayers(5)).toBe(false);
    expect(planIsPlayers(10)).toBe(false);
    PROTO.chapters = [];
    expect(planIsPlayers(32)).toBe(false);
  });
});
