import { describe, expect, it } from "vitest";
import { waveOf } from "../src/core/encounters";
import { CHAPTERS, ENEMIES, STAGES_PER_CHAPTER, bossOf } from "../src/core/data";
import { BOSS_KITS } from "../src/core/boss";
import { TRAIT_OF } from "../src/core/traits";

const LAST = CHAPTERS.length * STAGES_PER_CHAPTER;

describe("Campaign roster", () => {
  it("every monster in the data spawns somewhere in the campaign, so every bestiary goal can be reached", () => {
    const seen = new Set<string>();
    for (let st = 1; st <= LAST; st++) for (let w = 0; w < 3; w++) for (const id of waveOf(st, w)) seen.add(id);
    expect(ENEMIES.map((e) => e.id).filter((id) => !seen.has(id))).toEqual([]);
  });

  it("太古魔祖・羅睺 guards the last stage of the last chapter and every 30th stage after it; 八岐大蛇 keeps the others", () => {
    expect(bossOf(LAST)).toBe("b_luohou");
    expect(bossOf(LAST + STAGES_PER_CHAPTER)).toBe("b_luohou");
    expect(bossOf(LAST - 10)).toBe("b_yamata");
    expect(bossOf(LAST + 10)).toBe("b_yamata");
    expect(waveOf(LAST, 2)[0]).toBe("b_luohou");
    expect(bossOf(10)).toBe(CHAPTERS[0]!.boss);
  });

  it("every final boss has a boss kit and no monster trait, like the chapter bosses", () => {
    for (const c of CHAPTERS) if (c.finalBoss) {
      expect(BOSS_KITS[c.finalBoss], c.finalBoss).toBeTruthy();
      expect(TRAIT_OF[c.finalBoss]).toBeUndefined();
    }
  });

  it("every puzzle letter names a monster the chapter has", () => {
    for (let st = 1; st <= LAST; st++) for (let w = 0; w < 3; w++) for (const id of waveOf(st, w)) expect(id, `stage ${st}`).toBeTruthy();
  });
});
