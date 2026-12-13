import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { createState } from "../src/core/game";
import { ticketsLeft, ticketsMax } from "../src/core/modes/arena";
import { rollDays } from "../src/core/modes/daily";
import { prepareWorldBoss, wbAttemptsLeft } from "../src/core/modes/worldboss";
import { Rng } from "../src/core/rng";
import { normalize } from "../src/core/save";

const DAY = 86_400_000;
const strong = () => { const s = createState(1, 10 * DAY); s.maxCleared = 20; s.cleared = 20; return s; };

describe("每日次數累積", () => {
  it("unused world boss attempts carry to the next day", () => {
    const s = strong(); const now = 10 * DAY + 1000;
    expect(prepareWorldBoss(s, now, new Rng(1)).ok).toBe(true); // used 1 of 3
    expect(wbAttemptsLeft(s, now + DAY)).toBe(B.worldBoss.attempts + 2);
    expect(s.worldBoss.carry).toBe(2);
  });

  it("a missed day is kept, but the carry never goes past carryMax", () => {
    const s = strong(); const now = 10 * DAY + 1000;
    wbAttemptsLeft(s, now);
    expect(wbAttemptsLeft(s, now + 5 * DAY)).toBe(B.worldBoss.attempts + B.worldBoss.carryMax);
    expect(s.worldBoss.carry).toBe(B.worldBoss.carryMax);
  });

  it("carried attempts are spent like normal ones and the next day starts from what is left", () => {
    const s = strong(); const d1 = 10 * DAY + 1000; const d2 = d1 + DAY;
    wbAttemptsLeft(s, d1);
    wbAttemptsLeft(s, d2); // nothing used on d1 → carry 3
    const total = B.worldBoss.attempts + B.worldBoss.carryMax;
    for (let i = 0; i < total; i++) expect(prepareWorldBoss(s, d2, new Rng(1)).ok).toBe(true);
    expect(prepareWorldBoss(s, d2, new Rng(1)).ok).toBe(false);
    expect(wbAttemptsLeft(s, d2 + DAY)).toBe(B.worldBoss.attempts);
  });

  it("a locked world boss saves nothing up", () => {
    const s = createState(1, 10 * DAY);
    expect(wbAttemptsLeft(s, 12 * DAY)).toBe(B.worldBoss.attempts);
    expect(s.worldBoss.carry).toBe(0);
  });

  it("unused arena tickets carry over, capped, and the clock going back gives nothing", () => {
    const s = strong();
    s.arena.used = 1;
    rollDays(s, 11 * DAY);
    expect(s.arena.carry).toBe(2);
    expect(ticketsMax(s)).toBe(B.arena.ticketsPerDay + 2);
    expect(ticketsLeft(s)).toBe(B.arena.ticketsPerDay + 2);
    rollDays(s, 20 * DAY);
    expect(s.arena.carry).toBe(B.arena.carryMax);
    s.arena.used = 2;
    rollDays(s, 15 * DAY);
    expect(s.arena.used).toBe(2);
  });

  it("an older save without carry loads with carry 0, and bad values are clamped", () => {
    const s = strong();
    const raw = JSON.parse(JSON.stringify(s));
    delete raw.arena.carry; delete raw.worldBoss.carry;
    const a = normalize(raw, 10 * DAY);
    expect(a.arena.carry).toBe(0);
    expect(a.worldBoss.carry).toBe(0);
    raw.arena.carry = 99; raw.worldBoss.carry = -5;
    const b = normalize(raw, 10 * DAY);
    expect(b.arena.carry).toBe(B.arena.carryMax);
    expect(b.worldBoss.carry).toBe(0);
  });
});
