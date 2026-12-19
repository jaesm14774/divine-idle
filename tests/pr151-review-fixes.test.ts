// Regression tests for the PR #151 review findings (double wave perks, weekly bingo re-claim, legacy 返本歸元, puzzle focus leak, 論道 symmetry).
import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { catchUpHero } from "../src/core/bulk";
import { B } from "../src/core/balance";
import { createState, levelUpHero, resetHero, resetHeroPreview } from "../src/core/game";
import { claimBingoCell, ensureEvents } from "../src/core/modes/events";
import { prepareHordeSegment, startHorde } from "../src/core/modes/horde";
import { PUZZLES, preparePuzzle } from "../src/core/modes/puzzle";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";

const NOW = 1_770_000_000_000;
const DAY = 86_400_000;

describe("開波增益只套用一次", () => {
  it("a setup battle (here 魔潮 with 護陣金光) gives each ally exactly one wave shield", () => {
    const s = createState(7, NOW);
    s.maxCleared = 20;
    expect(startHorde(s, NOW, new Rng(7)).ok).toBe(true);
    s.horde!.run!.perks.push("hp_wall");
    const ch = prepareHordeSegment(s, NOW);
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    const b = new Battle(s, 1, new Rng(7), ch.value.setup);
    expect(b.allies.length).toBeGreaterThan(0);
    for (const a of b.allies) {
      expect(a.shields.length, `${a.name} shields`).toBe(1);
      expect(a.shields[0]!.amt).toBe(Math.floor(a.maxHp * 0.15));
    }
  });

  it("開盾反傷 stance shields once per wave in a setup battle", () => {
    const s = createState(1, NOW);
    s.maxCleared = 20;
    const pz = PUZZLES[3]!; // 殘局四: athena 心法甲 = shield_bash
    const ch = preparePuzzle(s, pz.id, { ...pz.solution, stances: { h_athena: 1 } });
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    const athena = b.allies.find((a) => a.defId === "h_athena")!;
    expect(athena.stance).toBe("shield_bash");
    expect(athena.shields.length).toBe(1);
  });
});

describe("天命星宿每週不可零操作重領", () => {
  it("the second week counts only progress made since that week began", () => {
    const s = createState(33, NOW);
    s.stats.kills = 100;
    s.gacha.total = 20;
    expect(claimBingoCell(s, NOW, 0).ok).toBe(true);
    expect(claimBingoCell(s, NOW, 1).ok).toBe(true);
    expect(s.events!.bingoBase).toBeUndefined(); // first week: lifetime totals count

    const later = NOW + 8 * DAY;
    ensureEvents(s, later);
    expect(s.events!.bingoClaimed).toEqual([]);
    expect(s.events!.bingoBase).toBeDefined();
    // nothing done this week: the lifetime totals no longer light a cell
    expect(claimBingoCell(s, later, 0).ok).toBe(false);
    expect(claimBingoCell(s, later, 1).ok).toBe(false);
    // doing the work again does
    s.stats.kills += 40;
    s.gacha.total += 10;
    expect(claimBingoCell(s, later, 0).ok).toBe(true);
    expect(claimBingoCell(s, later, 1).ok).toBe(true);
  });

  it("keeps the weekly baseline through a save round-trip", () => {
    const s = createState(34, NOW);
    s.stats.kills = 100;
    const later = NOW + 8 * DAY;
    ensureEvents(s, later);
    const restored = deserialize(serialize(s), later)!;
    expect(restored.events!.bingoBase).toEqual(s.events!.bingoBase);
    expect(claimBingoCell(restored, later, 0).ok).toBe(false);
  });
});

describe("返本歸元 對舊存檔", () => {
  const nominalTo = (level: number) => {
    let n = 0;
    for (let lv = 1; lv < level; lv++) n += B.levelCost(lv);
    return Math.floor(n * 0.8);
  };
  const legacy = (level: number) => {
    const s = createState(5, NOW);
    s.heroes.h_puti!.level = level;
    delete s.heroes.h_puti!.investedGold;
    delete s.heroes.h_puti!.investedDew;
    return s;
  };

  it("backfills a conservative estimate on load", () => {
    const s = deserialize(serialize(legacy(19)), NOW)!;
    expect(s.heroes.h_puti!.investedGold).toBe(nominalTo(19));
    expect(s.heroes.h_puti!.investedDew).toBe(0);
  });

  it("a first level-up after loading does not erase what was spent before", () => {
    const s = legacy(19);
    s.gold = 1e9;
    levelUpHero(s, "h_puti", 1);
    const pv = resetHeroPreview(s, "h_puti")!;
    expect(pv.gold).toBe(nominalTo(19) + B.levelCost(19));
    expect(resetHero(s, "h_puti").ok).toBe(true);
  });

  it("傳功 on a legacy hero also keeps the estimate", () => {
    const s = legacy(10);
    s.gold = 1e9;
    s.dew = 1e9;
    for (const id of ["h_yunjie", "h_chiyan", "h_yaochi", "h_leiding", "h_nezha"]) {
      s.heroes[id] = { level: 20, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 };
    }
    const r = catchUpHero(s, "h_puti");
    expect(r.ok).toBe(true);
    const gain = nominalTo(10);
    expect(s.heroes.h_puti!.level).toBeGreaterThan(10);
    expect(s.heroes.h_puti!.investedGold!).toBeGreaterThan(gain);
  });
});

describe("神算殘局不碰存檔裡的集火設定", () => {
  it("passes the focus through the battle setup and leaves state.tactic alone", () => {
    const s = createState(1, NOW);
    s.maxCleared = 20;
    s.tactic.focus = "front";
    const pz = PUZZLES[0]!;
    const ch = preparePuzzle(s, pz.id, { ...pz.solution, focus: "back" });
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    expect(s.tactic.focus).toBe("front"); // untouched even before the battle ends (a reload mid-puzzle cannot leak it)
    expect(ch.value.setup.focus).toBe("back");
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    expect((b as unknown as { tactic: { focus: string } }).tactic.focus).toBe("back");
    expect(deserialize(serialize(s), NOW)!.tactic.focus).toBe("front");
  });
});

describe("論道 (fair) 兩側對稱", () => {
  it("a hero's saved stance does not leak into a fair battle that grants none", () => {
    const s = createState(1, NOW);
    s.maxCleared = 20;
    s.heroes.h_athena = { level: 1, star: 0, rank: 0, shards: 0, stance: 1, investedGold: 0, investedDew: 0 };
    const pz = PUZZLES[3]!;
    const ch = preparePuzzle(s, pz.id, { team: pz.solution.team, formation: pz.solution.formation });
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    for (const a of b.allies) expect(a.stance, `${a.name} should have no stance`).toBeUndefined();
  });

  it("a puzzle that names stances still grants them", () => {
    const s = createState(1, NOW);
    s.maxCleared = 20;
    const pz = PUZZLES[3]!;
    const ch = preparePuzzle(s, pz.id, pz.solution);
    expect(ch.ok).toBe(true);
    if (!ch.ok) return;
    const b = new Battle(s, 1, new Rng(1), ch.value.setup);
    expect(b.allies.some((a) => a.stance)).toBe(true);
  });
});

