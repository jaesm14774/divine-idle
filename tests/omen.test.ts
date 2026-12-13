import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { MemorySaveStore, serialize } from "../src/core/save";
import { Session, type ActiveOmen } from "../src/core/session";
import { OMEN, OMENS, applyOmen, nextOmenGap, rollOmens } from "../src/core/modes/omen";

function session(cleared: number, clock: { t: number }) {
  const s = createState(7, 0);
  s.maxCleared = cleared; s.cleared = cleared; s.stage = cleared + 1;
  const store = new MemorySaveStore();
  store.data = serialize(s);
  return new Session(store, () => clock.t, 7);
}

/** run campaign battle time (seconds) with the wall clock standing still */
function run(se: Session, sec: number) { for (let i = 0; i < sec * 10; i++) se.update(0.1, 1); }

describe("天降祥瑞", () => {
  it("never appears before stage 5 is cleared", () => {
    const clock = { t: 1_000_000 };
    const se = session(2, clock);
    const seenBefore: number[] = [];
    se.ev.onOmen = (o) => { if (o.length) seenBefore.push(se.state.maxCleared); };
    run(se, OMEN.firstAfter + OMEN.gapMax * 2);
    // the bot keeps clearing stages meanwhile: a spirit may only show once stage 5 is behind it
    for (const m of seenBefore) expect(m).toBeGreaterThanOrEqual(OMEN.unlock);
  });

  it("appears after the first wait, can be caught once, and the other one of a pair flies away", () => {
    const clock = { t: 1_000_000 };
    const se = session(20, clock);
    let shown: ActiveOmen[] = [];
    se.ev.onOmen = (o) => { shown = o; };
    run(se, OMEN.firstAfter + 1);
    expect(shown.length).toBeGreaterThanOrEqual(1);
    expect(shown.length).toBeLessThanOrEqual(2);
    if (shown.length === 2) expect(shown[0]!.kind).not.toBe(shown[1]!.kind);
    const r = se.claimOmen(0);
    expect(r).not.toBeNull();
    expect(r!.title).toBe(OMENS[r!.kind].name);
    expect(se.omens.length).toBe(0);
    expect(shown.length).toBe(0);
    expect(se.claimOmen(0)).toBeNull(); // nothing left to catch
  });

  it("flies away when nobody taps it in time", () => {
    const clock = { t: 1_000_000 };
    const se = session(20, clock);
    run(se, OMEN.firstAfter + 1);
    expect(se.omens.length).toBeGreaterThan(0);
    clock.t += OMEN.life * 1000 + 1;
    expect(se.claimOmen(0)).toBeNull();
    run(se, 0.2);
    expect(se.omens.length).toBe(0);
  });

  it("does not touch the campaign RNG, so idle play without tapping is unchanged", () => {
    const a = session(20, { t: 5 }), b = session(20, { t: 5 });
    (b as unknown as { omenIn: number }).omenIn = 1e9; // b never sees a spirit
    run(a, OMEN.firstAfter + 10);
    run(b, OMEN.firstAfter + 10);
    expect(a.omens.length).toBeGreaterThan(0);
    expect(a.rng.state).toBe(b.rng.state);
  });

  it("is deterministic and gives each kind a sensible boon", () => {
    const s = createState(3, 0); s.maxCleared = 30; s.cleared = 30; s.stats.kills = 500;
    expect(rollOmens(s, 4)).toEqual(rollOmens(s, 4));
    const g = nextOmenGap(s, 4);
    expect(g).toBeGreaterThanOrEqual(OMEN.gapMin); expect(g).toBeLessThanOrEqual(OMEN.gapMax);
    const kinds = new Set<string>(); let pairs = 0;
    for (let n = 1; n <= 400; n++) { const k = rollOmens(s, n); k.forEach((x) => kinds.add(x)); if (k.length === 2) pairs++; }
    expect(kinds.size).toBe(4);
    expect(pairs).toBeGreaterThan(60); expect(pairs).toBeLessThan(140);

    const b = new Battle(s, 31, new Rng(1));
    const g0 = s.gold, d0 = s.dew;
    applyOmen(s, b, "gold"); expect(s.gold).toBeGreaterThan(g0);
    applyOmen(s, b, "dew"); expect(s.dew).toBeGreaterThan(d0);
    applyOmen(s, b, "spirit");
    for (const u of b.allies) if (u.alive) expect(u.spirit).toBeGreaterThanOrEqual(OMEN.spirit);
    if (b.ult) { const before = b.ult.gauge; applyOmen(s, b, "ult"); expect(b.ult.gauge).toBeGreaterThan(before); }
  });
});
