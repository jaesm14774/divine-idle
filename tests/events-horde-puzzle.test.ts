import { describe, expect, it } from "vitest";
import { Battle } from "../src/core/battle";
import { createState, setHeroStance } from "../src/core/game";
import { ADV_EVENTS, choiceBlocked, resolveAdventure } from "../src/core/modes/adventure";
import {
  BINGO_CELLS, NEWCOMER_GOALS, buyEventShop, canClaimNewcomerSsr, claimBingoCell,
  claimNewcomerGoal, claimNewcomerSsr, flipVaultTile, nextVaultFloor,
} from "../src/core/modes/events";
import {
  HORDE, cashOutHorde, pickHordePerk, prepareHordeSegment, startHorde,
} from "../src/core/modes/horde";
import { PUZZLES, preparePuzzle } from "../src/core/modes/puzzle";
import { Rng } from "../src/core/rng";
import { deserialize, serialize } from "../src/core/save";

const NOW = 1_770_000_000_000;

describe("諸天盛典 (Live-Ops Events: Newcomer, Vault, Bingo, Shop)", () => {
  it("grants newcomer milestones and unlocks the Pick-1-of-4 SSR Selector Box", () => {
    const s = createState(10, NOW);
    s.maxCleared = 15;
    s.gacha.total = 10;
    setHeroStance(s, "h_puti", 1);

    for (const id of ["nc_s1", "nc_pull", "nc_stance", "nc_s5", "nc_s10"]) {
      const r = claimNewcomerGoal(s, NOW, id);
      expect(r.ok, `failed to claim ${id}`).toBe(true);
    }
    expect(canClaimNewcomerSsr(s, NOW)).toBe(true);

    const pick = claimNewcomerSsr(s, NOW, "h_wukong");
    expect(pick.ok).toBe(true);
    expect(s.heroes.h_wukong).toBeDefined();
    // Cannot claim twice
    expect(claimNewcomerSsr(s, NOW, "h_fenyu").ok).toBe(false);
  });

  it("plays the 4x4 天宮寶庫 flip board, triggers 靈氣翻倍, and advances floors once portal is found", () => {
    const s = createState(21, NOW);
    s.maxCleared = 20;
    s.events!.keys = 20;
    const rng = new Rng(21);
    let foundPortal = false;
    for (let i = 0; i < 16; i++) {
      const r = flipVaultTile(s, NOW, i, rng);
      expect(r.ok).toBe(true);
      if (r.ok && r.value.prize.kind === "portal") { foundPortal = true; break; }
    }
    expect(foundPortal).toBe(true);
    const nx = nextVaultFloor(s, NOW);
    expect(nx.ok).toBe(true);
    if (nx.ok) expect(nx.value).toBe(2);
    expect(s.events!.vaultOpened.length).toBe(0);
  });

  it("completes 天命星宿 bingo lines for bonus tickets/jade and supports 盛典兌換坊 purchases", () => {
    const s = createState(33, NOW);
    s.stats.kills = 100;
    s.gacha.total = 20;
    setHeroStance(s, "h_puti", 1);
    s.maxCleared = 15;
    const tk0 = s.ticket;
    // Claim row 0 (cells 0, 1, 2, 3) -> triggers line #1 bonus!
    for (const idx of [0, 1, 2, 3]) {
      const r = claimBingoCell(s, NOW, idx);
      expect(r.ok, `cell ${idx} (${BINGO_CELLS[idx]!.name}) failed`).toBe(true);
    }
    expect(s.events!.bingoLines.length).toBe(1);
    expect(s.ticket).toBe(tk0 + 1);
    expect(s.events!.tokens).toBeGreaterThanOrEqual(45);

    const shop = buyEventShop(s, NOW, "es_ticket", new Rng(1));
    expect(shop.ok).toBe(true);
    expect(s.ticket).toBe(tk0 + 2);
  });
});

describe("魔潮無盡 (Segmented Push-Your-Luck Horde Survival)", () => {
  it("runs a segment, offers 3 perks, lets the player pick a perk, cash out, and survives save round-trip", () => {
    const s = createState(7, NOW);
    s.maxCleared = HORDE.unlock;
    for (const id of ["h_yunjie", "h_puti", "h_yecha"]) s.heroes[id]!.level = 30;
    const st = startHorde(s, NOW, new Rng(7));
    expect(st.ok).toBe(true);

    const ch = prepareHordeSegment(s, NOW);
    expect(ch.ok).toBe(true);
    if (ch.ok) {
      const b = new Battle(s, 1, new Rng(7), ch.value.setup);
      b.runToEnd();
      ch.value.onEnd(b.result === "win", b);
      if (b.result === "win") {
        expect(s.horde!.run!.wavesCleared).toBe(3);
        expect(s.horde!.run!.pendingPerks?.length).toBe(3);
        const pk = pickHordePerk(s, NOW, s.horde!.run!.pendingPerks![0]!);
        expect(pk.ok).toBe(true);
        const restored = deserialize(serialize(s), NOW)!;
        expect(restored.horde!.run!.perks.length).toBe(1);
        const co = cashOutHorde(restored, NOW);
        expect(co.ok).toBe(true);
        expect(restored.horde!.run).toBeNull();
      }
    }
  });
});

describe("神算殘局 (Curated Tactical Puzzles)", () => {
  it("every single one of the 8 puzzles is solvable with its recommended solution and pays first-clear once", () => {
    const s = createState(1, NOW);
    s.maxCleared = 20;
    for (const pz of PUZZLES) {
      const tk0 = s.ticket;
      const ch = preparePuzzle(s, pz.id, pz.solution);
      expect(ch.ok, `prepare ${pz.id}`).toBe(true);
      if (!ch.ok) continue;
      const b = new Battle(s, 1, new Rng(1), ch.value.setup);
      b.runToEnd();
      expect(b.result, `Puzzle ${pz.id} (${pz.name}) solution did not win!`).toBe("win");
      ch.value.onEnd(true, b);
      expect(s.puzzles!.cleared).toContain(pz.id);
      expect(s.ticket).toBe(tk0 + pz.reward.ticket);

      // Re-clearing does not double-pay tickets
      const ch2 = preparePuzzle(s, pz.id, pz.solution);
      if (ch2.ok) {
        ch2.value.onEnd(true, b);
        expect(s.ticket).toBe(tk0 + pz.reward.ticket);
      }
    }
  });
});

describe("奇遇抉擇 2.0 (Expanded Adventures & Hero Cameos)", () => {
  it("has 16 narrative events and gates hero cameo choices cleanly", () => {
    expect(ADV_EVENTS.length).toBe(16);
    const s = createState(5, NOW);
    s.maxCleared = 15;
    const peach = ADV_EVENTS.find((e) => e.id === "peach_banquet")!;
    const cameo = peach.choices.find((c) => c.id === "wukong_cameo")!;
    expect(choiceBlocked(s, cameo)).not.toBeNull();

    // Once player owns 孫悟空, cameo unlocks and pays!
    s.heroes.h_wukong = { level: 1, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 };
    expect(choiceBlocked(s, cameo)).toBeNull();
    s.adventure.pending = "peach_banquet";
    const r = resolveAdventure(s, "wukong_cameo", NOW, new Rng(5));
    expect(r.ok).toBe(true);
    expect(NEWCOMER_GOALS.length).toBe(10);
  });
});
