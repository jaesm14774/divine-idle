import { describe, expect, it } from "vitest";
import { dailyAgenda } from "../src/core/agenda";
import { B } from "../src/core/balance";
import { createState } from "../src/core/game";
import { WEEKLY_RULES, claimWeeklyAll, claimWeeklyTier, prepareWeekly, weekEndsIn, weekKey, weeklyReady, weeklyRoll, weeklyRule, weeklyScore } from "../src/core/modes/weekly";
import { MemorySaveStore, normalize } from "../src/core/save";
import { Session } from "../src/core/session";

const DAY = 86_400_000;
const MON = 4 * DAY; // 1970-01-05 was a Monday
const strong = (now = MON + 70 * DAY) => { const s = createState(1, now); s.maxCleared = B.weekly.minStage; s.cleared = B.weekly.minStage; return s; };

describe("周天試煉", () => {
  it("opens at its stage and says so before that", () => {
    const s = createState(1, MON);
    s.maxCleared = B.weekly.minStage - 1;
    const r = prepareWeekly(s, MON);
    expect(r.ok).toBe(false);
    expect(s.weekly.tries).toBe(0);
  });

  it("weeks start on Monday 00:00 UTC and the rule rotates through all eight", () => {
    expect(weekKey(MON)).toBe(weekKey(MON + 7 * DAY - 1) );
    expect(weekKey(MON + 7 * DAY)).toBe(weekKey(MON) + 1);
    expect(weekKey(MON - 1)).toBe(weekKey(MON) - 1);
    expect(weekEndsIn(MON)).toBe(7 * DAY);
    const ids = new Set(Array.from({ length: WEEKLY_RULES.length }, (_, i) => weeklyRule(weekKey(MON) + i).id));
    expect(ids.size).toBe(WEEKLY_RULES.length);
    for (const r of WEEKLY_RULES) { expect(r.waves).toHaveLength(B.weekly.waves); expect(r.waves[4]).toContain("K"); }
  });

  it("the score rewards each wave, the progress inside a wave, and a faster full clear", () => {
    expect(weeklyScore(false, 0, 0, 0)).toBe(0);
    expect(weeklyScore(false, 2, 0.5, 0)).toBe(2500);
    expect(weeklyScore(false, 4, 1, 0)).toBeLessThan(weeklyScore(true, 5, 0, 0));
    expect(weeklyScore(true, 5, 0, 30)).toBeGreaterThan(weeklyScore(true, 5, 0, 10));
    expect(weeklyScore(true, 5, 0, B.weekly.limit)).toBe(B.weekly.waves * 1000 + B.weekly.limit * 10);
  });

  it("a fight plays the week's rule over five waves and keeps the best score; retries are free", () => {
    const now = MON + 70 * DAY;
    const se = new Session(new MemorySaveStore(), () => now, 1);
    se.state.maxCleared = B.weekly.minStage; se.state.cleared = B.weekly.minStage;
    const ends: { title: string; lines: string[] }[] = [];
    se.ev.onChallengeEnd = (r) => ends.push(r);
    const r = prepareWeekly(se.state, now);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.setup.waves).toHaveLength(B.weekly.waves);
    const rule = weeklyRule(weekKey(now));
    expect(r.value.setup.rules).toEqual(rule.rules);
    expect(se.state.weekly.eq).toBe(B.weekly.minStage);
    se.startChallenge(r.value);
    for (let i = 0; i < 3000 && se.challenge; i++) se.update(0.1, 1);
    expect(se.challenge).toBeNull();
    expect(ends[0]!.lines[0]).toMatch(/本次 \d+ 分/);
    const best = se.state.weekly.best;
    expect(best).toBeGreaterThan(0);
    expect(se.state.weekly.top).toBe(best);
    expect(prepareWeekly(se.state, now).ok).toBe(true);
    expect(se.state.weekly.tries).toBe(2);
  });

  it("each tier pays once a week; a new week archives the old one, clears claims and keeps the all-time top", () => {
    const now = MON + 70 * DAY;
    const s = strong(now);
    weeklyRoll(s, now);
    s.weekly.best = 4200; s.weekly.top = 4200; s.weekly.tries = 3;
    expect(weeklyReady(s, now)).toEqual([0, 1, 2]);
    const d0 = s.dew;
    expect(claimWeeklyTier(s, now, 0).ok).toBe(true);
    expect(claimWeeklyTier(s, now, 0).ok).toBe(false);
    expect(claimWeeklyTier(s, now, 3).ok).toBe(false);
    const all = claimWeeklyAll(s, now);
    expect(all.ok).toBe(true);
    expect(s.weekly.claimed).toEqual([0, 1, 2]);
    expect(s.dew).toBeGreaterThan(d0);
    const wk = s.weekly.week;
    weeklyRoll(s, now - 14 * DAY); // the clock going back changes nothing
    expect(s.weekly.week).toBe(wk);
    weeklyRoll(s, now + 7 * DAY);
    expect(s.weekly.best).toBe(0);
    expect(s.weekly.claimed).toEqual([]);
    expect(s.weekly.top).toBe(4200);
    expect(s.weekly.history[0]).toEqual({ week: wk, rule: weeklyRule(wk).id, best: 4200 });
    weeklyRoll(s, now + 14 * DAY); // a week that was never played leaves no row
    expect(s.weekly.history).toHaveLength(1);
  });

  it("history keeps the most recent weeks only", () => {
    const now = MON + 70 * DAY;
    const s = strong(now);
    for (let i = 0; i < B.weekly.historyMax + 3; i++) { weeklyRoll(s, now + i * 7 * DAY); s.weekly.tries = 1; s.weekly.best = 100 + i; }
    weeklyRoll(s, now + 99 * 7 * DAY);
    expect(s.weekly.history).toHaveLength(B.weekly.historyMax);
    expect(s.weekly.history[0]!.best).toBe(100 + B.weekly.historyMax + 2);
  });

  it("an older save without the trial loads with a fresh one, and edited numbers are clamped", () => {
    const now = MON + 70 * DAY;
    const raw = JSON.parse(JSON.stringify(strong(now)));
    delete raw.weekly;
    const a = normalize(raw, now);
    expect(a.weekly.week).toBe(weekKey(now));
    expect(a.weekly.history).toEqual([]);
    raw.weekly = { week: 9e9, best: 1e12, top: -3, claimed: [0, 0, 9, "x", 2], history: [{ week: 1, rule: "w_fire", best: 1e9 }, null, "x"] };
    const b = normalize(raw, now);
    const cap = B.weekly.waves * 1000 + B.weekly.limit * 10;
    expect(b.weekly.week).toBe(weekKey(now));
    expect(b.weekly.best).toBe(cap);
    expect(b.weekly.top).toBe(cap);
    expect(b.weekly.claimed).toEqual([0, 2]);
    expect(b.weekly.history).toEqual([{ week: 1, rule: "w_fire", best: cap }]);
  });

  it("今日行程 reminds you once a week until you play, then when a tier is ready", () => {
    const now = MON + 70 * DAY;
    const s = strong(now);
    expect(dailyAgenda(s, now).items.find((i) => i.key === "weekly")?.left).toBe("本週未挑戰");
    s.weekly.tries = 1;
    expect(dailyAgenda(s, now).items.find((i) => i.key === "weekly")).toBeUndefined();
    s.weekly.best = 2600;
    expect(dailyAgenda(s, now).items.find((i) => i.key === "weekly")?.left).toBe("可領 2 階");
  });
});
