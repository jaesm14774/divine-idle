import { claimAllGoals } from "../src/core/codex";
import { B } from "../src/core/balance";
import { HEROES } from "../src/core/data";
import {
  autoEquip, buyTalent, challengeNext, levelUpHero, levelUpMount, levelUpPet, mergeGear,
  prestige, rankUpHero, refineShards, setTeamSlot, starUpHero, summon, upgradeGear, canPrestige, setFormation, arrangeTeam,
} from "../src/core/game";
import { FORMATIONS, isUnlocked } from "../src/core/formation";
import { SHOP, buyAll, leftToday } from "../src/core/modes/shop";
import type { Session } from "../src/core/session";
import { Battle } from "../src/core/battle";
import { isNewFloor, prepareDungeon, unlockedLevel } from "../src/core/modes/dungeon";
import { sweepAll } from "../src/core/bulk";
import { rollDays } from "../src/core/modes/daily";
import { bestTeam } from "../src/core/autoteam";

/** A reasonable player: spends everything every few minutes. */
/** the sim's own clock (the Session clock is frozen at 0): runHours advances it so daily limits reset like real days */
let botNow = 0;
export function playerTurn(se: Session): void {
  const s = se.state;
  // a shopper saves: the last 3 turns of every hour skip spending (gold piles up), then the shop is emptied as far as the gold reaches
  const hourTurn = Math.round(botNow / 300_000) % 12;
  if (process.env.BOT_SHOP !== "off") {
    // only while today's stock is not yet bought; once it is, the bot plays normally (otherwise the skip alone distorts the measurement)
    if (hourTurn >= 9 && SHOP.some((it) => leftToday(s, botNow, it) > 0)) return;
    buyAll(s, botNow, se.rng);
  }
  while (s.ticket >= 1) { const r = summon(s, s.ticket >= 10 ? 10 : 1, se.rng); if (!r.ok) break; }
  // best 5 owned heroes by rarity/level/star
  const rank = (id: string) => {
    const d = HEROES.find((h) => h.id === id)!;
    const h = s.heroes[id]!;
    return B.rarityMult[d.rarity] * (1 + B.perLevel * (h.level - 1)) * (1 + B.starMult * h.star) + (d.role === "guard" ? 0.5 : 0);
  };
  const ids = Object.keys(s.heroes).sort((a, b) => rank(b) - rank(a)).slice(0, 5);
  // keep a guard in front if available
  const guards = ids.filter((i) => HEROES.find((h) => h.id === i)!.role === "guard");
  let ordered = [...guards.slice(0, 1), ...ids.filter((i) => !guards.slice(0, 1).includes(i))];
  // BOT_TEAM=auto: pick like the in-game 一鍵最佳隊伍 does (role mix, counters), without the battle sims
  if (process.env.BOT_TEAM === "auto") ordered = bestTeam(s, { sim: false }).filter((x): x is string => !!x);
  ordered.forEach((id, i) => setTeamSlot(s, i, id));
  // BOT_FORMATION=free (default) | best (the newest unlocked formation) | <formation id>: the balance numbers must be checked both ways
  const want = process.env.BOT_FORMATION ?? "free";
  const pick = want === "best" ? [...FORMATIONS].reverse().find((f) => isUnlocked(s, f))?.id ?? "free" : want;
  if (setFormation(s, pick).ok) arrangeTeam(s);
  for (const id of ordered) while (starUpHero(s, id).ok) {/* spend */}
  // BOT_REFINE=off skips 仙露煉魂; otherwise dew left after ranks, pets and mounts buys team shards (keeps a rank's worth in reserve)
  if (process.env.BOT_REFINE !== "off") for (const id of ordered) { while (s.dew > 5000 && refineShards(s, id).ok) {/* */} while (starUpHero(s, id).ok) {/* */} }
  for (let guard = 0; guard < 400; guard++) {
    let acted = false;
    for (const id of ordered) { if (rankUpHero(s, id).ok) acted = true; }
    // level the lowest team hero first
    const low = [...ordered].sort((a, b) => s.heroes[a]!.level - s.heroes[b]!.level)[0]!;
    if (levelUpHero(s, low).ok) acted = true;
    if (!acted) break;
  }
  for (const slot of ["weapon", "charm", "armor", "ring"] as const) {
    for (let tier = 0; tier < 4; tier++) while (mergeGear(s, slot, tier, se.rng).ok) {/* merge */}
  }
  autoEquip(s);
  for (const g of [...s.gear]) if (Object.values(s.equipped).some((m) => Object.values(m).includes(g.uid))) while (upgradeGear(s, g.uid).ok) {/* upgrade */}
  for (const id of Object.keys(s.pets)) { while (levelUpPet(s, id).ok) {/* */} }
  for (const id of Object.keys(s.mounts)) { while (levelUpMount(s, id).ok) {/* */} }
  // BOT_DUNGEON=1: push every open dungeon floor once a turn (free) and sweep the daily tries — measures what dungeons add to pacing
  if (process.env.BOT_DUNGEON) {
    rollDays(s, botNow);
    for (const d of B.dungeons) {
      const lv = unlockedLevel(s, d.id);
      if (!isNewFloor(s, d.id, lv)) continue;
      const c = prepareDungeon(s, d.id, lv, se.rng);
      if (c.ok) { const b = new Battle(s, 1, se.rng, c.value.setup); c.value.onEnd(b.runToEnd() === "win"); }
    }
    sweepAll(s, se.rng);
  }
  claimAllGoals(s);
  if (!s.autoPush && se.battle.stage <= s.cleared) challengeNext(s);
  se.restartBattle();
}

export function runHours(se: Session, hours: number, turnEverySec = 300, prestigeAt = 0): { stageByHour: number[]; prestiges: number; peak: number } {
  const out: number[] = [];
  let peak = 0, runBest = 0, lastGain = 0;
  let prestiges = 0;
  const totalTurns = Math.floor((hours * 3600) / turnEverySec);
  const perHour = Math.floor(3600 / turnEverySec);
  for (let i = 0; i < totalTurns; i++) {
    botNow = i * turnEverySec * 1000;
    playerTurn(se);
    for (let k = 0; k < turnEverySec / 0.1; k++) se.update(0.1, 1);
    peak = Math.max(peak, se.state.cleared);
    // prestigeAt > 0: reset the moment that stage is reached. prestigeAt < 0: reset after |prestigeAt| hours without a new best in this run.
    if (prestigeAt < 0) {
      if (se.state.cleared > runBest) { runBest = se.state.cleared; lastGain = i; }
    }
    const stalled = prestigeAt < 0 && i - lastGain >= (-prestigeAt * 3600) / turnEverySec;
    if (prestigeAt && canPrestige(se.state) && (prestigeAt > 0 ? se.state.cleared >= prestigeAt : stalled)) {
      runBest = 0; lastGain = i;
      if (prestige(se.state).ok) prestiges++;
      for (const t of ["t_atk", "t_hp", "t_gold"]) while (buyTalent(se.state, t).ok) {/* */}
      se.restartBattle();
    }
    if ((i + 1) % perHour === 0) out.push(se.state.cleared);
  }
  return { stageByHour: out, prestiges, peak };
}
