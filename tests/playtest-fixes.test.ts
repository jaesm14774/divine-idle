// Bugs the playtesters hit on 2026-12-13; each test pins one fix.
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { oneClickDaily } from "../src/core/bulk";
import { ULT } from "../src/core/divine";
import { createState, prestige } from "../src/core/game";
import { applyOmen } from "../src/core/modes/omen";
import { Rng } from "../src/core/rng";
import { synergies } from "../src/core/strategy";
import { B } from "../src/core/balance";
import { shortName } from "../src/ui/names";

describe("playtest fixes", () => {
  it("妖魔 resonance names its faction (no 'undefined陣營')", () => {
    const sy = synergies(["h_thor", "h_niumowang", "h_xingtian", "h_daji", null]);
    for (const x of sy) expect(x.need, x.id).not.toContain("undefined");
    expect(sy.some((x) => x.need.startsWith("妖陣營"))).toBe(true);
  });

  it("a phoenix caught with a full 神通 gauge still pays, as 神威", () => {
    const s = createState(7, 0); s.maxCleared = 30; s.cleared = 30;
    const b = new Battle(s, 31, new Rng(1));
    if (!b.ult) return; // no 神通 in this team: nothing to check
    b.ult.gauge = ULT.max;
    const before = b.allies.map((u) => u.spirit ?? 0);
    const r = applyOmen(s, b, "ult");
    expect(r.lines.join("")).not.toContain("+0");
    expect(b.allies.some((u, i) => u.alive && (u.spirit ?? 0) > (before[i] ?? 0) || (before[i] ?? 0) >= 100)).toBe(true);
  });

  it("輪迴 clears a 奇遇 buff instead of carrying it into the next life", () => {
    const s = createState(7, 0);
    s.cleared = s.maxCleared = B.prestigeMinStage;
    s.adventure.buff = { atk: 0.2, hp: 0, gold: 0, until: B.prestigeMinStage + 5, name: "測試" };
    expect(prestige(s).ok).toBe(true);
    expect(s.adventure.buff).toBeNull();
  });

  it("一鍵日常 keeps one entry per dungeon that still has a new floor to push", () => {
    const s = createState(7, 0);
    s.maxCleared = s.cleared = 120;
    for (const d of B.dungeons) s.dungeon.cleared[d.id] = 3;
    oneClickDaily(s, 1_000_000, new Rng(2));
    for (const d of B.dungeons) expect(B.dungeonEntriesPerDay - (s.dungeon.used[d.id] ?? 0), d.id).toBe(1);
    // a finished dungeon is swept to the last try
    const t = createState(7, 0);
    t.maxCleared = t.cleared = 120;
    for (const d of B.dungeons) t.dungeon.cleared[d.id] = B.dungeonLevels;
    oneClickDaily(t, 1_000_000, new Rng(2));
    for (const d of B.dungeons) expect(t.dungeon.used[d.id] ?? 0, d.id).toBe(B.dungeonEntriesPerDay);
  });

  it("short names keep the name after the title and mark any cut", () => {
    expect(shortName("齊天大聖・孫悟空", 6)).toBe("孫悟空");
    expect(shortName("伏魔金剛羅漢", 6)).toBe("伏魔金剛羅漢");
    expect(shortName("天罡八卦鎖魂陣")).toBe("天罡八卦…");
    expect(shortName("雷擊")).toBe("雷擊");
  });
});
