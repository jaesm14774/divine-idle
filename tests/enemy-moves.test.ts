// 妖物招式: every ordinary monster acts on its own, telegraphs the heavy ones, and each move has a counter.
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { ENEMIES } from "../src/core/data";
import { ENEMY_MOVES, GAZE_NAME, moveOf } from "../src/core/enemy-moves";
import { createState } from "../src/core/game";
import { monsterFoe } from "../src/core/modes/common";
import { Rng } from "../src/core/rng";
import { stageMoves } from "../src/core/encounters";

const TARGETS = new Set(["enemy_one", "enemy_back", "enemy_all", "ally_all", "ally_lowhp", "self"]);

function fight(defIds: string[], stageEq = 40) {
  const s = createState(7, 0); s.maxCleared = s.cleared = stageEq;
  return new Battle(s, stageEq, new Rng(3), { waves: [defIds.map((id) => monsterFoe(id, stageEq))], limit: 90, bgId: "test", label: "" });
}

describe("妖物招式", () => {
  it("every ordinary monster has its own move (or its 凝視), with a desc and a counter", () => {
    for (const e of ENEMIES.filter((x) => x.arch !== "boss")) expect(!!moveOf(e.id) || !!GAZE_NAME[e.id], e.id).toBe(true);
    const ids = Object.values(ENEMY_MOVES).map((m) => m.id);
    expect(new Set(ids).size).toBe(ids.length);
    const names = Object.values(ENEMY_MOVES).map((m) => m.name);
    expect(new Set(names).size).toBe(names.length);
    for (const [id, m] of Object.entries(ENEMY_MOVES)) {
      expect(ENEMIES.some((e) => e.id === id), id).toBe(true);
      expect(m.desc.length, id).toBeGreaterThan(3); expect(m.counter.length, id).toBeGreaterThan(3);
      expect(m.effects.length, id).toBeGreaterThan(0);
      for (const f of m.effects) expect(TARGETS.has(f.target), `${id} ${f.type}`).toBe(true);
      const arch = ENEMIES.find((e) => e.id === id)!.arch;
      // swarms act at once; brutes and casters always telegraph
      if (arch === "swarm") expect(m.windup, id).toBe(0); else expect(m.windup, id).toBeGreaterThan(0);
    }
  });

  it("monsters really cast their moves in a fight, and the heavy ones charge first", () => {
    const b = fight(["e_shanxiao", "e_xiaogui", "e_huyao"]);
    // a team that can neither die nor kill: watch the monsters for 30 seconds
    for (const a of b.allies) { a.maxHp = a.hp = 1e12; a.stats = { ...a.stats, atk: 0 }; a.skill = null; }
    const cast = new Set<string>(); const charged = new Set<string>();
    for (let i = 0; i < 300 && b.result === "ongoing"; i++) {
      b.step(0.1);
      for (const e of b.events) {
        const u = b.enemies.find((x) => x.uid === e.src); if (!u) continue;
        if (e.kind === "cast" && e.text) cast.add(e.text);
        if (e.kind === "charge" && e.text) charged.add(e.text);
      }
      b.events.length = 0;
    }
    expect([...cast]).toEqual(expect.arrayContaining(["撼山擊", "鬼火亂竄", "狐火燎原"]));
    expect(charged.has("撼山擊")).toBe(true);
    expect(charged.has("鬼火亂竄")).toBe(false); // a swarm move never charges
  });

  it("a stun during the charge cancels a brute's move", () => {
    const b = fight(["e_shanxiao"]);
    const u = b.enemies[0]!;
    u.skill!.cdUntil = 0; u.nextAct = 0;
    b.step(0.1);
    expect(u.windup).toBeGreaterThan(0);
    // what a hero's stun does to a charging monster
    (b as unknown as { applyEffect: (c: unknown, e: unknown, m: number, cache: Map<unknown, unknown>) => void })
      .applyEffect(b.allies[0], { type: "stun", target: "enemy_one", dur: 2 }, 1, new Map([["enemy_one", [u]]]));
    expect(u.windup).toBe(0);
    expect(b.events.some((e) => e.kind === "interrupt" && e.dst === u.uid)).toBe(true);
  });

  it("重傷 (溺魂水咒) cuts the healing heroes receive, and the 謎 adds cooldown", () => {
    const b = fight(["e_shuigui"]);
    const h = b.allies.find((a) => a.alive)!;
    h.hp = 1;
    const heal = (b as unknown as { heal: (d: unknown, a: number, s: unknown) => void }).heal.bind(b);
    heal(h, 1000, h); const full = h.hp - 1;
    h.hp = 1; h.buffs.push({ stat: "heal_pct", value: -0.5, until: b.t + 10 });
    heal(h, 1000, h); const cut = h.hp - 1;
    expect(cut).toBeLessThan(full);
    expect(cut).toBeGreaterThanOrEqual(Math.floor(full * 0.5) - 1);

    const c = fight(["e_sphinx"]);
    const hero = c.allies.find((a) => a.skill)!;
    const before = hero.skill!.cdUntil;
    (c as unknown as { applyEffect: (c: unknown, e: unknown, m: number, cache: Map<unknown, unknown>) => void })
      .applyEffect(c.enemies[0], { type: "cdcut", target: "enemy_all", value: -3 }, 1, new Map([["enemy_all", [hero]]]));
    expect(hero.skill!.cdUntil).toBeGreaterThanOrEqual(Math.max(before, c.t) + 3 - 1e-9);
  });

  it("the stage card lists the moves of the stage", () => {
    const mv = stageMoves(41);
    expect(mv.length).toBeGreaterThan(0);
    for (const m of mv) expect(m.who.length).toBeGreaterThan(0);
  });
});
