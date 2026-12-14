// 佈陣: seats, bonuses, targeting by depth, unlocks, and the v2 -> v3 save.
import { describe, expect, it } from "vitest";
import { Battle, type BattleSetup, type FoeSpec, type Unit } from "../src/core/battle";
import { FORMATIONS, applyMods, arrange, formationById, formationOf, isUnlocked, roleFit, seatLanes, seatMods } from "../src/core/formation";
import { arrangeTeam, createState, setFormation, setTeamSlot, swapTeamSlots } from "../src/core/game";
import { enemyStats, heroStats } from "../src/core/formulas";
import { heroById } from "../src/core/data";
import { Rng } from "../src/core/rng";
import { MemorySaveStore, deserialize, serialize } from "../src/core/save";
import { Session } from "../src/core/session";
import { LANES } from "../src/core/lanes";
import type { GameState } from "../src/core/types";

const TEAM = ["h_yunjie", "h_puti", "h_yecha", "h_fenyu", "h_fumo"];
function stateWith(team: (string | null)[], formation = "free", maxCleared = 200): GameState {
  const s = createState(1, 0);
  s.heroes = {};
  for (const id of team) if (id) s.heroes[id] = { level: 20, star: 0, rank: 1, shards: 0 };
  s.team = [...team, null, null, null, null, null].slice(0, 5);
  s.formation = formation; s.maxCleared = maxCleared;
  return s;
}
const foe = (arch: Exclude<FoeSpec["arch"], "hero"> = "brute"): FoeSpec => ({ defId: "e_shanxiao", name: arch, faction: "yao", arch, role: arch, stats: enemyStats(arch, 30), img: "enemies", skill: null });
const setup = (foes: FoeSpec[]): BattleSetup => ({ waves: [foes], limit: 90, bgId: "tower", label: "t" });
const fight = (s: GameState, foes = [foe(), foe(), foe()]) => new Battle(s, 1, new Rng(3), setup(foes));
const at = (b: Battle, id: string) => b.allies.find((u) => u.defId === id) as Unit;

describe("Formations: data", () => {
  it("Every formation seats five distinct positions and a valid 陣眼 (自由陣 has none)", () => {
    for (const f of FORMATIONS) {
      if (!f.pos) { expect(f.id).toBe("free"); continue; }
      expect(f.pos.length).toBe(5);
      expect(new Set(f.pos.map((p) => `${p.depth}:${p.lane}`)).size).toBe(5);
      expect(f.eye).toBeGreaterThanOrEqual(0); expect(f.eye).toBeLessThan(5);
      for (const p of f.pos) { expect([0, 1, 2]).toContain(p.depth); expect(p.lane).toBeGreaterThanOrEqual(0); expect(p.lane).toBeLessThanOrEqual(2); }
    }
    expect(formationOf("nonsense").id).toBe("free");
    expect(formationById.get("__proto__")).toBeUndefined();
  });

  it("Given a new player, Then only 自由陣 is open and the rest open at their stage (best ever cleared)", () => {
    const s = createState(1, 0);
    expect(FORMATIONS.filter((f) => isUnlocked(s, f)).map((f) => f.id)).toEqual(["free"]);
    expect(setFormation(s, "arrow").ok).toBe(false);
    s.maxCleared = 10;
    expect(setFormation(s, "arrow").ok).toBe(true);
    expect(s.formation).toBe("arrow");
    expect(setFormation(s, "no_such").ok).toBe(false);
  });
});

describe("Formations: 自由陣 plays exactly like before formations existed", () => {
  it("The tail min(2, n/2) of the team is the back row, for every team size", () => {
    for (let n = 1; n <= 5; n++) {
      const b = fight(stateWith(TEAM.slice(0, n)));
      const back = Math.min(2, Math.floor(n / 2));
      expect(b.allies.map((u) => u.depth === 2), `n=${n}`).toEqual(b.allies.map((_, i) => i >= n - back));
    }
  });
  it("A seat adds nothing (stats equal the plain hero stats)", () => {
    const s = stateWith(TEAM);
    const b = fight(s);
    for (const id of TEAM) expect(at(b, id).stats).toEqual(heroStats(s, id));
  });
});

describe("Formations: seats, bonuses and targeting", () => {
  it("Given 鋒矢陣, Then team slot i stands at the i-th position and keeps depth / lane", () => {
    const s = stateWith(TEAM, "arrow");
    const b = fight(s);
    const f = formationById.get("arrow")!;
    TEAM.forEach((id, i) => { expect(at(b, id).depth).toBe(f.pos![i]!.depth); expect(at(b, id).lane).toBe(f.pos![i]!.lane); });
  });

  it("Given an empty seat in front, Then the others keep their own seats (no compacting)", () => {
    const s = stateWith([null, "h_puti", "h_yecha", null, "h_fumo"], "arrow");
    const b = fight(s);
    expect(at(b, "h_puti").depth).toBe(1); expect(at(b, "h_yecha").depth).toBe(1); expect(at(b, "h_fumo").depth).toBe(2);
  });

  it("Given the same hero, Then the 陣眼 (arrowhead) of 鋒矢陣 is sturdier than the same hero in 自由陣, and the rest hit harder", () => {
    const s1 = stateWith(TEAM, "arrow"), s0 = stateWith(TEAM, "free");
    const eyeId = TEAM[formationById.get("arrow")!.eye]!;
    expect(at(fight(s1), eyeId).stats.hp).toBeGreaterThan(at(fight(s0), eyeId).stats.hp * 1.1);
    expect(at(fight(s1), eyeId).stats.def).toBeGreaterThan(at(fight(s0), eyeId).stats.def * 1.1);
    const other = TEAM[4]!;
    expect(at(fight(s1), other).stats.atk).toBeGreaterThan(at(fight(s0), other).stats.atk * 1.04);
  });

  it("Given a role standing well, Then the role-fit bonus is added; standing badly adds none", () => {
    expect(roleFit("guard", 0)).not.toBeNull();
    expect(roleFit("guard", 2)).toBeNull();
    expect(roleFit("support", 2)).not.toBeNull();
    expect(roleFit("support", 0)).toBeNull();
    expect(roleFit("striker", 2)).toBeNull();
    expect(seatMods(formationById.get("turtle")!, 3, "support").mods.heal_pct).toBeCloseTo(0.08 + 0.06, 5); // turtle back row + support fit
    expect(seatMods(formationById.get("free")!, 0, "guard").mods).toEqual({});
  });

  it("Given 玄武陣, Then every hero gets +10% defence and the team carries no cooldown bonus; 八卦陣 cuts cooldowns", () => {
    const s = stateWith(TEAM, "turtle");
    const base = heroStats(s, TEAM[3]!);
    expect(applyMods(base, { def_pct: 0.1 }).def).toBe(Math.floor(base.def * 1.1));
    expect(fight(s).fx.cdr ?? 0).toBe(0);
    expect(fight(stateWith(TEAM, "bagua")).fx.cdr).toBeCloseTo(0.04, 5);
  });

  it("Given lanes, Then a melee monster never reaches a god while an ally stands in front of it in the same lane", () => {
    const pierce = LANES.pierce; LANES.pierce = 0; // count only the swing itself, not the part that carries through
    try {
      const s = stateWith(TEAM, "turtle"); // a wall in lanes 0,1,2; the back row at 0.5 and 1.5 stands behind it
      const b = fight(s, [foe("brute"), foe("brute"), foe("brute")]);
      const wall = [TEAM[0], TEAM[1], TEAM[2]].map((id) => at(b, id!));
      let hits = 0, backWhileWall = 0;
      for (let i = 0; i < 300 && b.result === "ongoing"; i++) {
        const before = b.events.length; const wallUp = wall.every((w) => w.alive); b.step(0.1);
        for (const e of b.events.slice(before)) {
          if ((e.kind !== "hit" && e.kind !== "crit") || !b.enemies.some((x) => x.uid === e.src)) continue;
          hits++;
          const d = b.allies.find((a) => a.uid === e.dst);
          if (wallUp && d && !wall.includes(d) && !(d.tauntUntil > b.t)) backWhileWall++; // a taunt pulls the hit on purpose
        }
      }
      expect(hits).toBeGreaterThan(0);
      expect(backWhileWall).toBe(0);
    } finally { LANES.pierce = pierce; }
  });

  it("Given 鋒矢陣, Then every melee swing goes to the arrowhead while it stands, even from the side lanes", () => {
    const pierce = LANES.pierce; LANES.pierce = 0;
    try {
      const s = stateWith(TEAM, "arrow"); // arrowhead in lane 1; the wings stand at lanes 0 and 2 with nobody in front of them
      const b = fight(s, [foe("brute"), foe("brute"), foe("brute")]);
      const head = at(b, TEAM[0]!);
      let hits = 0, elsewhere = 0;
      for (let i = 0; i < 300 && b.result === "ongoing"; i++) {
        const before = b.events.length; const up = head.alive; b.step(0.1);
        for (const e of b.events.slice(before)) {
          if ((e.kind !== "hit" && e.kind !== "crit") || !b.enemies.some((x) => x.uid === e.src)) continue;
          hits++;
          const d = b.allies.find((a) => a.uid === e.dst);
          if (up && d && d !== head && !(d.tauntUntil > b.t)) elsewhere++;
        }
      }
      expect(hits).toBeGreaterThan(0);
      expect(elsewhere).toBe(0);
    } finally { LANES.pierce = pierce; }
  });

  it("Given lanes off, Then single-target hits go to the shallowest hero first (front before middle before back)", () => {
    LANES.on = false;
    try {
    const s = stateWith(TEAM, "arrow"); // depths: 0, 1, 1, 2, 2
    const b = fight(s, [foe(), foe(), foe()]);
    const targets: number[] = [];
    for (let i = 0; i < 200 && b.result === "ongoing"; i++) { b.step(0.1); }
    for (const e of b.events) if (e.kind === "hit" || e.kind === "crit") { const d = b.allies.find((a) => a.uid === e.dst); const src = b.enemies.find((x) => x.uid === e.src); if (d && src && !targets.includes(d.uid)) targets.push(d.uid); }
    // the first hero ever hit is the front one
    expect(targets[0]).toBe(at(b, TEAM[0]!).uid);
    const lastDepth = targets.map((uid) => b.allies.find((a) => a.uid === uid)!.depth);
    expect(lastDepth[lastDepth.length - 1]).toBeGreaterThanOrEqual(lastDepth[0]!);
    } finally { LANES.on = true; }
  });

  it("Given 雁行陣, Then an enemy caster looks for the weakest hero in the back row (depth 2)", () => {
    const s = stateWith(TEAM, "crane"); // back = seats 2,3,4
    const b = fight(s, [foe("caster")]);
    const caster = b.enemies[0]!;
    let hits = 0, backHits = 0;
    for (let i = 0; i < 300 && b.result === "ongoing"; i++) { b.step(0.1); }
    for (const e of b.events) if ((e.kind === "hit" || e.kind === "crit") && e.src === caster.uid) { const d = b.allies.find((a) => a.uid === e.dst)!; hits++; if (d.depth === 2) backHits++; }
    expect(hits).toBeGreaterThan(0);
    expect(backHits / hits).toBeGreaterThan(0.6);
  });
});

describe("Formations: moving heroes", () => {
  it("swapTeamSlots swaps two seats, refuses bad seats and never empties the team", () => {
    const s = stateWith(["h_yunjie", "h_puti", null, null, null]);
    expect(swapTeamSlots(s, 0, 3).ok).toBe(true);
    expect(s.team).toEqual([null, "h_puti", null, "h_yunjie", null]);
    expect(swapTeamSlots(s, 0, 9).ok).toBe(false);
    expect(swapTeamSlots(s, -1, 2).ok).toBe(false);
    const solo = stateWith(["h_yunjie", null, null, null, null]);
    expect(swapTeamSlots(solo, 0, 0).ok).toBe(true);
    expect(solo.team[0]).toBe("h_yunjie");
    expect(setTeamSlot(solo, 0, null).ok).toBe(false);
  });

  it("arrangeTeam puts sturdy heroes in front (a guard on the 鋒矢陣 arrowhead) and healers behind", () => {
    const s = stateWith(TEAM, "arrow");
    arrangeTeam(s);
    const role = (i: number) => heroById.get(s.team[i]!)!.role;
    expect(s.team.filter(Boolean).length).toBe(5);
    expect(new Set(s.team).size).toBe(5);
    const f = formationById.get("arrow")!;
    if (TEAM.some((id) => heroById.get(id)!.role === "guard")) expect(role(f.eye)).toBe("guard");
    const depthOf = (i: number) => f.pos![i]!.depth;
    const supports = s.team.map((id, i) => ({ id, i })).filter((x) => x.id && heroById.get(x.id)!.role === "support");
    const guards = s.team.map((id, i) => ({ id, i })).filter((x) => x.id && heroById.get(x.id)!.role === "guard");
    for (const g of guards) for (const sp of supports) expect(depthOf(g.i)).toBeLessThanOrEqual(depthOf(sp.i));
  });

  it("arrange keeps the same heroes and handles a short team and 自由陣", () => {
    const f = formationById.get("crane")!;
    const out = arrange(["h_puti", null, "h_yecha", null, null], f, (id) => heroById.get(id)?.role);
    expect(out.filter(Boolean).sort()).toEqual(["h_puti", "h_yecha"]);
    expect(out.length).toBe(5);
    expect(arrange([null, "h_puti", null, "h_yecha", null], formationById.get("free")!, () => undefined)).toEqual(["h_puti", "h_yecha", null, null, null]);
  });
});

describe("Formations: saves", () => {
  it("A version 2 save (no formation field) loads into 自由陣 and is not treated as damaged", () => {
    const s = createState(1, 1000); s.gold = 4242;
    const v2 = JSON.parse(JSON.stringify(s)); delete v2.formation; v2.version = 2;
    const store = new MemorySaveStore(); store.data = JSON.stringify(v2);
    const se = new Session(store, () => 2000, 1);
    expect(se.loadNotice).toBeNull();
    expect(store.backups).toEqual([]);
    expect(se.state.version).toBe(11);
    expect(se.state.formation).toBe("free");
    expect(se.state.gold).toBeGreaterThanOrEqual(4242);
  });

  it("Unknown, hostile or still-locked formation ids fall back to 自由陣; an open one survives a round trip", () => {
    const load = (patch: Record<string, unknown>, maxCleared = 0) => {
      const o = JSON.parse(serialize(createState(1, 0))); Object.assign(o, patch, { maxCleared }); return deserialize(JSON.stringify(o), 0)!;
    };
    for (const bad of ["__proto__", "constructor", "", 5, null, { x: 1 }, ["arrow"], "ARROW", "arrow "]) expect(load({ formation: bad }, 500).formation, String(bad)).toBe("free");
    expect(load({ formation: "bagua" }, 0).formation).toBe("free");      // locked
    expect(load({ formation: "bagua" }, 100).formation).toBe("bagua");   // open
    const s = createState(1, 0); s.maxCleared = 30; s.formation = "crane";
    expect(deserialize(serialize(s), 0)!.formation).toBe("crane");
  });

  it("Given 鋒矢陣, Then the 佈陣 lane notes say who shields whom: the arrowhead's swing carries to a back seat, the wings stand open", () => {
    const f = FORMATIONS.find((x) => x.id === "arrow")!;
    const l = seatLanes(f, [true, true, true, true, true]);
    expect(l[f.eye]?.front).toBeUndefined();
    expect(l[f.eye]?.behind).toBeDefined();
    const wings = [0, 1, 2, 3, 4].filter((i) => f.pos![i]!.depth === 1);
    for (const w of wings) expect(l[w]?.front).toBeUndefined(); // a full lane away from the arrowhead
    for (const i of [0, 1, 2, 3, 4].filter((j) => f.pos![j]!.depth === 2)) expect(f.pos![l[i]!.front!]!.depth).toBe(1); // the nearest one in front
    expect(seatLanes(f, [true, false, false, false, false]).every((x) => x.front == null && x.behind == null)).toBe(true);
  });
});

