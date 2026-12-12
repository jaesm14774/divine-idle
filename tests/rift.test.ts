// 秘境 (roguelike run): map rules, carried HP, blessings that change the fight, events, shop, reload safety, hostile saves.
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";
import {
  BLESSINGS, EVENTS, RIFT, abandonRun, blessingById, chooseEvent, enter, leave, moves, pickBlessing, prepareFight, runBuild,
  runsLeft, shopBuy, spring, startRun,
} from "../src/core/modes/rift";
import type { GameState } from "../src/core/types";

const DAY = 86_400_000;
const NOW = 20 * DAY + 5000;
function strong(level = 60): GameState {
  const s = createState(7, NOW);
  for (const id of ["h_lingui", "h_yujian", "h_fenyu", "h_fulu", "h_yunjie"]) s.heroes[id] = { level, star: 3, rank: 3, shards: 0 };
  s.team = ["h_lingui", "h_yujian", "h_fenyu", "h_fulu", "h_yunjie"];
  s.maxCleared = 20; s.cleared = 20;
  return s;
}
const run = (s: GameState) => s.rift.run!;
/** play the pending fight to its end and return the result line */
function fight(s: GameState, seed = 1) {
  const ch = prepareFight(s); if (!ch.ok) throw new Error(ch.msg);
  const b = new Battle(s, 1, new Rng(seed), ch.value.setup);
  b.runToEnd();
  return { b, res: ch.value.onEnd(b.result === "win", b) };
}

describe("秘境 map and entries", () => {
  it("two runs a day; a run holds 7 rows of 3 nodes plus a boss row; the first row is all fights", () => {
    const s = strong();
    expect(runsLeft(s, NOW)).toBe(RIFT.daily);
    const r = startRun(s, NOW, new Rng(1));
    expect(r.ok).toBe(true);
    expect(runsLeft(s, NOW)).toBe(RIFT.daily - 1);
    expect(run(s).rows.length).toBe(RIFT.rows + 1);
    expect(run(s).rows[0]!.every((n) => n.kind === "fight")).toBe(true);
    expect(run(s).rows[RIFT.rows]).toEqual([{ kind: "boss" }]);
    expect(startRun(s, NOW, new Rng(1)).ok).toBe(false); // one run at a time
  });

  it("every ordinary row has a fight, row 4 has an elite, the row before the boss has a spring", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = strong(); startRun(s, NOW, new Rng(seed));
      const rows = run(s).rows;
      for (let i = 0; i < RIFT.rows - 1; i++) expect(rows[i]!.some((n) => n.kind === "fight")).toBe(true);
      expect(rows[3]!.some((n) => n.kind === "elite")).toBe(true);
      expect(rows[RIFT.rows - 1]![1]!.kind).toBe("spring");
    }
  });

  it("moves: any column first, then only neighbouring columns, then the boss", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    expect(moves(run(s))).toEqual([0, 1, 2]);
    run(s).row = 2; run(s).col = 0;
    expect(moves(run(s))).toEqual([0, 1]);
    run(s).row = RIFT.rows - 1;
    expect(moves(run(s))).toEqual([0]);
    expect(enter(s, 2).ok).toBe(false);
  });

  it("the third run of the day is refused, and a new day gives the runs back", () => {
    const s = strong();
    for (let i = 0; i < RIFT.daily; i++) { expect(startRun(s, NOW, new Rng(i)).ok).toBe(true); abandonRun(s); }
    expect(startRun(s, NOW, new Rng(9)).ok).toBe(false);
    expect(startRun(s, NOW + DAY, new Rng(9)).ok).toBe(true);
  });
});

describe("秘境 fights", () => {
  it("a won fight carries HP over, pays crystals and offers 3 different blessings", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    expect(enter(s, 1).ok).toBe(true);
    expect(run(s).pending?.kind).toBe("fight");
    const { b, res } = fight(s);
    expect(res.won).toBe(true);
    expect(run(s).cleared).toBe(1);
    expect(run(s).coins).toBe(RIFT.coinsFight);
    const p = run(s).pending!;
    expect(p.kind).toBe("bless");
    if (p.kind === "bless") { expect(new Set(p.options).size).toBe(3); expect(pickBlessing(s, p.options[0]!).ok).toBe(true); }
    // HP is whatever the battle left, not refilled
    for (const a of b.allies) expect(run(s).hp[a.defId]).toBeCloseTo(a.alive ? a.hp / a.maxHp : 0, 5);
    expect(run(s).pending).toBeNull();
  });

  it("a fallen hero stays out of the next fight; HP fractions start where they were", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    run(s).hp["h_lingui"] = 0; run(s).hp["h_yujian"] = 0.3;
    enter(s, 1);
    const ch = prepareFight(s); if (!ch.ok) throw new Error(ch.msg);
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    expect(b.allies.map((a) => a.defId)).not.toContain("h_lingui");
    const yj = b.allies.find((a) => a.defId === "h_yujian")!;
    expect(yj.hp / yj.maxHp).toBeCloseTo(0.3, 2);
  });

  it("a lost fight ends the run and pays for what was cleared", () => {
    const s = strong(1); startRun(s, NOW, new Rng(1));
    s.rift.run!.stageEq = 400; // hopeless
    enter(s, 1);
    const before = s.dew;
    const { res } = fight(s);
    expect(res.won).toBe(false);
    expect(s.rift.run).toBeNull();
    expect(s.dew).toBe(before); // nothing cleared, nothing paid
  });

  it("the run uses the line-up locked at the start, even if the team changes mid-run", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    s.team = ["h_yunjie", null, null, null, null];
    enter(s, 1);
    const ch = prepareFight(s); if (!ch.ok) throw new Error(ch.msg);
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    expect(b.allies.length).toBe(5);
  });

  it("reload mid-run keeps the run and the pending fight can be fought again", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    enter(s, 1);
    const back = deserialize(serialize(s), NOW + 1000)!;
    expect(back.rift.run?.pending?.kind).toBe("fight");
    expect(prepareFight(back).ok).toBe(true);
    expect(back.rift.used).toBe(1);
  });
});

describe("秘境 blessings", () => {
  it("stat blessings stack additively and rule blessings reach the battle", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    run(s).blessings = ["b_atk", "b_atk", "b_ultg", "b_ultg", "b_first", "b_shield"];
    const b = runBuild(run(s));
    expect(b.mods.atk_pct).toBeCloseTo(0.3);
    expect(b.bonus.ultGain).toBeCloseTo(1.8);
    expect(b.bonus.ultStart).toBe(100);
    enter(s, 1);
    const ch = prepareFight(s); if (!ch.ok) throw new Error(ch.msg);
    const bt = new Battle(s, 1, new Rng(1), ch.value.setup);
    expect(bt.ult!.gauge).toBe(100);
    expect(bt.allies.every((a) => a.shields.length > 0)).toBe(true);
  });

  it("業火 makes damaging skills leave burns; without it they do not", () => {
    const burns = (bless: string[]) => {
      const s = strong(40); startRun(s, NOW, new Rng(1)); run(s).blessings = bless; run(s).stageEq = 70; enter(s, 1);
      const ch = prepareFight(s); if (!ch.ok) throw new Error(ch.msg);
      const b = new Battle(s, 1, new Rng(2), ch.value.setup);
      for (let i = 0; i < 150; i++) b.step(0.1);
      return b.events.filter((e) => e.kind === "dot").length;
    };
    expect(burns(["b_burn"])).toBeGreaterThan(burns([]));
  });

  it("every blessing has a name, a description and some effect", () => {
    for (const b of BLESSINGS) {
      expect(b.name.length).toBeGreaterThan(0);
      expect(b.desc.length).toBeGreaterThan(0);
      expect(Object.keys(b.mods ?? {}).length + Object.keys(b.bonus ?? {}).length).toBeGreaterThan(0);
    }
  });
});

describe("秘境 events, shop, spring", () => {
  it("every event option resolves without error from a fresh run", () => {
    for (const ev of EVENTS) for (let o = 0; o < ev.options.length; o++) {
      const s = strong(); startRun(s, NOW, new Rng(1));
      run(s).row = 0; run(s).coins = 100; run(s).blessings = ["b_atk"];
      run(s).pending = { kind: "event", id: ev.id };
      const r = chooseEvent(s, o);
      expect(r.ok, `${ev.id}#${o}`).toBe(true);
    }
  });

  it("an event that costs crystals refuses when there are not enough", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    run(s).pending = { kind: "event", id: "e_shrine" }; run(s).coins = 5;
    expect(chooseEvent(s, 0).ok).toBe(false);
    expect(run(s).pending?.kind).toBe("event");
  });

  it("迷霧岔路 → 直闖 turns into an elite fight whose reward is an epic choice", () => {
    const s = strong(80); startRun(s, NOW, new Rng(1));
    run(s).row = 0; run(s).pending = { kind: "event", id: "e_fog" };
    chooseEvent(s, 0);
    expect(run(s).pending).toEqual({ kind: "fight", node: "elite", reward: "epic" });
    const { res } = fight(s, 3);
    if (res.won) { const p = run(s).pending!; expect(p.kind).toBe("bless"); if (p.kind === "bless") for (const id of p.options) expect(blessingById.get(id)!.rarity).toBe("epic"); }
  });

  it("shop: buying spends crystals and adds the blessing; sold items cannot be bought twice; heal revives", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    run(s).coins = 200; run(s).hp["h_lingui"] = 0;
    run(s).pending = { kind: "shop", items: [{ id: "b_atk", price: 20, sold: false }], healSold: false };
    expect(shopBuy(s, 0).ok).toBe(true);
    expect(run(s).coins).toBe(180);
    expect(run(s).blessings).toContain("b_atk");
    expect(shopBuy(s, 0).ok).toBe(false);
    expect(shopBuy(s, "heal").ok).toBe(true);
    expect(run(s).hp["h_lingui"]).toBeGreaterThan(0);
    expect(leave(s).ok).toBe(true);
  });

  it("spring: heal (with revive) or meditate for a blessing choice", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    run(s).hp["h_lingui"] = 0; run(s).pending = { kind: "spring" };
    expect(spring(s, "heal").ok).toBe(true);
    expect(run(s).hp["h_lingui"]).toBeCloseTo(0.3);
    run(s).pending = { kind: "spring" };
    spring(s, "bless");
    expect(run(s).pending?.kind).toBe("bless");
  });
});

describe("秘境 reload during a fight", () => {
  it("a fight that started is settled as a loss on the next boot (a reload is not a free retry)", async () => {
    const { MemorySaveStore } = await import("../src/core/save");
    const { Session } = await import("../src/core/session");
    const s = strong(); startRun(s, NOW, new Rng(1)); enter(s, 1);
    expect(prepareFight(s).ok).toBe(true);
    expect(prepareFight(s).ok).toBe(false); // the same fight cannot be built twice
    const store = new MemorySaveStore(); store.write(serialize(s));
    const se = new Session(store, () => NOW + 2000);
    expect(se.state.rift.run).toBeNull();
    expect(se.loadNotice).toContain("中斷");
  });
});

describe("秘境 save hygiene", () => {
  it("a boss outside the last row (edited save) drops the run", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    const raw = JSON.parse(serialize(s));
    raw.rift.run.rows[1][0] = { kind: "boss" };
    expect(deserialize(JSON.stringify(raw), NOW)!.rift.run).toBeNull();
  });

  it("a malformed run in the save is dropped instead of breaking the game", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    const raw = JSON.parse(serialize(s));
    raw.rift.run.rows = [[{ kind: "treasure" }]];
    const back = deserialize(JSON.stringify(raw), NOW)!;
    expect(back.rift.run).toBeNull();
    expect(back.rift.used).toBe(1);
  });

  it("hostile numbers are clamped and unknown blessings dropped", () => {
    const s = strong(); startRun(s, NOW, new Rng(1));
    const raw = JSON.parse(serialize(s));
    raw.rift.run.hp.h_lingui = 99; raw.rift.run.blessings = ["b_atk", "b_godmode"]; raw.rift.run.coins = -50; raw.rift.used = -3;
    const back = deserialize(JSON.stringify(raw), NOW)!;
    expect(back.rift.run!.hp["h_lingui"]).toBe(1);
    expect(back.rift.run!.blessings).toEqual(["b_atk"]);
    expect(back.rift.run!.coins).toBe(0);
    expect(back.rift.used).toBe(0);
  });

  it("a version 8 save loads with an empty 秘境 row", () => {
    const s = createState(1, NOW);
    const raw = JSON.parse(serialize(s)); raw.version = 8; delete raw.rift; delete raw.premium;
    const back = deserialize(JSON.stringify(raw), NOW)!;
    expect(back.version).toBe(11);
    expect(back.rift.run).toBeNull();
    expect(back.premium.jade).toBe(0);
  });
});
