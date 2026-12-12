import { describe, expect, it } from "vitest";
import { CODEX_BONUS_PER, GOALS, claimAllGoals, claimGoal, codexBonus, goalById, goalProgress, hasReadyGoal, isReady, readyGoals } from "../src/core/codex";
import { HEROES } from "../src/core/data";
import { createState, prestige } from "../src/core/game";
import { heroStats } from "../src/core/formulas";
import { oneClickDaily } from "../src/core/bulk";
import { Rng } from "../src/core/rng";
import { MemorySaveStore, deserialize, normalize, serialize } from "../src/core/save";
import { Session } from "../src/core/session";

const give = (s: ReturnType<typeof createState>, ids: string[]) => { for (const id of ids) s.heroes[id] ??= { level: 1, star: 0, rank: 0, shards: 0 }; };

describe("圖鑑與成就", () => {
  it("every goal is well formed: unique id, positive need, a real reward, thresholds rise inside a section", () => {
    expect(new Set(GOALS.map((g) => g.id)).size).toBe(GOALS.length);
    for (const g of GOALS) {
      expect(g.need, g.id).toBeGreaterThan(0);
      expect((g.reward.gold ?? 0) + (g.reward.dew ?? 0) + (g.reward.ticket ?? 0), g.id).toBeGreaterThan(0);
    }
    const prefix = (id: string) => id.replace(/_\d+$/, "");
    for (const p of new Set(GOALS.map((g) => prefix(g.id)))) {
      const needs = GOALS.filter((g) => prefix(g.id) === p).map((g) => g.need);
      expect(needs, p).toEqual([...needs].sort((a, b) => a - b));
    }
  });

  it("User with a brand-new save has nothing to claim and no bonus", () => {
    const s = createState(1, 0);
    expect(hasReadyGoal(s)).toBe(false);
    expect(claimAllGoals(s).ok).toBe(false);
    expect(codexBonus(s)).toBe(0);
  });

  it("User's version 4 save that already cleared 200 stages opens the tab with the whole history counted", () => {
    const s = createState(1, 0);
    s.maxCleared = 200; s.stats.kills = 6000; s.stats.bossKills = 25; s.gacha.total = 120; s.tower.best = 30; s.arena.wins = 22; s.prestige.count = 3;
    const v4 = JSON.parse(serialize(s)); delete v4.codex; v4.version = 4;
    const back = deserialize(JSON.stringify(v4), 0)!;
    expect(back.version).toBe(11);
    expect(back.codex.claimed).toEqual([]);
    const ready = readyGoals(back).map((g) => g.id);
    for (const id of ["ach_stage_200", "ach_kill_5000", "ach_boss_20", "ach_pull_100", "ach_tower_25", "ach_arena_20", "ach_rebirth_3"]) expect(ready, id).toContain(id);
    expect(ready).not.toContain("ach_kill_20000");
    expect(ready).not.toContain("ach_stage_300");
  });

  it("User claims a goal once: the reward is paid once and a second tap does nothing", () => {
    const s = createState(1, 0); s.maxCleared = 12;
    const dew = s.dew;
    const r = claimGoal(s, "ach_stage_10");
    expect(r.ok).toBe(true);
    expect(s.dew).toBe(dew + (goalById.get("ach_stage_10")!.reward.dew ?? 0));
    const again = claimGoal(s, "ach_stage_10");
    expect(again.ok).toBe(false);
    expect(s.dew).toBe(dew + (goalById.get("ach_stage_10")!.reward.dew ?? 0));
    expect(claimGoal(s, "ach_stage_30").ok).toBe(false); // not reached yet
    expect(claimGoal(s, "nope").ok).toBe(false);
  });

  it("User collecting a whole faction unlocks its tiers one by one and the claim-all button pays them in one go", () => {
    const s = createState(1, 0);
    const tian = HEROES.filter((h) => h.faction === "tian").map((h) => h.id);
    give(s, tian.filter((id) => !s.heroes[id]).slice(0, 1)); // the starting team already holds one 天界 god, so this makes two
    expect(readyGoals(s).map((g) => g.id)).toContain("cx_tian_2");
    expect(readyGoals(s).map((g) => g.id)).not.toContain("cx_tian_3");
    give(s, tian);
    const before = { dew: s.dew, ticket: s.ticket };
    const r = claimAllGoals(s);
    expect(r.ok).toBe(true);
    expect(s.dew).toBeGreaterThan(before.dew);
    for (const id of ["cx_tian_2", "cx_tian_3", `cx_tian_${tian.length}`]) expect(s.codex.claimed).toContain(id);
    expect(claimAllGoals(s).ok).toBe(false); // nothing left
  });

  it("User's claimed 圖鑑 goals raise every god's attack and HP for good, and achievements do not", () => {
    const s = createState(1, 0); s.heroes.h_yunjie!.level = 60; // at level 1 a tiny % rounds away
    const base = heroStats(s, "h_yunjie");
    s.maxCleared = 30; claimGoal(s, "ach_stage_10");
    expect(codexBonus(s)).toBe(0);
    expect(heroStats(s, "h_yunjie").atk).toBe(base.atk);
    const tian = HEROES.filter((h) => h.faction === "tian").map((h) => h.id);
    give(s, tian.filter((id) => !s.heroes[id]).slice(0, 1)); claimGoal(s, "cx_tian_2");
    expect(codexBonus(s)).toBeCloseTo(CODEX_BONUS_PER, 6);
    const up = heroStats(s, "h_yunjie");
    expect(up.atk).toBeGreaterThan(base.atk); expect(up.hp).toBeGreaterThan(base.hp);
    expect(up.def).toBe(base.def);
  });

  it("User starting a new 輪迴 keeps every claim and the permanent bonus", () => {
    const s = createState(1, 0);
    const tian = HEROES.filter((h) => h.faction === "tian").map((h) => h.id);
    give(s, tian.filter((id) => !s.heroes[id]).slice(0, 1)); claimGoal(s, "cx_tian_2"); s.maxCleared = 100; claimGoal(s, "ach_stage_100");
    s.cleared = 100; // prestige needs the minimum stage
    const before = [...s.codex.claimed];
    const r = prestige(s);
    expect(r.ok).toBe(true);
    expect(s.codex.claimed).toEqual(before);
    expect(codexBonus(s)).toBeGreaterThan(0);
    expect(goalProgress(s, goalById.get("ach_stage_100")!)).toBe(100); // maxCleared is a history, 輪迴 does not erase it
  });

  it("A hostile claim list is cleaned: unknown ids dropped, duplicates removed, wrong types ignored", () => {
    const real = createState(1, 0); real.maxCleared = 10; give(real, HEROES.filter((h) => h.faction === "tian").map((h) => h.id).slice(0, 2));
    const s = real as unknown as Record<string, unknown>;
    s.codex = { claimed: ["cx_tian_2", "cx_tian_2", "hax", 7, null, "ach_stage_10"] };
    expect(normalize(s, 0).codex.claimed).toEqual(["cx_tian_2", "ach_stage_10"]);
    s.codex = { claimed: ["cx_tian_2", "ach_stage_10", "ach_stage_200", "cx_you_4"] }; // reached ones stay, unreached ones are dropped
    expect(normalize(s, 0).codex.claimed).toEqual(["cx_tian_2", "ach_stage_10"]);
    s.codex = "boom";
    expect(normalize(s, 0).codex.claimed).toEqual([]);
    s.codex = { claimed: "all" };
    expect(normalize(s, 0).codex.claimed).toEqual([]);
  });

  it("A hand-edited save that claims every 圖鑑 goal without owning the gods gets no bonus", () => {
    const s = createState(1, 0) as unknown as Record<string, unknown>;
    s.codex = { claimed: GOALS.filter((g) => g.group === "codex").map((g) => g.id) };
    expect(codexBonus(normalize(s, 0))).toBe(0);
  });

  it("The bonus is bounded: claiming every 圖鑑 goal stays a small, fixed amount", () => {
    const s = createState(1, 0);
    give(s, HEROES.map((h) => h.id));
    claimAllGoals(s);
    const n = GOALS.filter((g) => g.group === "codex").length;
    expect(codexBonus(s)).toBeCloseTo(n * CODEX_BONUS_PER, 6);
    expect(codexBonus(s)).toBeLessThan(0.1);
    expect(GOALS.every((g) => !isReady(s, g) || false)).toBe(true);
  });

  it("一鍵日常 also claims finished goals", () => {
    const s = createState(1, 0); s.maxCleared = 40;
    const r = oneClickDaily(s, 86_400_000 * 5, new Rng(1));
    expect(r.ok).toBe(true);
    expect(s.codex.claimed).toContain("ach_stage_30");
  });

  it("妖物圖鑑: a fight in the campaign counts its kills per monster, and a version 5 save starts at zero", () => {
    const se = new Session(new MemorySaveStore(), () => 0, 1);
    for (let i = 0; i < 3000 && se.state.cleared < 1; i++) se.update(0.1, 1);
    expect(se.state.cleared).toBeGreaterThanOrEqual(1);
    expect(se.state.bestiary.e_xiaogui ?? 0).toBeGreaterThanOrEqual(2); // stage 1 sends 小鬼
    const v5 = JSON.parse(serialize(createState(1, 0))); delete v5.bestiary; v5.version = 5;
    expect(deserialize(JSON.stringify(v5), 0)!.bestiary).toEqual({});
  });

  it("妖物圖鑑: tiers pay resources only (no permanent bonus), name the monster's trait, and a hostile table is cleaned", () => {
    const s = createState(1, 0); s.bestiary.e_xiaogui = 70;
    const ready = readyGoals(s).map((g) => g.id);
    expect(ready).toContain("bx_e_xiaogui_60");
    expect(ready).not.toContain("bx_e_xiaogui_300");
    const dew = s.dew;
    expect(claimGoal(s, "bx_e_xiaogui_60").ok).toBe(true);
    expect(s.dew).toBeGreaterThan(dew);
    expect(codexBonus(s)).toBe(0);
    expect(goalById.get("bx_e_xiaogui_60")!.desc).toMatch(/抱團/);
    const h = createState(1, 0) as unknown as Record<string, unknown>;
    h.bestiary = { e_xiaogui: -5, nope: 9, e_huyao: "12", e_kulou: 4.9 };
    const n = normalize(h, 0);
    expect(n.bestiary).toEqual({ e_xiaogui: 0, e_huyao: 12, e_kulou: 4 });
    h.bestiary = [1, 2]; expect(normalize(h, 0).bestiary).toEqual({});
    h.bestiary = "x"; expect(normalize(h, 0).bestiary).toEqual({});
  });
});
