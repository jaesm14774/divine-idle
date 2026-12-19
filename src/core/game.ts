import { B } from "./balance";
import { GEAR, HEROES, MOUNTS, PETS, TALENTS, heroById, talentById } from "./data";
import {
  daoCurve, heroGear, idleRatePerHour, offlineCapHours, talentValue, teamPower, goldPerKill,
} from "./formulas";
import { track } from "./modes/daily";
import { addPassXp, defaultPremium } from "./premium";
import { defaultDomain } from "./modes/domain";
import { defaultAdventure, defaultPeak, defaultWar } from "./modes/v11-state";
import { defaultEvents } from "./modes/events";
import { defaultHorde } from "./modes/horde";
import { defaultPuzzles } from "./modes/puzzle";
import { extraBought, perks } from "./vip";
import { DEFAULT_FORMATION, FORMATIONS, arrange, formationById, isUnlocked } from "./formation";
import { Rng } from "./rng";
import { FOCUS_POLICIES, type GameState, type GearItem, type HeroState, type Slot } from "./types";

export const SAVE_VERSION = 11;
export type Result<T = unknown> = { ok: true; value: T } | { ok: false; msg: string };
const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (msg: string): Result<never> => ({ ok: false, msg });

/** whole UTC days since epoch: timezone-independent and monotonic */
export function dayKey(now: number): number {
  return Math.floor(now / 86_400_000);
}

export function createState(seed: number, now: number): GameState {
  const hero = (): HeroState => ({ level: 1, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 });
  return {
    version: SAVE_VERSION, savedAt: now, playMs: 0, rngState: seed >>> 0,
    stage: 1, cleared: 0, maxCleared: 0, autoPush: true,
    gold: 100, dew: 0, ticket: 10, dao: 0,
    heroes: { h_yunjie: hero(), h_puti: hero(), h_yecha: hero() },
    team: ["h_yunjie", "h_puti", "h_yecha", null, null],
    formation: DEFAULT_FORMATION,
    tactic: { focus: "front", holdStun: false },
    codex: { claimed: [] },
    bestiary: {},
    gear: [], equipped: {}, nextGearUid: 1,
    pets: {}, activePet: null, mounts: {},
    gacha: { sinceSSR: 0, sinceSR: 0, total: 0 },
    prestige: { count: 0, talents: {}, daoSpent: 0, best: 0, incense: 0 },
    quick: { day: dayKey(now), used: 0, lastAt: -1e15 },
    stats: { kills: 0, bossKills: 0 },
    tower: { best: 0 },
    shop: { day: dayKey(now), bought: {} },
    worldBoss: { day: dayKey(now), used: 0, best: 0, claimed: [], top: 0, eq: 0, carry: 0 },
    weekly: { week: Math.floor((dayKey(now) + 3) / 7), eq: 0, best: 0, tries: 0, claimed: [], top: 0, history: [] },
    dungeon: { day: dayKey(now), used: {}, cleared: {} },
    arena: { rating: 1000, best: 1000, day: dayKey(now), used: 0, refresh: 0, wins: 0, losses: 0, rewardDay: -1, carry: 0 },
    daily: { day: dayKey(now), progress: {}, done: [], milestones: [], signin: { streak: 0, lastDay: -1 } },
    rift: { day: dayKey(now), used: 0, extra: 0, best: 0, wins: 0, run: null },
    premium: defaultPremium(now),
    domain: defaultDomain(now, seed),
    duel: { day: dayKey(now), used: 0, rating: 1000, best: 1000, wins: 0, losses: 0, streak: 0, run: null },
    war: defaultWar(),
    peak: defaultPeak(dayKey(now)),
    adventure: defaultAdventure(),
    events: defaultEvents(now, seed),
    horde: defaultHorde(now),
    puzzles: defaultPuzzles(),
  };
}

// ---------------- heroes ----------------
export function levelCap(h: HeroState): number { return B.rankLevelCap(h.rank); }

/** 返本歸元 bookkeeping for a hero saved before it existed (or built without the fields): seed what it already spent with a
 *  conservative estimate (80% of the nominal 靈石, no 仙露) so the first level-up after loading cannot leave only that one level on record */
export function ensureInvested(h: HeroState): void {
  if (h.investedGold === undefined) {
    let nominal = 0;
    for (let lv = 1; lv < h.level; lv++) nominal += B.levelCost(lv);
    h.investedGold = Math.floor(nominal * 0.8);
  }
  if (h.investedDew === undefined) h.investedDew = 0;
}

export function levelUpHero(s: GameState, id: string, times = 1): Result<number> {
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  ensureInvested(h);
  let n = 0;
  for (let i = 0; i < times; i++) {
    if (h.level >= levelCap(h)) break;
    const cost = B.levelCost(h.level);
    if (s.gold < cost) break;
    s.gold -= cost; h.level++; h.investedGold = (h.investedGold ?? 0) + cost; n++;
  }
  if (n === 0) return fail(h.level >= levelCap(h) ? "已達等級上限，請先進階" : "靈石不足");
  track(s, "levelup", n);
  return ok(n);
}

export function rankUpHero(s: GameState, id: string): Result<number> {
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  if (h.rank >= B.maxRank) return fail("已達最高境界");
  if (h.level < levelCap(h)) return fail("需先升至等級上限");
  const cost = B.rankCostDew(h.rank);
  if (s.dew < cost) return fail("仙露不足");
  ensureInvested(h);
  s.dew -= cost; h.rank++; h.investedDew = (h.investedDew ?? 0) + cost;
  track(s, "levelup", 1);
  return ok(h.rank);
}

export function starUpHero(s: GameState, id: string): Result<number> {
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  if (h.star >= B.maxStar) return fail("已滿星");
  const need = B.starShards[h.star] as number;
  if (h.shards < need) return fail("魂魄碎片不足");
  h.shards -= need; h.star++;
  track(s, "levelup", 1);
  return ok(h.star);
}

/** 雙心法流派: switch a hero's active combat stance (0 = 正宗本源, 1 = 心法甲, 2 = 心法乙) */
export function setHeroStance(s: GameState, id: string, stance: 0 | 1 | 2): Result<0 | 1 | 2> {
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  const next: 0 | 1 | 2 = stance === 1 ? 1 : stance === 2 ? 2 : 0;
  if ((h.stance ?? 0) === next) return ok(next);
  h.stance = next;
  if (s.events) s.events.stats.stanceSwaps++;
  return ok(next);
}

/** 返本歸元 preview: exact gold/dew that resetting this hero to Lv1 Rank 0 will return (exploit-proof: never refunds free 傳功 dew) */
export function resetHeroPreview(s: GameState, id: string): { gold: number; dew: number } | null {
  const h = s.heroes[id];
  if (!h || (h.level <= 1 && h.rank <= 0)) return null;
  let nominalGold = 0;
  for (let lv = 1; lv < h.level; lv++) nominalGold += B.levelCost(lv);
  const gold = h.investedGold !== undefined ? Math.max(0, Math.floor(h.investedGold)) : Math.floor(nominalGold * 0.8);
  const dew = h.investedDew !== undefined ? Math.max(0, Math.floor(h.investedDew)) : 0;
  return { gold, dew };
}

/** 返本歸元: reset one hero to Lv1 / Rank 0 and return the real gold & dew invested (stars, shards, gear, stance are kept) */
export function resetHero(s: GameState, id: string): Result<{ gold: number; dew: number }> {
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  const p = resetHeroPreview(s, id);
  if (!p) return fail("此神明已是 1 級 0 階，無需回溯");
  h.level = 1;
  h.rank = 0;
  h.investedGold = 0;
  h.investedDew = 0;
  s.gold += p.gold;
  s.dew += p.dew;
  return ok(p);
}

/** 仙露煉魂: turn 仙露 into this god's own 魂魄碎片 (up to `refineBatch`, never past the next star; a full bar stars up at once) */
export const refineOpen = (s: GameState) => s.maxCleared >= B.refineOpenStage;
export function shardsToMax(h: HeroState): number {
  let n = -h.shards;
  for (let st = h.star; st < B.maxStar; st++) n += B.starShards[st] as number;
  return Math.max(0, n);
}
export function refineCost(s: GameState, id: string): { shards: number; dew: number } | null {
  const h = s.heroes[id], d = heroById.get(id);
  if (!h || !d || !refineOpen(s) || h.star >= B.maxStar) return null;
  // only up to the next star, at this star's price: buying every shard to 5★ at the 0★ price undercut the rising price (playtest round 4)
  const shards = Math.min(B.refineBatch, (B.starShards[h.star] as number) - h.shards);
  return shards > 0 ? { shards, dew: Math.round(shards * (B.refineDewPerShard[d.rarity] ?? 400) * (1 + B.refineStarStep * h.star)) } : null;
}
export function refineShards(s: GameState, id: string): Result<number> {
  if (!refineOpen(s)) return fail(`通關第 ${B.refineOpenStage} 關後開放仙露煉魂`);
  const h = s.heroes[id];
  if (!h) return fail("尚未獲得此神明");
  const c = refineCost(s, id);
  if (!c) return fail(h.star >= B.maxStar ? "已滿星" : "碎片已夠升星，請先升星");
  if (s.dew < c.dew) return fail(`仙露不足（需 ${c.dew}）`);
  s.dew -= c.dew; h.shards += c.shards;
  while (starUpHero(s, id).ok) {/* a full bar stars up at once, so the next press shows the next star's price */}
  track(s, "levelup", 1);
  return ok(c.shards);
}

export function setTeamSlot(s: GameState, slot: number, heroId: string | null): Result<null> {
  if (slot < 0 || slot >= 5) return fail("無效欄位");
  if (heroId && !s.heroes[heroId]) return fail("尚未獲得此神明");
  const next = [...s.team];
  if (heroId) {
    const from = next.indexOf(heroId);
    if (from >= 0) next[from] = next[slot] ?? null; // swap
  }
  next[slot] = heroId;
  if (next.every((x) => x === null)) return fail("隊伍不能為空");
  s.team = next; // only commit once the whole change is valid
  return ok(null);
}

/** move / swap two seats of the formation (drag one hero onto another) */
export function swapTeamSlots(s: GameState, a: number, b: number): Result<null> {
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= 5 || b >= 5) return fail("無效欄位");
  const next = [...s.team];
  [next[a], next[b]] = [next[b] ?? null, next[a] ?? null];
  if (next.every((x) => x === null)) return fail("隊伍不能為空");
  s.team = next;
  return ok(null);
}

/** pick a formation (must be unlocked by clearing its stage once) */
export function setFormation(s: GameState, id: string): Result<null> {
  const f = formationById.get(id);
  if (!f) return fail("沒有這個陣法");
  if (!isUnlocked(s, f)) return fail(`通關第 ${f.unlock} 關後解鎖`);
  s.formation = id;
  return ok(null);
}

/** 戰術: pick how auto-battle chooses targets and whether stuns are saved for charging enemies */
export function setTactic(s: GameState, patch: Partial<GameState["tactic"]>): Result<null> {
  if (patch.focus !== undefined) { if (!FOCUS_POLICIES.includes(patch.focus)) return fail("沒有這個戰術"); s.tactic.focus = patch.focus; }
  if (patch.holdStun !== undefined) s.tactic.holdStun = !!patch.holdStun;
  return ok(null);
}

/** reseat the current team for the chosen formation: sturdy roles forward, strikers on the 陣眼, healers behind */
export function arrangeTeam(s: GameState): Result<null> {
  const f = formationById.get(s.formation) ?? formationById.get(DEFAULT_FORMATION)!;
  s.team = arrange(s.team, f, (id) => heroById.get(id)?.role);
  return ok(null);
}

// ---------------- summon (祈願) ----------------
export interface PullResult { heroId: string; rarity: "R" | "SR" | "SSR"; isNew: boolean; shards: number; /** 仙露 made from shards past 5★ */ dew?: number }

export function pullChances(s: GameState): { ssr: number; sr: number } {
  const g = B.gacha;
  const n = s.gacha.sinceSSR + 1;
  let ssr = g.SSR;
  if (n >= g.hardPity) ssr = 1;
  else if (n >= g.softStart) ssr = Math.min(1, g.SSR + (n - g.softStart + 1) * g.softStep);
  return { ssr, sr: g.SR };
}

export function summon(s: GameState, count: 1 | 10, rng: Rng): Result<PullResult[]> {
  if (s.ticket < count) return fail("天命符不足");
  const firstTen = count === 10 && s.gacha.total === 0;
  s.ticket -= count;
  track(s, "summon");
  const out: PullResult[] = [];
  let newCount = 0;
  for (let i = 0; i < count; i++) {
    const { ssr, sr } = pullChances(s);
    let rarity: "R" | "SR" | "SSR";
    const roll = rng.next();
    if (roll < ssr) rarity = "SSR";
    else if (roll < ssr + sr || s.gacha.sinceSR + 1 >= B.gacha.srGuaranteeEvery) rarity = "SR";
    else rarity = "R";
    // First-ever 10-pull bad-luck protection: if 9 pulls produced < 2 new heroes, guarantee the 10th pull is an unowned SR+
    if (firstTen && i === 9 && newCount < 2 && rarity === "R") {
      rarity = "SR";
    }
    s.gacha.total++;
    if (rarity === "SSR") { s.gacha.sinceSSR = 0; s.gacha.sinceSR = 0; }
    else { s.gacha.sinceSSR++; s.gacha.sinceSR = rarity === "SR" ? 0 : s.gacha.sinceSR + 1; }
    const pool = HEROES.filter((h) => h.rarity === rarity);
    const unowned = firstTen && i === 9 && newCount < 2 ? pool.filter((h) => !s.heroes[h.id]) : [];
    const hero = rng.pick(unowned.length ? unowned : pool);
    const owned = s.heroes[hero.id];
    if (!owned) {
      s.heroes[hero.id] = { level: 1, star: 0, rank: 0, shards: 0, stance: 0, investedGold: 0, investedDew: 0 };
      newCount++;
      out.push({ heroId: hero.id, rarity, isNew: true, shards: 0 });
    } else {
      const sh = B.dupShards[rarity];
      owned.shards += sh;
      const dew = convertOverflow(s, hero.id);
      out.push({ heroId: hero.id, rarity, isNew: false, shards: sh, ...(dew ? { dew } : {}) });
    }
  }
  return ok(out);
}

// ---------------- gear (法器) ----------------
export function rollGear(s: GameState, stage: number, rng: Rng): GearItem {
  const maxTier = Math.min(4, Math.floor(stage / 35));
  const tiers: number[] = [];
  const weights: number[] = [];
  for (let t = Math.max(0, maxTier - 2); t <= maxTier; t++) { tiers.push(t); weights.push(Math.pow(0.35, maxTier - t)); }
  const tier = rng.weighted(tiers, weights);
  const set = rng.pick(GEAR.sets).id;
  const slot = rng.pick(GEAR.slots);
  return { uid: s.nextGearUid++, set, slot, tier, level: 0 };
}

export function addGear(s: GameState, item: GearItem): number {
  s.gear.push(item);
  let smelted = 0;
  if (s.gear.length > B.gearCap) {
    // drop the weakest unequipped item
    const eq = new Set(Object.values(s.equipped).flatMap((m) => Object.values(m)));
    const cand = s.gear.filter((g) => !eq.has(g.uid)).sort((a, b) => a.tier - b.tier || a.level - b.level);
    const worst = cand[0];
    if (worst) { smelted = smeltGold(worst); s.gold += smelted; s.gear.splice(s.gear.indexOf(worst), 1); }
  }
  return smelted;
}

// independent of level so upgrading then smelting can never be profitable
export const smeltGold = (g: GearItem) => Math.floor(B.gearSmeltGold(g.tier) as number);

export function upgradeGear(s: GameState, uid: number): Result<number> {
  const g = s.gear.find((x) => x.uid === uid);
  if (!g) return fail("找不到法器");
  if (g.level >= B.gearLevelCap(g.tier)) return fail("已達法器等級上限");
  const cost = B.gearLevelCost(g.tier, g.level);
  if (s.gold < cost) return fail("靈石不足");
  s.gold -= cost; g.level++;
  track(s, "levelup", 1);
  return ok(g.level);
}

function equippedUids(s: GameState): Set<number> {
  return new Set(Object.values(s.equipped).flatMap((m) => Object.values(m)));
}

export function smeltGear(s: GameState, uid: number): Result<number> {
  const g = s.gear.find((x) => x.uid === uid);
  if (!g) return fail("找不到法器");
  if (equippedUids(s).has(uid)) return fail("裝備中的法器不能分解");
  const gold = smeltGold(g);
  s.gold += gold;
  s.gear.splice(s.gear.indexOf(g), 1);
  return ok(gold);
}

/** merge 3 same-slot same-tier unequipped items into 1 random-set item of the next tier */
export function mergeGear(s: GameState, slot: Slot, tier: number, rng: Rng): Result<GearItem> {
  if (tier >= B.tierMult.length - 1) return fail("已是最高階");
  const eq = equippedUids(s);
  const pool = s.gear.filter((g) => g.slot === slot && g.tier === tier && !eq.has(g.uid));
  if (pool.length < B.gearMergeCount) return fail(`需要 ${B.gearMergeCount} 件未裝備的同部位同階法器`);
  pool.sort((a, b) => a.level - b.level);
  for (const g of pool.slice(0, B.gearMergeCount)) s.gear.splice(s.gear.indexOf(g), 1);
  const item: GearItem = { uid: s.nextGearUid++, set: rng.pick(GEAR.sets).id, slot, tier: tier + 1, level: 0 };
  s.gear.push(item);
  return ok(item);
}

export function equipGear(s: GameState, heroId: string, uid: number): Result<null> {
  const g = s.gear.find((x) => x.uid === uid);
  if (!g) return fail("找不到法器");
  if (!s.heroes[heroId]) return fail("尚未獲得此神明");
  for (const m of Object.values(s.equipped)) if (m[g.slot] === uid) delete m[g.slot];
  (s.equipped[heroId] ??= {})[g.slot] = uid;
  return ok(null);
}

export function unequipSlot(s: GameState, heroId: string, slot: Slot): void {
  const m = s.equipped[heroId];
  if (m) delete m[slot];
}

/** 法器重鑄套裝: change a Tier >= 1 gear item's set (天罡 / 菩提 / 九幽) for gold so players can complete 4pc builds */
export const reforgeGearCost = (g: GearItem) => Math.floor(B.gearSmeltGold(g.tier) * 2.5);
export function reforgeGearSet(s: GameState, uid: number, targetSet: string): Result<string> {
  const g = s.gear.find((x) => x.uid === uid);
  if (!g) return fail("找不到法器");
  if (g.tier < 1) return fail("靈階以上法器才可重鑄套裝");
  const setDef = GEAR.sets.find((x) => x.id === targetSet);
  if (!setDef) return fail("無效的套裝");
  if (g.set === targetSet) return fail("已是此套裝");
  const cost = reforgeGearCost(g);
  if (s.gold < cost) return fail(`靈石不足（需 ${cost}）`);
  s.gold -= cost;
  g.set = targetSet;
  return ok(setDef.name);
}

/** the team wears the best items by (tier, level): a god already wearing one of them keeps it, and the rest go out from the front
 *  slot backwards; returns how many slots changed item. (Tenth playtest: it used to deal every item again from the front, so after
 *  each plan change 一鍵養成 moved 12–20 items the plan had placed, 77 「換上最佳法器 16 件」 toasts in 6 days, with no change in wins.) */
export function autoEquip(s: GameState): number {
  const was = s.equipped;
  s.equipped = {};
  let n = 0;
  const on = s.team.filter((x): x is string => !!x);
  for (const slot of GEAR.slots) {
    const top = s.gear.filter((g) => g.slot === slot).sort((a, b) => b.tier - a.tier || b.level - a.level || a.uid - b.uid).slice(0, on.length);
    const free = new Set(top.map((g) => g.uid));
    for (const id of on) { const u = was[id]?.[slot]; if (u !== undefined && free.has(u)) { (s.equipped[id] ??= {})[slot] = u; free.delete(u); } }
    const rest = top.filter((g) => free.has(g.uid));
    for (const id of on) {
      if (s.equipped[id]?.[slot] !== undefined) continue;
      const it = rest.shift();
      if (!it) break;
      (s.equipped[id] ??= {})[slot] = it.uid;
      if (was[id]?.[slot] !== it.uid) n++;
    }
  }
  return n;
}

/** the gear a would-be line-up wears once fielded: each god keeps what it wears, and every empty slot takes the best item (tier, then
 *  level) that no one in the line-up wears (a leaver's or a bench god's, or a spare). Used to rate gods who are not fielded yet
 *  (a fresh SSR wears nothing, so it lost to any geared R god: playtest round 6) and by applyPlan, so the gear moves with the plan. */
export function teamGear(s: GameState, team: (string | null)[]): GameState["equipped"] {
  const on = team.filter((x): x is string => !!x);
  const next: GameState["equipped"] = {};
  for (const [hid, m] of Object.entries(s.equipped)) next[hid] = { ...m };
  const held = (uid: number) => on.some((id) => Object.values(next[id] ?? {}).includes(uid));
  for (const slot of GEAR.slots) {
    const spare = s.gear.filter((g) => g.slot === slot && !held(g.uid)).sort((a, b) => b.tier - a.tier || b.level - a.level || a.uid - b.uid);
    for (const id of on) {
      if (next[id]?.[slot] !== undefined) continue;
      const it = spare.shift();
      if (!it) break;
      for (const m of Object.values(next)) if (m[slot] === it.uid) delete m[slot];
      (next[id] ??= {})[slot] = it.uid;
    }
  }
  return next;
}

// ---------------- pets / mounts ----------------
export function syncUnlocks(s: GameState): string[] {
  const got: string[] = [];
  for (const p of PETS) if (!s.pets[p.id] && s.maxCleared >= p.unlock.stage) { s.pets[p.id] = { level: 1 }; got.push(`神獸・${p.name}`); if (!s.activePet) s.activePet = p.id; }
  for (const m of MOUNTS) if (!s.mounts[m.id] && s.maxCleared >= m.unlock.stage) { s.mounts[m.id] = { level: 1 }; got.push(`坐騎・${m.name}`); }
  return got;
}
export function levelUpPet(s: GameState, id: string): Result<number> {
  const p = s.pets[id];
  if (!p) return fail("尚未獲得此神獸");
  if (p.level >= B.petMaxLevel) return fail("已達上限");
  const cost = B.petLevelCostDew(p.level);
  if (s.dew < cost) return fail("仙露不足");
  s.dew -= cost; p.level++;
  track(s, "levelup", 1);
  return ok(p.level);
}
export function setActivePet(s: GameState, id: string): Result<null> {
  if (!s.pets[id]) return fail("尚未獲得此神獸");
  s.activePet = id;
  return ok(null);
}
export function levelUpMount(s: GameState, id: string): Result<number> {
  const m = s.mounts[id];
  if (!m) return fail("尚未獲得此坐騎");
  if (m.level >= B.mountMaxLevel) return fail("已達上限");
  const cost = B.mountLevelCostDew(m.level);
  if (s.dew < cost) return fail("仙露不足");
  s.dew -= cost; m.level++;
  track(s, "levelup", 1);
  return ok(m.level);
}

// ---------------- prestige 輪迴 ----------------
export const canPrestige = (s: GameState) => s.cleared >= B.prestigeMinStage;
/** 道果 a rebirth would pay now: only the part of this run beyond the best stage of every earlier rebirth */
export const pendingDao = (s: GameState) => (canPrestige(s) ? Math.max(0, B.daoTotal(s.cleared) - B.daoTotal(s.prestige.best)) : 0);
/** 道果之力 (attack, HP and gold %) now and right after a rebirth now; `big` when the step is worth suggesting
 *  (attack and HP both ×B.rebirthHint or more). Playtest round 5: a new player stayed stuck at 194 for a day because nothing said
 *  a rebirth at 120–140 would have made the team far stronger; a rebirth there came back past the old record in about 20 minutes. */
export function rebirthBoost(s: GameState): { before: number; after: number; big: boolean } {
  const t = s.dao + s.prestige.daoSpent, before = daoCurve(t), after = daoCurve(t + pendingDao(s));
  return { before, after, big: after > before && (1 + after) / (1 + before) >= B.rebirthHint };
}
/** worth suggesting now: a big step, a smaller one (×B.rebirthHintStalled) after B.rebirthStallMs without a new stage, or a small
 *  one (×B.rebirthHintLong) after B.rebirthLongStallMs */
/** `now` is play time (s.playMs), like recordAt */
export function rebirthWorth(s: GameState, now: number): boolean {
  const r = rebirthBoost(s);
  if (r.big) return s.recordAt === undefined || now - s.recordAt >= B.rebirthBigStallMs;
  if (s.recordAt === undefined || r.after <= r.before) return false;
  const stuck = now - s.recordAt, step = (1 + r.after) / (1 + r.before);
  const quickClimb = (s.prestige.climb?.ms ?? Infinity) <= B.rebirthLongClimbMs;
  return (stuck >= B.rebirthStallMs && step >= B.rebirthHintStalled) || (quickClimb && stuck >= B.rebirthLongStallMs && step >= B.rebirthHintLong);
}
/** the first stage whose clear makes a rebirth pay at least one 道果 */
export function daoNextStage(s: GameState): number {
  const want = B.daoTotal(s.prestige.best) + 1;
  let c = Math.max(B.prestigeMinStage, s.prestige.best + 1);
  while (B.daoTotal(c) < want && c < 1e6) c++;
  return c;
}

/** `now` (play time, s.playMs) records the climb (prestige.climb) so the next hint can say how long getting back took */
export function prestige(s: GameState, now?: number): Result<number> {
  if (!canPrestige(s)) return fail(`需先通關第 ${B.prestigeMinStage} 關`);
  const gain = pendingDao(s);
  if (gain <= 0) return fail(`這一世還沒超過上次輪迴的第 ${s.prestige.best} 關，輪迴結不出新道果（通關第 ${daoNextStage(s)} 關起才有）`);
  s.dao += gain;
  // 靈石 left at rebirth: half of it goes to 香火功德 instead of vanishing
  addMerit(s, s.gold * B.rebirthGoldMerit);
  if (now !== undefined) s.prestige.climb = { at: now, to: s.cleared };
  s.prestige.best = Math.max(s.prestige.best, s.cleared);
  s.prestige.count++;
  s.gold = 100; s.stage = 1; s.cleared = 0; s.autoPush = true; s.wallRetry = null; delete s.recordAt;
  // a 奇遇 buff counts cleared stages, which just went back to 0: drop it so it cannot last a whole new life
  if (s.adventure) s.adventure.buff = null;
  for (const h of Object.values(s.heroes)) { h.level = 1; h.rank = 0; h.investedGold = 0; h.investedDew = 0; }
  return ok(gain);
}

export const incenseUnlocked = (s: GameState) => s.maxCleared >= B.incenseUnlock;
/** 香火: one level for 靈石 (B.incenseCost); no cap */
export function offerIncense(s: GameState): Result<number> {
  if (!incenseUnlocked(s)) return fail(`通關第 ${B.incenseUnlock} 關後開放香火`);
  const lv = s.prestige.incense ?? 0;
  const cost = Math.max(0, B.incenseCost(lv) - (s.prestige.merit ?? 0));
  if (s.gold < cost) return fail("靈石不足");
  s.gold -= cost; s.prestige.incense = lv + 1; s.prestige.merit = 0;
  track(s, "levelup", 1);
  return ok(lv + 1);
}
/** 靈石 still needed for the next 香火 level, after the 功德 already paid in */
export const incenseDue = (s: GameState) => Math.max(0, B.incenseCost(s.prestige.incense ?? 0) - (s.prestige.merit ?? 0));
/** pay 靈石-worth into 香火功德; whole levels it completes are taken at once. Returns the levels gained (0 before 香火 opens) */
export function addMerit(s: GameState, worth: number): number {
  if (!incenseUnlocked(s) || !(worth > 0)) return 0;
  let m = (s.prestige.merit ?? 0) + Math.floor(worth), lv = s.prestige.incense ?? 0, n = 0;
  while (m >= B.incenseCost(lv) && n < 500) { m -= B.incenseCost(lv); lv++; n++; }
  s.prestige.incense = lv; s.prestige.merit = m;
  return n;
}
/** 仙露 one shard past 5★ turns into: a minute of idle 仙露 at the best stage */
export const overflowDewPerShard = (s: GameState) => (idleRatePerHour(s, Math.max(1, s.maxCleared)).dew / 60) * B.overflowDewMinutes;
/** shards held past what 5★ needs become 仙露; returns the 仙露 made */
export function convertOverflow(s: GameState, id: string): number {
  const h = s.heroes[id];
  if (!h) return 0;
  let need = 0;
  for (let st = h.star; st < B.maxStar; st++) need += B.starShards[st] as number;
  const over = h.shards - need;
  if (over <= 0) return 0;
  h.shards = need;
  const dew = Math.ceil(over * overflowDewPerShard(s));
  s.dew += dew;
  return dew;
}

export function buyTalent(s: GameState, id: string): Result<number> {
  const t = talentById.get(id);
  if (!t) return fail("未知天命");
  const lv = s.prestige.talents[id] ?? 0;
  if (lv >= t.max) return fail("已達上限");
  const cost = B.talentCost(lv);
  if (s.dao < cost) return fail("道果不足");
  s.dao -= cost; s.prestige.daoSpent += cost; s.prestige.talents[id] = lv + 1;
  track(s, "levelup", 1);
  return ok(lv + 1);
}

// ---------------- rewards: kills, clears ----------------
export function onKill(s: GameState, stage: number, boss: boolean, rng: Rng): { gold: number; gear: GearItem | null } {
  const ab = s.adventure?.buff && s.cleared < s.adventure.buff.until ? s.adventure.buff.gold : 0;
  const gold = Math.floor(goldPerKill(s, stage) * (boss ? 5 : 1) * (1 + ab));
  s.gold += gold; s.stats.kills++; track(s, "kill");
  if (boss) s.stats.bossKills++;
  let gear: GearItem | null = null;
  if (rng.next() < B.gearDropChance * (boss ? 5 : 1)) { gear = rollGear(s, stage, rng); addGear(s, gear); }
  return { gold, gear };
}

export interface ClearReward { first: boolean; dew: number; ticket: number; unlocked: string[]; /** passed by 前世之路 */ path?: boolean }
/** 前世之路 (tenth playtest): a climb back after a late rebirth re-fought 6–13 walls already beaten in an earlier life, each needing a
 *  new line-up search, for 3–17 hours. A stage at or below the rebirth record now falls even on a lost fight once the team's 戰力 is
 *  at least the lowest that ever pushed past it: walls re-hit per climb 8–10 → 3–5, climb 7–9 h → 3.6 h, day-7 stage the same or higher. */
export function pathPass(s: GameState, stage: number): boolean {
  const need = s.prestige.path?.[stage];
  return stage === s.cleared + 1 && stage <= s.prestige.best && need !== undefined && teamPower(s) >= need;
}
/** record the 戰力 that pushed past a stage, for 前世之路 */
export function recordPath(s: GameState, stage: number): void {
  const m = (s.prestige.path ??= {}), p = teamPower(s), was = m[stage];
  if (was === undefined || p < was) m[stage] = p;
}
export function onStageWin(s: GameState, stage: number, rng: Rng): ClearReward {
  const first = stage > s.maxCleared; // first-ever clear: survives prestige, so ticket rewards are not farmable
  const pushed = stage > s.cleared; // a new clear in this life (the wall fell)
  let ticket = 0;
  const boss = stage % 10 === 0;
  const dew = Math.floor(B.dewPerWin(stage) * (boss ? 3 : 1) * (1 + talentValue(s, "dew_pct")));
  if (stage > s.cleared) s.cleared = stage;
  if (first) {
    s.maxCleared = stage;
    if (stage % 5 === 0) ticket = Math.round((boss ? 2 : 1) * (1 + talentValue(s, "ticket_pct")));
  }
  s.dew += dew; s.ticket += ticket;
  track(s, "stage");
  if (boss) addPassXp(s, 10);
  // only clearing the wall ends a losing streak: farm wins between tries used to reset it, so 破關助力包 never showed up (ninth playtest)
  if (pushed) s.premium.loseStreak = 0;
  const unlocked = syncUnlocks(s);
  // a formation opens on its stage's first clear: say so, or the player never learns 陣法 exist (playtest round 3)
  if (first) for (const f of FORMATIONS) if (f.unlock > 0 && f.unlock === stage) unlocked.push(`陣法・${f.name}`);
  void rng;
  return { first, dew, ticket, unlocked };
}

/** farm wins still needed before the wall is tried again by itself (0 = due), or null when no retry is waiting */
export function wallRetryLeft(s: GameState): number | null {
  const r = s.wallRetry;
  if (!r) return null;
  // the back-off by losing streak never grew before the ninth playtest (farm wins reset the streak) and every pacing run went
  // without it; now that the streak survives farm wins it is capped at twice the count, not 8x (up to 120 farm wins of stall)
  const need = B.wallRetryWins * Math.min(2, 2 ** Math.max(0, s.premium.loseStreak - 1));
  return teamPower(s) >= r.power * B.wallRetryPower ? 0 : Math.max(0, need - r.wins);
}

/** which stage to fight next after a battle ends */
export function afterBattle(s: GameState, won: boolean): void {
  if (won && !s.autoPush && s.wallRetry && s.stage <= s.cleared) {
    // farming after a wall loss: go back to the wall after enough farm wins or a 戰力 rise. It used to stay off until the player
    // pressed 推關 again: 99 of 111 returns in playtest round 5 needed that press, even when the sim said the wall would fall
    s.wallRetry.wins++;
    if (wallRetryLeft(s) === 0) { s.wallRetry = null; s.autoPush = true; s.stage = s.cleared + 1; return; }
  }
  if (won) {
    if (s.autoPush && s.stage === s.cleared) s.stage = s.cleared + 1;
    else if (s.stage > s.cleared) s.stage = s.cleared + 1;
    else if (s.stage < s.cleared) {
      // a farm loss steps back one stage; a few wins in a row step back up, so one unlucky fight no longer leaves the idle
      // team farming lower and lower (live run, round 18: 85 slid to 78 while the team still won most fights there)
      s.farmWins = (s.farmWins ?? 0) + 1;
      if (s.farmWins >= B.farmClimbWins) { s.stage++; s.farmWins = 0; }
    }
    // otherwise stay on the same stage when farming (stage = cleared and autoPush off)
  } else {
    s.farmWins = 0;
    // lost: fall back to farming the last cleared stage, stop auto pushing. Losing while already farming steps back one more
    // stage, so an idle team never loses the same farm stage forever (one stage lost 162 times in a row in playtest round 4)
    if (s.stage > s.cleared) { s.premium.loseStreak++; s.stage = Math.max(1, s.cleared); s.wallRetry = { wins: 0, power: teamPower(s) }; }
    else s.stage = Math.max(1, s.stage - 1);
    s.autoPush = false;
  }
}
export function challengeNext(s: GameState): void { s.stage = s.cleared + 1; s.autoPush = true; s.wallRetry = null; }

// ---------------- offline / quick patrol ----------------
export interface IdleReward {
  seconds: number; gold: number; dew: number; ticket: number; gear: number; capped: boolean; smelted: number;
  /** offline only: real seconds away, the cap in hours and the efficiency applied (so the result screen can explain itself) */
  away?: number; capHours?: number; efficiency?: number;
}

function grantIdle(s: GameState, hours: number, rng: Rng, efficiency: number): IdleReward {
  const stage = Math.max(1, s.cleared);
  const rate = idleRatePerHour(s, stage);
  const gold = Math.floor(rate.gold * hours * efficiency);
  const dew = Math.floor(rate.dew * hours * efficiency);
  const tf = rate.ticket * hours * efficiency;
  const ticket = Math.floor(tf) + (rng.next() < tf - Math.floor(tf) ? 1 : 0);
  const gearN = Math.min(40, Math.floor(rate.gear * hours * efficiency));
  s.gold += gold; s.dew += dew; s.ticket += ticket;
  let smelted = 0;
  for (let i = 0; i < gearN; i++) smelted += addGear(s, rollGear(s, stage, rng));
  return { seconds: Math.floor(hours * 3600), gold, dew, ticket, gear: gearN, capped: false, smelted };
}

/** reward for time spent away. Idempotent per call because savedAt moves to `now`. */
export function applyOffline(s: GameState, now: number, rng: Rng): IdleReward | null {
  if (now <= s.savedAt) return null; // clock rewound: pay nothing and keep the later timestamp
  const elapsed = (now - s.savedAt) / 1000;
  s.savedAt = now;
  if (elapsed < 60) return null;
  const cap = offlineCapHours(s);
  const hours = Math.min(elapsed / 3600, cap);
  const r = grantIdle(s, hours, rng, B.offlineEfficiency);
  r.capped = elapsed / 3600 > cap;
  r.away = Math.floor(elapsed); r.capHours = cap; r.efficiency = B.offlineEfficiency;
  return r;
}

export const quickUnlocked = (s: GameState) => s.maxCleared >= B.quickMinStage;
/** hours one patrol pays: fewer in the first chapters, so a new player's first minutes are not skipped by three taps */
export const quickHours = (s: GameState) => (s.maxCleared < B.quickEarlyStage ? B.quickEarlyHours : B.quickClaimHours);
/** today's patrol limit: base + VIP / lifetime card + extra patrols bought with 仙玉 */
export const quickMax = (s: GameState, now: number) => B.quickClaimMax + perks(s).quick + extraBought(s, "quick", now);
export function quickClaimsLeft(s: GameState, now: number): number {
  return dayKey(now) > s.quick.day ? quickMax(s, now) : Math.max(0, quickMax(s, now) - s.quick.used);
}
/** `ignoreCooldown` is for the bulk button: it claims all of today's patrols back to back (the daily cap still applies) */
export function claimQuick(s: GameState, now: number, rng: Rng, ignoreCooldown = false): Result<IdleReward> {
  if (!quickUnlocked(s)) return fail(`通關第 ${B.quickMinStage} 關後開放快速巡遊`);
  if (dayKey(now) > s.quick.day) { s.quick.day = dayKey(now); s.quick.used = 0; } // only ever moves forward
  if (s.quick.used >= quickMax(s, now)) return fail("今日快速巡遊次數已用完");
  if (!ignoreCooldown && now - s.quick.lastAt < B.quickClaimCooldownMs) return fail("巡遊冷卻中，請稍候");
  s.quick.used++; s.quick.lastAt = now;
  track(s, "patrol");
  return ok(grantIdle(s, quickHours(s), rng, 1));
}

export { heroById, TALENTS, heroGear };
