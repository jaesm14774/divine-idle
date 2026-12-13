// Bugs from the seventh playtest round (2026-12-13); each test pins one fix.
import { describe, expect, it } from "vitest";
import { createState, rebirthBoost, rebirthWorth, refineCost } from "../src/core/game";
import { ENDLESS_FROM, endlessToughOf } from "../src/core/data";
import { idleRatePerHour } from "../src/core/formulas";
import { catchUpReach, dewReserve, oneClickGrow, refineTeam } from "../src/core/bulk";
import { applyBestGodsIfStronger } from "../src/core/autoteam";
import { heroById, HEROES } from "../src/core/data";
import { teamPower } from "../src/core/formulas";
import { growthAdvice, stageCounters } from "../src/core/advisor";
import { subUnlocked } from "../src/core/unlocks";
import { stageTraits } from "../src/core/encounters";
import { scaledReward } from "../src/core/modes/daily";
import { B } from "../src/core/balance";
import { TALENTS } from "../src/core/data";

const topTeam = (s: ReturnType<typeof createState>) => {
  for (const id of s.team) if (id) { const h = s.heroes[id]!; h.rank = B.maxRank; h.level = B.rankLevelCap(B.maxRank); }
};

describe("playtest fixes, round 7", () => {
  it("仙露煉魂 for the team spends the 仙露 on stars, cheapest first", () => {
    const s = createState(3, 0); s.dew = 50_000; s.maxCleared = s.cleared = B.refineOpenStage;
    const ids = s.team.filter((x): x is string => !!x);
    const stars = ids.reduce((a, id) => a + s.heroes[id]!.star, 0);
    const r = refineTeam(s, ids);
    expect(r.ok).toBe(true);
    expect(ids.reduce((a, id) => a + s.heroes[id]!.star, 0)).toBeGreaterThan(stars);
    expect(s.dew).toBeLessThan(50_000);
    // stops only when the 仙露 cannot buy the next batch for anyone
    for (const id of ids) { const c = refineCost(s, id); if (c) expect(c.dew).toBeGreaterThan(s.dew); }
  });

  it("一鍵養成 spends spare 仙露 on stars, keeping what the next 境界 needs (round 8: no longer waits for a topped line-up)", () => {
    const s = createState(3, 0); s.dew = 50_000; s.gold = 0; s.maxCleared = s.cleared = B.refineOpenStage;
    oneClickGrow(s, "team");
    const ids = s.team.filter((x): x is string => !!x);
    const early = s.dew;
    expect(early).toBeLessThan(50_000);
    expect(early).toBeGreaterThanOrEqual(dewReserve(s, ids));
    topTeam(s); s.dew = 50_000;
    const r = oneClickGrow(s, "team");
    expect(s.dew).toBeLessThan(early);
    expect(r.lines.join()).toContain("仙露煉魂");
    expect(ids.length).toBeGreaterThan(0);
  });

  it("the stuck card suggests 煉魂 and 香火 when levels and ranks are maxed and 仙露 and 靈石 are spare", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = B.incenseUnlock;
    topTeam(s); s.dew = 50_000; s.gold = 1e10;
    const acts = growthAdvice(s, 6).map((t) => t.act);
    expect(acts).toContain("refineteam");
    expect(acts).toContain("incenseall");
    const fresh = createState(3, 0); fresh.dew = 50_000; fresh.gold = 1e10;
    expect(growthAdvice(fresh, 6).map((t) => t.act)).not.toContain("refineteam");
  });

  it("活躍度 and sign-in gold follow the player's own idle rate, 天命 gold bonus included", () => {
    const a = createState(3, 0), b = createState(3, 0);
    a.maxCleared = b.maxCleared = 200;
    const t = TALENTS.find((x) => x.stat === "gold_pct")!;
    b.prestige.talents[t.id] = 10;
    const m = B.daily.milestones.find((x) => x.gold > 0)!;
    expect(idleRatePerHour(b, 200).gold).toBeGreaterThan(idleRatePerHour(a, 200).gold);
    expect(scaledReward(b, m).gold).toBeGreaterThan(scaledReward(a, m).gold);
  });

  it("香火 cost grows gently enough that a later life can still buy levels", () => {
    expect(B.incenseCost(100) / B.incenseCost(0)).toBeLessThan(1e3);
  });

  it("sub-pages wait for the player: 法器 from stage 3, 秘境 from stage 15; quick patrol from stage 20", () => {
    const s = createState(3, 0);
    expect(subUnlocked(s, "gear")).toBe(false);
    expect(subUnlocked(s, "rift")).toBe(false);
    s.maxCleared = 15;
    expect(subUnlocked(s, "gear")).toBe(true);
    expect(subUnlocked(s, "rift")).toBe(true);
    expect(subUnlocked(s, "heroes")).toBe(true);
    expect(B.quickMinStage).toBe(20);
  });

  it("威脅優先 counts as the answer to healers and silencers, so the card stops asking to switch to 後排", () => {
    let stage = 0;
    for (let i = 1; i < 240 && !stage; i++) if (stageTraits(i).some((t) => t.id === "mend")) stage = i;
    expect(stage).toBeGreaterThan(0);
    const s = createState(3, 0); s.maxCleared = s.cleared = stage;
    s.tactic.focus = "threat";
    const line = stageCounters(s, stage).find((c) => c.tools.includes("back") && stageTraits(stage).some((t) => t.name === c.trait && t.id === "mend"));
    if (line && !line.have.length) expect(line.byTactic).toBe(true);
    s.tactic.focus = "front";
    const l2 = stageCounters(s, stage).find((c) => c.trait === line?.trait);
    if (l2 && !l2.have.length) expect(l2.byTactic).toBe(false);
  });

  it("傳功 shows the level the 靈石 in hand reach, and a fresh SSR only goes in when the team gets stronger", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 60;
    // a full line-up of five at Lv60, so a weak newcomer has to beat someone to get a seat
    for (const d of HEROES.filter((x) => x.rarity !== "SSR" && !s.heroes[x.id]).slice(0, 5 - Object.keys(s.heroes).length)) s.heroes[d.id] = { level: 60, star: 0, rank: 3, shards: 0 };
    for (const h of Object.values(s.heroes)) { h.level = 60; h.rank = 3; }
    applyBestGodsIfStronger(s);
    expect(s.team.filter(Boolean).length).toBe(5);
    const ssr = HEROES.find((d) => d.rarity === "SSR" && !s.heroes[d.id])!.id;
    s.heroes[ssr] = { level: 1, star: 0, rank: 0, shards: 0 };
    s.gold = 3000; s.dew = 0;
    const k = catchUpReach(s, ssr)!;
    expect(k).not.toBeNull();
    expect(k.level).toBeLessThan(k.target);
    expect(k.gold).toBeLessThanOrEqual(3000);
    expect(s.heroes[ssr]!.level).toBe(1); // only a preview
    const team = [...s.team], p0 = teamPower(s);
    const r = applyBestGodsIfStronger(s);
    expect(r.changed).toBe(false);
    expect(s.team).toEqual(team); expect(teamPower(s)).toBe(p0);
    // once it is far ahead of the others it does go in
    s.heroes[ssr]!.level = 200; s.heroes[ssr]!.rank = 9; s.heroes[ssr]!.star = 5;
    const r2 = applyBestGodsIfStronger(s);
    expect(r2.changed).toBe(true);
    expect(s.team).toContain(ssr);
    expect(heroById.get(ssr)!.rarity).toBe("SSR");
  });

  it("萬界回潮: no lap change jumps by more than one ramp step, and chapter 2's lap is no longer the hardest", () => {
    for (let st = ENDLESS_FROM; st < ENDLESS_FROM + 480; st++) {
      const a = endlessToughOf(st - 1, B), b = endlessToughOf(st, B);
      expect(Math.abs(b - a)).toBeLessThanOrEqual(0.06);
    }
    expect(endlessToughOf(ENDLESS_FROM + 30, B)).toBeLessThan(endlessToughOf(ENDLESS_FROM + 40, B));
    expect(endlessToughOf(ENDLESS_FROM + 40, B)).toBeCloseTo(1.24, 5);
    expect(endlessToughOf(ENDLESS_FROM - 1, B)).toBe(1);
  });

  it("輪迴 is suggested for a smaller step once the team has not cleared a new stage for half an hour", () => {
    const s = createState(3, 0); s.maxCleared = s.cleared = 200; s.prestige.best = 150; s.dao = 300;
    const r = rebirthBoost(s), x = (1 + r.after) / (1 + r.before);
    expect(r.big).toBe(false);
    expect(x).toBeGreaterThanOrEqual(B.rebirthHintStalled);
    s.recordAt = 1_000_000;
    expect(rebirthWorth(s, 1_000_000 + 60_000)).toBe(false);
    expect(rebirthWorth(s, 1_000_000 + B.rebirthStallMs)).toBe(true);
  });
});
