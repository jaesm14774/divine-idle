// 抗控: a boss can't be stunned for the whole fight (playtest round 14: the world boss sat stunned, no phase or 魔威 ever played)
import { describe, expect, it } from "vitest";
import { B } from "../src/core/balance";
import { Battle } from "../src/core/battle";
import { createState } from "../src/core/game";
import { Rng } from "../src/core/rng";

function bossFight() {
  const s = createState(7, 0);
  for (const h of Object.values(s.heroes)) h.level = 60;
  const b = new Battle(s, 10, new Rng(5));
  const x = b as unknown as { wave: number; spawnWave(): void };
  x.wave = 2; x.spawnWave();
  const boss = b.enemies.find((e) => e.arch === "boss")!;
  return { b, boss };
}
type Priv = { applyEffect(c: unknown, e: unknown, m: number, cache: Map<unknown, unknown>): void; t: number };
const stun = (b: Battle, boss: { uid: number }, dur = 2) => {
  const p = b as unknown as Priv;
  const caster = b.allies[0]!;
  const cache = new Map([["enemy_one", [boss]]]);
  p.applyEffect(caster, { type: "stun", target: "enemy_one", dur }, 1, cache);
};

describe("Boss stun diminishing returns", () => {
  it("Given a boss stunned again and again, When each stun lands right after the last, Then each is shorter and the 4th misses", () => {
    const { b, boss } = bossFight();
    const p = b as unknown as Priv;
    const lens: number[] = [];
    for (let i = 0; i < 4; i++) {
      const before = Math.max(boss.stunUntil, p.t);
      stun(b, boss);
      lens.push(+(Math.max(boss.stunUntil, p.t) - before).toFixed(2));
      p.t = Math.max(p.t, boss.stunUntil);
    }
    const base = 2 * B.bossStunMult;
    expect(lens).toEqual([base * B.bossCcDr[0]!, base * B.bossCcDr[1]!, base * B.bossCcDr[2]!, 0].map((v) => +v.toFixed(2)));
    expect(b.events.some((e) => e.kind === "mark" && e.text === "抗控")).toBe(true);
  });

  it("Given a boss that shrugged stuns off, When it goes unstunned for the reset time, Then a stun lands in full again", () => {
    const { b, boss } = bossFight();
    const p = b as unknown as Priv;
    for (let i = 0; i < 4; i++) { stun(b, boss); p.t = Math.max(p.t, boss.stunUntil); }
    p.t += B.bossCcReset + 0.1;
    stun(b, boss);
    expect(boss.stunUntil - p.t).toBeCloseTo(2 * B.bossStunMult, 5);
  });
});
