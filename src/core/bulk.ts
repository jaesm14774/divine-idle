// 一鍵功能 — "do it all" versions of the repeatable actions, so a player never has to tap the same button dozens of times.
// Every function works on the plain GameState in one go (the UI saves and redraws once) and returns a short report of
// what it spent and gained. The rules are the single-step functions of game.ts and the modes: nothing here can do
// something a patient player could not do by hand. 輪迴 (prestige) is deliberately NOT bulk-able, and bulk smelting is
// opt-in per tier.
import { claimAllGoals } from "./codex";
import { claimAllPremium } from "./premium";
import { claimWbAll, quickWorldBoss, wbAttemptsLeft, wbQuickOpen } from "./modes/worldboss";
import { claimWeeklyAll } from "./modes/weekly";
import { claimArenaChest } from "./modes/arena";
import { B } from "./balance";
import { fmtNum } from "./fmt";
import { idleRatePerHour } from "./formulas";
import { TALENTS, heroById } from "./data";
import { GEAR } from "./data";
import {
  addMerit, autoEquip, buyTalent, claimQuick, convertOverflow, ensureInvested, refineOpen, incenseUnlocked, levelCap, offerIncense, refineCost, refineShards, levelUpHero, levelUpMount, levelUpPet, mergeGear,
  quickClaimsLeft, quickUnlocked, rankUpHero, smeltGear, starUpHero, summon, upgradeGear,
} from "./game";
import { claimMilestone, claimSignin, claimTask, signedToday } from "./modes/daily";
import { entriesLeft, sweepDungeon } from "./modes/dungeon";
import type { Rng } from "./rng";
import type { GameState, GearItem } from "./types";
import type { PullResult } from "./game";

export interface BulkReport { ok: boolean; lines: string[] }
const rep = (lines: string[]): BulkReport => ({ ok: lines.length > 0, lines });
const none = (why: string): BulkReport => ({ ok: false, lines: [why] });

const equippedSet = (s: GameState): Set<number> => new Set(Object.values(s.equipped).flatMap((m) => Object.values(m)));

// ---------------------------------------------------------------- heroes
/** one hero: level to the cap (or as far as the stones go), then rank up when the dew allows, and keep going */
export function growHero(s: GameState, id: string): BulkReport {
  const h = s.heroes[id];
  if (!h) return none("尚未獲得此神明");
  const before = { level: h.level, rank: h.rank, star: h.star };
  for (let guard = 0; guard < 400; guard++) {
    const lv = levelUpHero(s, id, 200);
    const rk = lv.ok && h.level >= levelCap(h) ? rankUpHero(s, id) : { ok: false as const, msg: "" };
    if (!lv.ok && !rk.ok) break;
    if (lv.ok && !rk.ok && h.level < levelCap(h)) break; // out of stones before the cap
    if (!rk.ok && h.level >= levelCap(h)) break;
  }
  while (starUpHero(s, id).ok) { /* spend every shard that completes a star */ }
  const lines: string[] = [];
  if (h.level > before.level) lines.push(`等級 ${before.level} → ${h.level}`);
  if (h.rank > before.rank) lines.push(`境界 ${before.rank} → ${h.rank}`);
  if (h.star > before.star) lines.push(`星級 ${before.star} → ${h.star}`);
  return lines.length ? rep(lines) : none(h.level >= levelCap(h) ? "資源不足，無法再進階" : "靈石不足");
}

/**
 * Spend stones (and dew / shards) over a group of heroes — and optionally their worn gear — one cheapest step at a time,
 * so nobody is left behind and no single item eats the whole budget.
 */
function growCore(s: GameState, ids: string[], withGear: boolean): { lv: number; rk: number; st: number; gear: number } {
  const out = { lv: 0, rk: 0, st: 0, gear: 0 };
  const wornOf = (): GearItem[] => {
    if (!withGear) return [];
    return [...equippedSet(s)].map((u) => s.gear.find((g) => g.uid === u)).filter((g): g is GearItem => !!g);
  };
  for (let guard = 0; guard < 20000; guard++) {
    for (const id of ids) {
      while (starUpHero(s, id).ok) out.st++;
      const h = s.heroes[id];
      while (h && h.level >= levelCap(h) && rankUpHero(s, id).ok) out.rk++;
    }
    let best: { cost: number; run: () => void } | null = null;
    for (const id of ids) {
      const h = s.heroes[id];
      if (!h || h.level >= levelCap(h)) continue;
      const cost = B.levelCost(h.level);
      if (cost <= s.gold && (!best || cost < best.cost)) best = { cost, run: () => { levelUpHero(s, id, 1); out.lv++; } };
    }
    for (const g of wornOf()) {
      if (g.level >= B.gearLevelCap(g.tier)) continue;
      const cost = B.gearLevelCost(g.tier, g.level);
      if (cost <= s.gold && (!best || cost < best.cost)) best = { cost, run: () => { upgradeGear(s, g.uid); out.gear++; } };
    }
    if (!best) break;
    best.run();
  }
  return out;
}

export type GrowPolicy = "team" | "even" | "squads";
export const GROW_POLICY_NAME: Record<GrowPolicy, string> = {
  team: "出戰優先",
  even: "全體平均",
  squads: "爭鋒三隊",
};

function policyIds(s: GameState, policy: GrowPolicy): string[] {
  if (policy === "even") return Object.keys(s.heroes);
  if (policy === "squads") {
    const set = new Set<string>();
    for (const sq of s.war?.squads ?? []) for (const id of sq) if (id && s.heroes[id]) set.add(id);
    if (set.size > 0) return [...set];
  }
  return s.team.filter((x): x is string => !!x && !!s.heroes[x]);
}

/** the whole team (or every owned hero, or war squads): always the cheapest next level first */
export function growHeroes(s: GameState, scope: "team" | "all" | "squads" = "team"): BulkReport {
  const ids = scope === "all" ? Object.keys(s.heroes) : policyIds(s, scope === "squads" ? "squads" : "team");
  if (ids.length === 0) return none("沒有可培養的神明");
  const r = growCore(s, ids, false);
  const lines: string[] = [];
  if (r.lv) lines.push(`共升 ${r.lv} 級`);
  if (r.rk) lines.push(`進階 ${r.rk} 次`);
  if (r.st) lines.push(`升星 ${r.st} 次`);
  return lines.length ? rep(lines) : none("靈石、仙露或碎片不足");
}

// ---------------------------------------------------------------- gear
/** one piece to its level cap (or as far as the stones go) */
export function upgradeGearMax(s: GameState, uid: number): BulkReport {
  const g = s.gear.find((x) => x.uid === uid);
  if (!g) return none("找不到法器");
  const from = g.level;
  while (upgradeGear(s, uid).ok) { /* keep going */ }
  return g.level > from ? rep([`法器 +${from} → +${g.level}`]) : none(g.level >= B.gearLevelCap(g.tier) ? "已達等級上限" : "靈石不足");
}

/** every worn piece, cheapest next level first, so the stones spread evenly */
export function upgradeWornGear(s: GameState): BulkReport {
  const worn = [...equippedSet(s)].map((u) => s.gear.find((g) => g.uid === u)).filter((g): g is GearItem => !!g);
  if (worn.length === 0) return none("沒有穿戴中的法器");
  let n = 0;
  for (let guard = 0; guard < 6000; guard++) {
    const open = worn.filter((g) => g.level < B.gearLevelCap(g.tier)).sort((a, b) => B.gearLevelCost(a.tier, a.level) - B.gearLevelCost(b.tier, b.level));
    const g = open[0];
    if (!g || !upgradeGear(s, g.uid).ok) break;
    n++;
  }
  return n ? rep([`穿戴法器共升 ${n} 級`]) : none("靈石不足或已全部滿級");
}

/** what smelting everything unequipped at or below `maxTier` would pay (the UI asks once before doing it) */
export function smeltPreview(s: GameState, maxTier: number): { count: number; gold: number } {
  const eq = equippedSet(s);
  let count = 0, gold = 0;
  for (const g of s.gear) if (!eq.has(g.uid) && g.tier <= maxTier) { count++; gold += Math.floor(B.gearSmeltGold(g.tier)); }
  return { count, gold };
}
export function smeltBulk(s: GameState, maxTier: number): BulkReport {
  const eq = equippedSet(s);
  const uids = s.gear.filter((g) => !eq.has(g.uid) && g.tier <= maxTier).map((g) => g.uid);
  let gold = 0;
  for (const u of uids) { const r = smeltGear(s, u); if (r.ok) gold += r.value; }
  return uids.length ? rep([`分解 ${uids.length} 件，靈石 +${fmtNum(gold)}`]) : none("沒有可分解的法器");
}

/** merge every full stack of 3 (same slot, same tier, not worn), lowest tier first, until nothing is left to merge */
export function mergeAll(s: GameState, rng: Rng): BulkReport {
  let n = 0;
  for (let guard = 0; guard < 400; guard++) {
    let did = false;
    for (let tier = 0; tier < B.tierMult.length - 1 && !did; tier++) for (const slot of GEAR.slots) { if (mergeGear(s, slot, tier, rng).ok) { n++; did = true; break; } }
    if (!did) break;
  }
  return n ? rep([`合成 ${n} 次`]) : none(`沒有湊滿 ${B.gearMergeCount} 件的同部位同階法器`);
}

// ---------------------------------------------------------------- pets, mounts, talents
function spendDew(s: GameState, kind: "pet" | "mount"): number {
  const pool = kind === "pet" ? s.pets : s.mounts;
  const up = kind === "pet" ? levelUpPet : levelUpMount;
  let n = 0;
  for (let guard = 0; guard < 6000; guard++) {
    const ids = Object.keys(pool).filter((id) => (pool[id] as { level: number }).level < (kind === "pet" ? B.petMaxLevel : B.mountMaxLevel));
    ids.sort((a, b) => (pool[a] as { level: number }).level - (pool[b] as { level: number }).level);
    // the active pet first, then the lowest levels; a pet whose next level is too dear is skipped, not the end of the loop
    const order = kind === "pet" && s.activePet && ids.includes(s.activePet) ? [s.activePet, ...ids.filter((x) => x !== s.activePet)] : ids;
    if (!order.some((id) => up(s, id).ok)) break;
    n++;
  }
  return n;
}
export function growPets(s: GameState): BulkReport { const n = spendDew(s, "pet"); return n ? rep([`神獸共升 ${n} 級`]) : none("仙露不足或已滿級"); }
export function growMounts(s: GameState): BulkReport { const n = spendDew(s, "mount"); return n ? rep([`坐騎共升 ${n} 級`]) : none("仙露不足或已滿級"); }

/** buy talents round-robin (each talent one level at a time) until the 道果 runs out */
export function buyTalents(s: GameState): BulkReport {
  let n = 0;
  for (let guard = 0; guard < 400; guard++) {
    let did = false;
    for (const t of TALENTS) if (buyTalent(s, t.id).ok) { n++; did = true; }
    if (!did) break;
  }
  return n ? rep([`天命共升 ${n} 級`]) : none("道果不足或已全部滿級");
}

/** 仙露煉魂 for these gods: the cheapest next batch of shards first, until the 仙露 runs out. Late saves sat on 20k–3.7M 仙露
 *  with ★0 SSRs in the team because nothing pointed here (seventh playtest: 40k 仙露 put 4 SSRs up a star, wall 1/12 → 12/12). */
export function refineTeam(s: GameState, ids: string[], reserve = 0): BulkReport {
  let n = 0;
  const star0 = Object.fromEntries(ids.map((id) => [id, s.heroes[id]?.star ?? 0]));
  for (let guard = 0; guard < 2000; guard++) {
    let best: { id: string; dew: number } | null = null;
    for (const id of ids) { const c = refineCost(s, id); if (c && c.dew <= s.dew - reserve && (!best || c.dew < best.dew)) best = { id, dew: c.dew }; }
    if (!best || !refineShards(s, best.id).ok) break;
    n++;
  }
  const stars = ids.reduce((a, id) => a + (s.heroes[id]?.star ?? 0) - (star0[id] ?? 0), 0);
  return n ? rep([`仙露煉魂 ${n} 次${stars ? `，升星 ${stars} 次` : ""}`]) : none("仙露不足或已滿星");
}

/** 仙露 the line-up still needs for its next 境界 (one rank-up per god not at the top rank): 煉魂 keeps this much back.
 *  Levels usually hit the 靈石 wall long before the rank cap, so waiting for a topped line-up left 13k–87k 仙露 idle (eighth playtest). */
export function dewReserve(s: GameState, ids: string[]): number {
  let n = 0;
  for (const id of ids) { const h = s.heroes[id]; if (h && h.rank < B.maxRank) n += B.rankCostDew(h.rank); }
  return n;
}

/** the line-up is at the top level and rank: the only things left to buy are stars and 香火 */
export const lineupTopped = (s: GameState, ids: string[]): boolean =>
  ids.length > 0 && ids.every((id) => { const h = s.heroes[id]; return !!h && h.rank >= B.maxRank && h.level >= levelCap(h); });

/** 香火: offer as many levels as the 靈石 buys */
export function offerIncenseAll(s: GameState): BulkReport {
  if (!incenseUnlocked(s)) return none(`通關第 ${B.incenseUnlock} 關後開放香火`);
  const from = s.prestige.incense ?? 0;
  for (let guard = 0; guard < 500; guard++) if (!offerIncense(s).ok) break;
  const to = s.prestige.incense ?? 0;
  return to > from ? rep([`香火 Lv${from} → Lv${to}`]) : none("靈石不足");
}

// ---------------------------------------------------------------- gacha
/** pull with every 天命符 (at most `cap` pulls per tap) */
export function summonAll(s: GameState, rng: Rng, cap = 100): { report: BulkReport; results: PullResult[] } {
  const results: PullResult[] = [];
  let left = Math.min(cap, s.ticket);
  while (left > 0) {
    const n: 1 | 10 = left >= 10 ? 10 : 1;
    const r = summon(s, n, rng);
    if (!r.ok) break;
    results.push(...r.value); left -= n;
  }
  if (results.length === 0) return { report: none("天命符不足"), results };
  const ssr = results.filter((x) => x.rarity === "SSR").length, sr = results.filter((x) => x.rarity === "SR").length;
  const fresh = results.filter((x) => x.isNew).length;
  return { report: rep([`共抽 ${results.length} 次：SSR ${ssr}、SR ${sr}`, fresh ? `新神明 ${fresh} 位` : "沒有新神明（碎片已入帳）"]), results };
}

// ---------------------------------------------------------------- daily
/** sign in, claim every finished task, then every reachable activity chest */
export function claimDailyAll(s: GameState, now: number): BulkReport {
  const lines: string[] = [];
  if (!signedToday(s, now)) { const r = claimSignin(s, now); if (r.ok) lines.push(...r.value); }
  let tasks = 0;
  for (const t of B.daily.tasks) if (claimTask(s, t.id).ok) tasks++;
  if (tasks) lines.push(`領取 ${tasks} 個任務`);
  let boxes = 0;
  for (const m of B.daily.milestones) { const r = claimMilestone(s, m.pts); if (r.ok) { boxes++; lines.push(...r.value); } }
  if (boxes) lines.push(`開啟 ${boxes} 個活躍度寶箱`);
  return lines.length ? rep(lines) : none("今天沒有可領的獎勵");
}

/** use every remaining sweep of every dungeon you can already sweep (new floors are free to push, so no try needs keeping) */
export function sweepAll(s: GameState, rng: Rng): BulkReport {
  let runs = 0, gear = 0;
  const g0 = s.gold, d0 = s.dew, t0 = s.ticket;
  for (const d of B.dungeons) {
    while (entriesLeft(s, d.id) > 0) {
      const r = sweepDungeon(s, d.id, rng);
      if (!r.ok) break;
      runs++;
      for (const line of r.value) { const m = /^法器 ×(\d+)$/.exec(line); if (m) gear += Number(m[1]); }
    }
  }
  if (!runs) return none("沒有可掃蕩的副本（需先通關、且今日還有次數）");
  // totals from the purse itself (a full bag smelts gear into 靈石, which counts here too)
  const got = [s.gold > g0 ? `靈石 +${fmtNum(s.gold - g0)}` : "", s.dew > d0 ? `仙露 +${fmtNum(s.dew - d0)}` : "", s.ticket > t0 ? `天命符 +${s.ticket - t0}` : "", gear ? `法器 ×${gear}` : ""];
  return rep([`掃蕩 ${runs} 次`, ...got.filter(Boolean)]);
}

/** all of today's 快速巡遊 claims, ignoring the 10 s button cooldown */
export function quickAll(s: GameState, now: number, rng: Rng): BulkReport {
  let n = 0; let gold = 0;
  if (!quickUnlocked(s)) return none(`通關第 ${B.quickMinStage} 關後開放快速巡遊`);
  while (quickClaimsLeft(s, now) > 0) {
    const r = claimQuick(s, now, rng, true);
    if (!r.ok) break;
    n++; gold += (r.value as { gold?: number }).gold ?? 0;
  }
  return n ? rep([`巡遊 ${n} 次${gold ? `，靈石 +${fmtNum(gold)}` : ""}`]) : none("今日巡遊次數已用完");
}

// ---------------------------------------------------------------- the two big buttons
/**
 * 一鍵養成: wear the best gear, then spread stones over the team and worn gear, dew over ranks, pets and mounts.
 * It never touches prestige, smelting or the gacha, and it only spends what the single-step buttons would.
 */
/** ninth playtest: late saves threw away most pulled shards and sat on millions of 仙露. Shards past 5★ become 仙露; once every
 *  god owned is at 5★ (nothing left for 仙露 to buy), 仙露 above a couple of hours' income is offered to 香火 as 功德 */
export function spendLeftovers(s: GameState, ids: string[]): string[] {
  const out: string[] = [];
  let dew = 0;
  for (const id of Object.keys(s.heroes)) dew += convertOverflow(s, id);
  if (dew) out.push(`滿星後多出的碎片化為仙露 ${fmtNum(dew)}`);
  if (!incenseUnlocked(s) || !refineOpen(s) || !lineupTopped(s, ids)) return out;
  if (Object.keys(s.heroes).some((id) => heroById.has(id) && s.heroes[id]!.star < B.maxStar)) return out;
  const rate = idleRatePerHour(s, Math.max(1, s.maxCleared));
  if (!(rate.dew > 0)) return out;
  const extra = Math.floor(s.dew - rate.dew * B.meritDewKeepHours);
  if (extra <= 0) return out;
  s.dew -= extra;
  const lv = addMerit(s, extra * (rate.gold / rate.dew) * B.meritDewRate);
  out.push(`多餘仙露 ${fmtNum(extra)} 供奉為香火功德${lv ? `，香火升 ${lv} 級` : ""}`);
  return out;
}

export function oneClickGrow(s: GameState, policy: GrowPolicy = "team"): BulkReport {
  const lines: string[] = [];
  if (s.gear.length > 0) { const n = autoEquip(s); if (n) lines.push(`換上最佳法器 ${n} 件`); }
  const ids = policyIds(s, policy);
  const r = growCore(s, ids, true);
  if (r.lv) lines.push(`神明共升 ${r.lv} 級`);
  if (r.rk) lines.push(`進階 ${r.rk} 次`);
  if (r.st) lines.push(`升星 ${r.st} 次`);
  // stars cost only that god's own shards, so bench gods get theirs too instead of piling shards up
  let bench = 0;
  for (const id of Object.keys(s.heroes)) if (!ids.includes(id)) while (starUpHero(s, id).ok) bench++;
  if (bench) lines.push(`候補神明升星 ${bench} 次`);
  if (r.gear) lines.push(`穿戴法器共升 ${r.gear} 級`);
  for (const x of [growPets(s), growMounts(s), s.dao > 0 ? buyTalents(s) : none("")]) if (x.ok) lines.push(...x.lines);
  // 仙露 above what the next 境界 needs goes to stars; 靈石 goes to 香火 only once the line-up is at the top level and rank,
  // so neither takes what the next level or rank-up needs
  const rf = refineTeam(s, ids, dewReserve(s, ids)); if (rf.ok) lines.push(...rf.lines);
  if (lineupTopped(s, ids) && incenseUnlocked(s)) { const x = offerIncenseAll(s); if (x.ok) lines.push(...x.lines); }
  // the line-up is at full stars: what 仙露 is left goes to the bench, SSRs first, so the next 先培養後備 starts higher
  // (eighth playtest: late saves sat on 2–4M 仙露 with nothing to spend it on)
  if (lineupTopped(s, ids) && ids.every((id) => !refineCost(s, id))) {
    const rank = (id: string) => ({ SSR: 0, SR: 1, R: 2 } as Record<string, number>)[heroById.get(id)?.rarity ?? "R"] ?? 3;
    const bench = Object.keys(s.heroes).filter((id) => !ids.includes(id) && heroById.has(id)).sort((a, b) => rank(a) - rank(b) || (s.heroes[b]!.star - s.heroes[a]!.star) || a.localeCompare(b));
    for (const id of bench) { const r = refineTeam(s, [id]); if (r.ok) lines.push(`候補${heroById.get(id)!.name}${r.lines[0]}`); if (!s.dew) break; }
  }
  lines.push(...spendLeftovers(s, ids));
  return lines.length ? rep(lines) : none("資源不足，沒有可養成的項目");
}

/** 一鍵日常: sign in, claim tasks and chests, quick patrols, sweeps, instant 世界王 fights, then claim (sweeps run before the claim so the tasks they finish are paid in the same press), 世界王 and 周天試煉 tiers, the 鬥法 rank chest, then finished 圖鑑／成就 goals */
/** `fights` false skips the instant 世界王 fights: the agenda asks this on a copy every render and must stay cheap */
export function oneClickDaily(s: GameState, now: number, rng: Rng, fights = true): BulkReport {
  const lines: string[] = [];
  const push = (r: BulkReport) => { if (r.ok) lines.push(...r.lines); };
  push(quickAll(s, now, rng)); push(sweepAll(s, rng)); push(claimDailyAll(s, now));
  // 世界王 attempts left are fought instantly once the player has fought one for real (快速挑戰 claims what they earn)
  if (fights && wbQuickOpen(s) && wbAttemptsLeft(s, now) > 0) { const w = quickWorldBoss(s, now, rng); if (w.ok) lines.push(...w.lines); }
  { const w = claimWbAll(s, now); if (w.ok) lines.push(...w.lines); }
  { const w = claimWeeklyAll(s, now); if (w.ok) lines.push(...w.lines); }
  { const a = claimArenaChest(s); if (a.ok) lines.push(a.value.join("　")); }
  { const g = claimAllGoals(s); if (g.ok) lines.push(...g.lines); }
  lines.push(...claimAllPremium(s, now)); // 月卡／終身卡仙玉、VIP 禮包、天命令、首儲禮 (claims only, nothing is bought)
  if (lines.length) return rep(lines);
  // nothing a tap can do: say which of today's tasks still need playing, rather than "all done" while some are open
  const open = B.daily.tasks.filter((t) => !s.daily.done.includes(t.id) && (s.daily.progress[t.id] ?? 0) < t.need);
  if (!open.length) return none("今日的日常都做完了");
  const list = open.slice(0, 3).map((t) => `${t.name}（${Math.min(t.need, s.daily.progress[t.id] ?? 0)}/${t.need}）`).join("、");
  return none(`一鍵能領的都領完了。還要自己打：${list}${open.length > 3 ? ` 等 ${open.length} 項` : ""}`);
}

// ---------------------------------------------------------------- 傳功 (catch-up)
/** 傳功 halves the price of raising a god up to the team: a fresh SSR at Lv1 should be usable today, not after a week of grinding */
export const CATCHUP_DISCOUNT = 0.25;
/** 境界 that 傳功 passes on cost no 仙露 (ninth playtest: one-click growth had spent the 仙露, so 傳功 stopped at Lv60 and new SSRs sat on the bench) */
export const CATCHUP_DEW = 0;
/** the level 傳功 aims for: the fifth-highest of the other gods (the level a line-up of five already reaches) */
export function catchUpTarget(s: GameState, id: string): number {
  const lv = Object.entries(s.heroes).filter(([k]) => k !== id).map(([, h]) => h.level).sort((a, b) => b - a);
  return lv.length ? (lv[Math.min(4, lv.length - 1)] as number) : 1;
}
/** what 傳功 would cost to reach the target (only as far as the ranks it needs), or null when there is nothing to do */
export function catchUpCost(s: GameState, id: string): { level: number; gold: number; dew: number } | null {
  const h = s.heroes[id];
  if (!h) return null;
  const to = catchUpTarget(s, id);
  if (h.level >= to) return null;
  let lv = h.level, rank = h.rank, gold = 0, dew = 0;
  while (lv < to) {
    if (lv >= B.rankLevelCap(rank)) { if (rank >= B.maxRank) break; dew += Math.ceil(B.rankCostDew(rank) * CATCHUP_DEW); rank++; continue; }
    gold += Math.ceil(B.levelCost(lv) * CATCHUP_DISCOUNT); lv++;
  }
  return lv > h.level ? { level: lv, gold, dew } : null;
}
/** how far 傳功 gets with the 靈石 and 仙露 in hand right now (the full price above can be out of reach: seventh playtest) */
export function catchUpReach(s: GameState, id: string): { level: number; gold: number; dew: number; target: number } | null {
  const h = s.heroes[id];
  if (!h) return null;
  const c = structuredClone(s);
  if (!catchUpHero(c, id).ok) return null;
  return { level: c.heroes[id]!.level, gold: s.gold - c.gold, dew: s.dew - c.dew, target: catchUpTarget(s, id) };
}
/** 培養後備: 傳功 a bench god, then 煉魂 it with the 仙露 the line-up's next 境界 does not need (the eighth playtest's wall
 *  breaker: 齊天大聖 and 奧丁 raised this way took a 0/12 wall to 11/12; 模擬找打法 never looked at the bench) */
export function trainBench(s: GameState, id: string): BulkReport {
  const team = s.team.filter((x): x is string => !!x && !!s.heroes[x] && x !== id);
  const lines: string[] = [];
  const c = catchUpHero(s, id); if (c.ok) lines.push(c.lines[0]!);
  const r = refineTeam(s, [id], dewReserve(s, team)); if (r.ok) lines.push(...r.lines);
  return lines.length ? rep(lines) : none("資源不足");
}

/** 傳功: raise one god toward the team's level at a quarter of the 靈石 and no 仙露, as far as the stones go */
export function catchUpHero(s: GameState, id: string): BulkReport {
  const h = s.heroes[id];
  if (!h) return none("尚未獲得此神明");
  const to = catchUpTarget(s, id);
  if (h.level >= to) return none("已經跟上隊伍的等級");
  const before = { level: h.level, rank: h.rank };
  ensureInvested(h);
  let gold = 0, dew = 0;
  while (h.level < to) {
    if (h.level >= B.rankLevelCap(h.rank)) {
      const c = Math.ceil(B.rankCostDew(h.rank) * CATCHUP_DEW);
      if (h.rank >= B.maxRank || s.dew < c) break;
      s.dew -= c; dew += c; h.rank++; continue;
    }
    const c = Math.ceil(B.levelCost(h.level) * CATCHUP_DISCOUNT);
    if (s.gold < c) break;
    s.gold -= c; gold += c; h.level++;
  }
  if (h.level === before.level) return none(h.level >= B.rankLevelCap(h.rank) ? "仙露不足，無法進階" : "靈石不足");
  h.investedGold = (h.investedGold ?? 0) + gold;
  h.investedDew = (h.investedDew ?? 0) + dew;
  const lines = [`${heroById.get(id)?.name ?? id} 等級 ${before.level} → ${h.level}${h.rank > before.rank ? `，境界 ${before.rank} → ${h.rank}` : ""}`, `花費靈石 ${fmtNum(gold)}（傳功只要四分之一，境界不花仙露）`];
  if (h.level < to) lines.push(`資源不夠，還差 ${to - h.level} 級才跟上隊伍`);
  return rep(lines);
}
