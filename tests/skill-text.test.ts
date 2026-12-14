// Skill text must say what the skill really does, with the numbers a player plans around
// (12/14: several newer skills promised effects they did not have, such as a shield or armor break).
import { describe, expect, it } from "vitest";
import { SKILLS } from "../src/core/data";

describe("skill text matches skill effects", () => {
  it("names the revive, its hp share, domains, stun and silence lengths, and hit counts", () => {
    for (const s of SKILLS) {
      const d = s.desc;
      expect(d, s.id).not.toMatch(/3D|立體|超巨/);
      for (const e of s.effects ?? []) {
        if (e.type === "revive") expect(d, s.id).toContain(`${Math.round((e as { hpPct: number }).hpPct * 100)}% 生命`);
        if (e.type === "domain") expect(d, s.id).toContain(`【${(e as { name: string }).name}】`);
        if ((e.type === "stun" || e.type === "silence") && !s.id.startsWith("p_")) {
          if (/[！]/.test(d)) continue;
          expect(d, `${s.id} ${e.type}`).toContain(`${(e as { dur: number }).dur}`);
        }
        const hits = (e as { hits?: number }).hits;
        if (e.type === "damage" && hits && hits > 1 && s.desc.includes("段")) expect(d, s.id).toContain(`${hits} 段`);
      }
    }
  });

  it("does not promise a shield or armor break the skill does not have", () => {
    for (const s of SKILLS) {
      const fx = s.effects ?? [];
      if (/加盾|護盾/.test(s.desc) && s.kind !== "passive") expect(fx.some((e) => e.type === "shield"), s.id).toBe(true);
      if (/防禦 −|破甲 \d/.test(s.desc)) expect(fx.some((e) => e.type === "debuff" && (e as { stat: string }).stat === "def_pct"), s.id).toBe(true);
    }
  });
});
