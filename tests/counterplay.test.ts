// Evidence that the stages are puzzles and not only number checks: the SAME team (same heroes, levels, gear) is run against a
// monster gauntlet twice, once with the default tactic and once with the tactic that answers the monster's trait.
// If the trait mattered, there is a band of team strength where the answer wins clearly more often than the default.
// Scope (honest): these cover the six traits that a persistent tactic answers (回春, 水咒, 咒羽, 守護, 吞噬, 凝視).
// The other nine traits are covered mechanically in traits.test.ts; their composition counters (area skills, burns, cleanse) were
// NOT shown to move win rates beyond the noise of team-composition differences (see docs/GAME_DESIGN.md).
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { Rng } from "../src/core/rng";
import { SINGLE, gauntlet, team, winCount, type Tac } from "./counter_lib";

const T = (focus: Tac["focus"], holdStun = false): Tac => ({ focus, holdStun });
const rep = (id: string, n: number) => Array<string>(n).fill(id);
const waves = (...w: string[][]) => w;

interface Case { name: string; g: ReturnType<typeof gauntlet>; naive: Tac; answer: Tac; from: number; to: number }
const cases: Case[] = [
  { name: "回春 → 後排優先", naive: T("front"), answer: T("back"), from: 20, to: 46,
    g: gauntlet(waves(["e_xiaogui", "e_huyao", "e_xiaogui"], ["e_xiaogui", "e_shanxiao", "e_huyao", "e_huyao"], ["e_shanxiao", "e_shanxiao", "e_xiaogui", "e_huyao", "e_huyao"]), 40) },
  { name: "水咒 → 威脅優先", naive: T("front"), answer: T("threat"), from: 24, to: 40,
    g: gauntlet(waves(["e_goushou", "e_shuigui", "e_goushou"], ["e_goushou", "e_kulou", "e_shuigui", "e_shuigui"], ["e_kulou", "e_goushou", "e_goushou", "e_shuigui", "e_shuigui"]), 40) },
  { name: "咒羽 → 威脅優先", naive: T("front"), answer: T("threat"), from: 22, to: 38,
    g: gauntlet(waves(["e_yunwu", "e_duoyu", "e_yunwu"], ["e_yunwu", "e_shimo", "e_duoyu", "e_duoyu"], ["e_yunwu", "e_yunwu", "e_shimo", "e_duoyu", "e_duoyu"]), 40) },
  { name: "守護 → 後排優先", naive: T("front"), answer: T("back"), from: 8, to: 30,
    g: gauntlet(waves(["e_yunwu", "e_shimo", "e_yunwu"], ["e_yunwu", "e_yunwu", "e_shimo", "e_shimo"], ["e_yunwu", "e_yunwu", "e_yunwu", "e_shimo", "e_shimo"]), 40) },
  { name: "吞噬 → 威脅優先", naive: T("front"), answer: T("threat"), from: 18, to: 34,
    g: gauntlet(waves(["e_hundun", "e_hundun", "e_shihun"], ["e_hundun", "e_hundun", "e_shihun", "e_shihun"], ["e_hundun", "e_hundun", "e_hundun", "e_shihun", "e_shihun"]), 40) },
  { name: "凝視 → 威脅優先", naive: T("front"), answer: T("threat"), from: 46, to: 74,
    g: gauntlet(waves(["e_hundun", "e_motong", "e_motong"], ["e_hundun", "e_hundun", "e_motong", "e_motong"], ["e_hundun", "e_shihun", "e_motong", "e_motong", "e_motong"]), 70) },
];

describe("同戰力、不同戰術：特性真的會決定勝負", () => {
  for (const c of cases) {
    it(`${c.name}: there is a strength where the answer wins at least 5 more of 12 fights than the default`, () => {
      const rows: { L: number; naive: number; answer: number }[] = [];
      for (let L = c.from; L <= c.to; L += 1) rows.push({ L, naive: winCount(c.g, SINGLE, L, c.naive), answer: winCount(c.g, SINGLE, L, c.answer) });
      const band = rows.filter((r) => r.answer - r.naive >= 5);
      expect(band.length, JSON.stringify(rows)).toBeGreaterThanOrEqual(1);
      // never a trap: the answer is not clearly worse anywhere in the range
      for (const r of rows) expect(r.answer, `L${r.L}`).toBeGreaterThanOrEqual(r.naive - 1);
    });
  }

  it("自動斷招: stun gods interrupt charging casters on their own, and the old hold flag changes nothing", () => {
    const g = cases[5]!.g;
    let interrupts = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const b = new Battle(team(SINGLE, 64), 1, new Rng(seed), { ...g, waves: g.waves.map((x) => x.map((f) => ({ ...f, stats: { ...f.stats } }))) });
      b.runToEnd();
      interrupts += b.events.filter((e) => e.kind === "interrupt").length;
    }
    expect(interrupts).toBeGreaterThan(0);
    for (const L of [56, 64, 72]) expect(winCount(g, SINGLE, L, T("front", true))).toBe(winCount(g, SINGLE, L, T("front", false)));
    void rep;
  });

  it("自動斷招: silence gods (雅典娜, 奧丁, 妲己) break charges too, not only stun gods", () => {
    const g = cases[5]!.g;
    const SILENCE = ["h_lingui", "h_athena", "h_odin", "h_daji", "h_yunjie"];
    let interrupts = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const b = new Battle(team(SILENCE, 64), 1, new Rng(seed), { ...g, waves: g.waves.map((x) => x.map((f) => ({ ...f, stats: { ...f.stats } }))) });
      b.runToEnd();
      interrupts += b.events.filter((e) => e.kind === "interrupt").length;
    }
    expect(interrupts).toBeGreaterThan(0);
  });
});
