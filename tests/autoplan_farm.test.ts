import { describe, expect, it } from "vitest";
import { runAutoPlan, trial } from "../src/core/autoteam";
import { HEROES, heroById } from "../src/core/data";
import { createState } from "../src/core/game";
import { FORMATIONS, arrange, formationById } from "../src/core/formation";

const SEEDS = [101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157];
const TEAM = ["h_tongtian", "h_yinhun", "h_niumowang", "h_yunjie", "h_zeus"];

// a fielded five at lv and a thin bench (one SR half-raised), like the live save of playtest round 18
function save(wall: number, lv: number) {
  const s = createState(1, 0);
  s.maxCleared = s.cleared = wall - 1;
  const rank = Math.max(0, Math.ceil((lv - 20) / 20));
  for (const h of HEROES) {
    const l = TEAM.includes(h.id) ? lv : h.id === "h_leiding" ? Math.round(lv * 0.64) : Math.max(1, Math.round(lv * 0.3));
    s.heroes[h.id] = { level: l, rank, star: 3, shards: 0 } as never;
  }
  s.formation = [...FORMATIONS].reverse().find((f) => s.maxCleared >= f.unlock)!.id;
  s.team = arrange(TEAM, formationById.get(s.formation)!, ((id: string) => heroById.get(id)!.role) as never) as never;
  return s;
}
const farmWins = (s: ReturnType<typeof save>) => trial(s, s.team, s.cleared, SEEDS, { formation: s.formation, focus: s.tactic.focus }).wins;

describe("自動找打法 keeps the farm stage", () => {
  it("does not field a wall plan that may still lose the wall and farms the stage before it worse", () => {
    const s = save(104, 140);
    const before = farmWins(s);
    const r = runAutoPlan(s);
    if (r.applied && !/贏 \d+ → (1[0-2])）/.test(r.msg)) expect(farmWins(s)).toBeGreaterThanOrEqual(Math.min(before, SEEDS.length - 2));
    expect(r.applied).toBe(false); // the 0 → 3 swap of 霆鼓雷童子 for 幽泉引魂使 cost a farm win
  });
});
