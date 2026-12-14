// after a wall loss the team farms, then tries the wall again by itself
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { afterBattle, challengeNext, createState, wallRetryLeft } from "../src/core/game";
import { HEROES } from "../src/core/data";

function stuck() {
  const s = createState(1, 0);
  for (const h of HEROES.slice(0, 5)) s.heroes[h.id] = { level: 50, rank: 2, star: 1, shards: 0 };
  s.team = HEROES.slice(0, 5).map((h) => h.id);
  s.cleared = s.maxCleared = 40; s.stage = 41; s.autoPush = true;
  afterBattle(s, false);
  return s;
}

describe("wall retry", () => {
  it("farms after a loss, then goes back to the wall after enough wins", () => {
    const s = stuck();
    expect(s.autoPush).toBe(false);
    expect(s.stage).toBe(40);
    expect(wallRetryLeft(s)).toBe(B.wallRetryWins);
    for (let i = 0; i < B.wallRetryWins - 1; i++) afterBattle(s, true);
    expect(s.stage).toBe(40);
    afterBattle(s, true);
    expect(s.autoPush).toBe(true);
    expect(s.stage).toBe(41);
    expect(s.wallRetry).toBeNull();
  });
  it("waits longer after each loss in a row, but a 戰力 rise sends it back at once", () => {
    const s = stuck();
    for (let i = 0; i < B.wallRetryWins; i++) afterBattle(s, true);
    afterBattle(s, false); // second loss in a row
    expect(wallRetryLeft(s)).toBe(B.wallRetryWins * 2);
    for (const id of s.team) s.heroes[id!]!.level += 20;
    expect(wallRetryLeft(s)).toBe(0);
    afterBattle(s, true);
    expect(s.stage).toBe(41);
  });
  it("is cancelled when the player chooses", () => {
    const s = stuck();
    challengeNext(s);
    expect(s.wallRetry).toBeNull();
    expect(wallRetryLeft(s)).toBeNull();
  });
  it("a farm loss steps back one stage, and three farm wins in a row step back up, never past the cleared stage", () => {
    const s = stuck();
    afterBattle(s, false); afterBattle(s, false);
    expect(s.stage).toBe(38);
    afterBattle(s, true); afterBattle(s, true);
    expect(s.stage).toBe(38);
    afterBattle(s, false); // a loss resets the streak
    expect(s.stage).toBe(37);
    for (let i = 0; i < B.farmClimbWins * 3; i++) afterBattle(s, true);
    expect(s.stage).toBe(40);
    expect(s.autoPush).toBe(false);
    for (let i = 0; i < B.farmClimbWins; i++) afterBattle(s, true);
    expect(s.stage).toBeLessThanOrEqual(41);
  });
});
