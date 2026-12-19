import { goalById, goalProgress } from "./codex";
import { B } from "./balance";
import { GEAR, TALENTS, enemyById, heroById, mountById, petById, setById } from "./data";
import { SAVE_VERSION, createState, dayKey, ensureInvested } from "./game";
import { enemyStats } from "./formulas";
import { DEFAULT_FORMATION, formationById, isUnlocked } from "./formation";
import { FOCUS_POLICIES, type GameState } from "./types";
import { normalizePremium } from "./premium";
import { normalizeRift } from "./modes/rift";
import { normalizeDomain } from "./modes/domain";
import { normalizeDuel } from "./modes/duel";
import { normalizeAdventureShell, normalizePeakShell, normalizeWarShell } from "./modes/v11-state";
import { normalizeEvents } from "./modes/events";
import { normalizeHorde } from "./modes/horde";
import { normalizePuzzles } from "./modes/puzzle";

/** Storage boundary. A future online build swaps this for an HTTP-backed store
 *  that sends the same versioned JSON to a server which re-validates it. */
export interface SaveStore {
  read(): string | null;
  write(data: string): void;
  /** keep an unreadable save for recovery instead of losing it */
  backup?(raw: string): void;
  /** the previous good save, if the store keeps one */
  readBackup?(): string | null;
}

export class LocalSaveStore implements SaveStore {
  constructor(private key = "divine_idle_save_v1") {}
  read(): string | null {
    try { return localStorage.getItem(this.key); } catch { return null; }
  }
  write(data: string): void {
    try {
      const prev = localStorage.getItem(this.key);
      localStorage.setItem(this.key, data); // the current progress is written first
      // keep the previous save, like a .bak file, but never replace a good backup with unreadable data
      if (prev && deserialize(prev, 0)) {
        try { localStorage.setItem(`${this.key}_bak`, prev); } catch { /* quota: the main save already succeeded */ }
      }
    } catch { /* storage may be blocked */ }
  }
  readBackup(): string | null {
    try { return localStorage.getItem(`${this.key}_bak`); } catch { return null; }
  }
  backup(raw: string): void {
    try { localStorage.setItem(`${this.key}_unreadable_${Date.now()}`, raw); } catch { /* ignore */ }
  }
}

export class MemorySaveStore implements SaveStore {
  data: string | null = null;
  backups: string[] = [];
  previous: string | null = null;
  readBackup() { return this.previous; }
  backup(raw: string) { this.backups.push(raw); }
  read() { return this.data; }
  write(d: string) {
    if (this.data && deserialize(this.data, 0)) this.previous = this.data; // same guard as LocalSaveStore
    this.data = d;
  }
}

const migrations: Record<number, (s: Record<string, unknown>) => Record<string, unknown>> = {
  // v1 -> v2: tower / dungeon / arena / daily were added. normalize() fills their defaults, so only the version moves.
  1: (s) => ({ ...s, version: 2 }),
  // v2 -> v3: formations were added (everyone starts in 自由陣, which plays exactly like before)
  2: (s) => ({ ...s, version: 3, formation: DEFAULT_FORMATION }),
  // v3 -> v4: 戰術 settings were added (the default plays exactly like before)
  3: (s) => ({ ...s, version: 4, tactic: { focus: "front", holdStun: false } }),
  // v4 -> v5: 圖鑑與成就 were added. Progress is derived from the old save, so nothing is lost; only the claim list starts empty.
  4: (s) => ({ ...s, version: 5, codex: { claimed: [] } }),
  // v5 -> v6: 妖物圖鑑 kill counts were added (they start counting from now)
  5: (s) => ({ ...s, version: 6, bestiary: {} }),
  // v6 -> v7: 世界王 (daily damage race) was added; the default row is filled by normalize()
  6: (s) => ({ ...s, version: 7 }),
  // v7 -> v8: 商店 (daily purchase counters); the default row is filled by normalize()
  7: (s) => ({ ...s, version: 8 }),
  // v8 -> v9: 秘境 (roguelike runs) and 儲值／仙玉／天命令 (all simulated); normalize() fills their defaults
  8: (s) => ({ ...s, version: 9 }),
  // v9 -> v10: 洞天福地, 論道 and the new simulated-store items (成長基金／每日特惠／累積儲值／洞天令); normalize() fills their defaults
  9: (s) => ({ ...s, version: 10 }),
  // v10 -> v11: 三界爭鋒 (war map + 戰隊), 巔峰論劍, 奇遇抉擇; normalize() fills their defaults
  10: (s) => ({ ...s, version: 11 }),
};

export function serialize(s: GameState): string {
  return JSON.stringify(s);
}

/** Fill anything missing from the defaults and drop references to content that no longer exists. */
export function normalize(obj: Record<string, unknown>, now: number): GameState {
  const base = createState(Number(obj.rngState ?? 1), now) as unknown as Record<string, unknown>;
  const merged: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(obj)) {
    const d = base[k];
    merged[k] = d && typeof d === "object" && !Array.isArray(d) && v && typeof v === "object" ? { ...(d as object), ...(v as object) } : v;
  }
  // a non-object where an object is expected (e.g. "quick": null) falls back to the defaults
  for (const [k, d] of Object.entries(base)) {
    if (Array.isArray(d)) { if (!Array.isArray(merged[k])) merged[k] = d; }
    else if (d && typeof d === "object") { if (typeof merged[k] !== "object" || merged[k] === null || Array.isArray(merged[k])) merged[k] = d; }
  }
  const s = merged as unknown as GameState;
  const num = (n: unknown, d: number) => { const x = typeof n === "string" && n.trim() !== "" ? Number(n) : n; return typeof x === "number" && Number.isFinite(x) ? x : d; };
  const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
  // every hero entry is rebuilt field by field: a wrong type must never reach the stat formulas
  const heroes: Record<string, GameState["heroes"][string]> = {};
  for (const [id, h] of Object.entries(s.heroes)) {
    if (!heroById.has(id) || !h || typeof h !== "object") continue;
    const r = h as unknown as Record<string, unknown>;
    const rank = Math.min(9, Math.max(0, Math.floor(num(r.rank, 0))));
    const entry: GameState["heroes"][string] = {
      level: Math.min(B.rankLevelCap(rank), Math.max(1, Math.floor(num(r.level, 1)))),
      star: Math.min(5, Math.max(0, Math.floor(num(r.star, 0)))),
      rank,
      shards: Math.min(1e9, Math.max(0, Math.floor(num(r.shards, 0)))),
      stance: r.stance === 1 ? 1 : r.stance === 2 ? 2 : 0,
    };
    if (r.investedGold !== undefined) entry.investedGold = Math.min(1e15, Math.max(0, Math.floor(num(r.investedGold, 0))));
    if (r.investedDew !== undefined) entry.investedDew = Math.min(1e12, Math.max(0, Math.floor(num(r.investedDew, 0))));
    ensureInvested(entry); // an older save has no record of what each god cost: estimate it once, here
    heroes[id] = entry;
  }
  s.heroes = heroes;
  const rawTeam = Array.isArray(s.team) ? s.team : [];
  const seen = new Set<string>();
  const team: (string | null)[] = [0, 1, 2, 3, 4].map((i) => {
    const id = rawTeam[i];
    if (typeof id !== "string" || !own(s.heroes, id) || seen.has(id)) return null;
    seen.add(id);
    return id;
  });
  // gear: drop anything malformed, then keep `equipped` consistent with what is left
  const slots = new Set<string>(GEAR.slots);
  const gear: GameState["gear"] = [];
  const uids = new Set<number>();
  for (const g of Array.isArray(s.gear) ? s.gear : []) {
    const r = g as unknown as Record<string, unknown> | null;
    if (!r || typeof r !== "object" || typeof r.set !== "string" || !setById.has(r.set) || typeof r.slot !== "string" || !slots.has(r.slot)) continue;
    const uid = Math.floor(num(r.uid, NaN));
    if (!Number.isFinite(uid) || uids.has(uid)) continue;
    uids.add(uid);
    const tier = Math.min(B.tierMult.length - 1, Math.max(0, Math.floor(num(r.tier, 0))));
    gear.push({ uid, set: r.set, slot: r.slot as GameState["gear"][number]["slot"], tier,
      level: Math.min(B.gearLevelCap(tier), Math.max(0, Math.floor(num(r.level, 0)))) });
  }
  s.gear = gear;
  const equipped: GameState["equipped"] = {};
  const worn = new Set<number>();
  for (const [hid, slotMap] of Object.entries(s.equipped && typeof s.equipped === "object" ? s.equipped : {})) {
    if (!own(s.heroes, hid) || !slotMap || typeof slotMap !== "object") continue;
    for (const [slot, uidRaw] of Object.entries(slotMap as Record<string, unknown>)) {
      const uid = num(uidRaw, NaN);
      if (!slots.has(slot) || !uids.has(uid) || worn.has(uid) || gear.find((x) => x.uid === uid)?.slot !== slot) continue;
      (equipped[hid] ??= {})[slot as keyof typeof equipped[string]] = uid;
      worn.add(uid);
    }
  }
  s.equipped = equipped;
  s.nextGearUid = Math.max(num(s.nextGearUid, 1), ...gear.map((g) => g.uid + 1), 1);
  s.gacha = { sinceSSR: Math.max(0, Math.floor(num(s.gacha.sinceSSR, 0))), sinceSR: Math.max(0, Math.floor(num(s.gacha.sinceSR, 0))), total: Math.max(0, Math.floor(num(s.gacha.total, 0))) };
  s.stats = { kills: Math.max(0, num(s.stats.kills, 0)), bossKills: Math.max(0, num(s.stats.bossKills, 0)) } as GameState["stats"];
  // challenge modes: counters are clamped so a hostile value cannot lock a quota or break a formula
  const today = Math.floor(now / 86_400_000);
  const int = (n: unknown, lo: number, hi: number, d: number) => Math.min(hi, Math.max(lo, Math.floor(num(n, d))));
  const idCounts = (o: unknown, ids: string[], hi: number) => {
    const r: Record<string, number> = {};
    if (o && typeof o === "object") for (const id of ids) { const v = int((o as Record<string, unknown>)[id], 0, hi, 0); if (v > 0) r[id] = v; }
    return r;
  };
  s.tower = { best: int(s.tower.best, 0, 1e5, 0) };
  const dIds = B.dungeons.map((d) => d.id);
  s.dungeon = { day: int(s.dungeon.day, 0, today, 0), used: idCounts(s.dungeon.used, dIds, B.dungeonEntriesPerDay), cleared: idCounts(s.dungeon.cleared, dIds, B.dungeonLevels) };
  const ar = s.arena;
  s.arena = { rating: int(ar.rating, 0, 10000, B.arena.startRating), best: int(ar.best, 0, 10000, B.arena.startRating), day: int(ar.day, 0, today, 0),
    used: int(ar.used, 0, B.arena.ticketsPerDay + B.arena.carryMax, 0), refresh: int(ar.refresh, 0, 5, 0), wins: int(ar.wins, 0, 1e9, 0), losses: int(ar.losses, 0, 1e9, 0), rewardDay: int(ar.rewardDay, -1, today, -1),
    carry: int((ar as { carry?: unknown }).carry, 0, B.arena.carryMax, 0) }; // carry was added after v11: an older save simply starts at 0
  const sh = (s.shop ?? {}) as unknown as { day?: unknown; bought?: unknown };
  s.shop = { day: int(sh.day, 0, today, today), bought: {} };
  if (sh.bought && typeof sh.bought === "object" && !Array.isArray(sh.bought)) for (const it of B.shop) { const v = int((sh.bought as Record<string, unknown>)[it.id], 0, it.limit + ("extra" in it ? 60 : 0), 0); if (v > 0) s.shop.bought[it.id] = v; }
  const wb = (s.worldBoss ?? {}) as unknown as Record<string, unknown>;
  const wbDay = int(wb.day, 0, today, today);
  s.worldBoss = {
    day: wbDay, used: int(wb.used, 0, B.worldBoss.attempts + B.worldBoss.carryMax + 4, 0), carry: int(wb.carry, 0, B.worldBoss.carryMax, 0), best: int(wb.best, 0, 1e15, 0), top: int(wb.top, 0, 1e15, 0), eq: int(wb.eq, 0, 1e6, 0),
    claimed: Array.isArray(wb.claimed) ? B.worldBoss.tiers.map((_, i) => i).filter((i) => (wb.claimed as unknown[]).includes(i)) : [],
  };
  // a score can only be as large as a real 60-second fight could make it (30 boss-HP units, far above a bot's 3–6): an edited number cannot claim every tier
  const wbCap = Math.floor(enemyStats("boss", s.worldBoss.eq > 0 ? s.worldBoss.eq : Math.max(B.worldBoss.minStage, s.maxCleared)).hp * 30);
  s.worldBoss.best = Math.min(s.worldBoss.best, wbCap); s.worldBoss.top = Math.min(s.worldBoss.top, Math.max(wbCap, s.worldBoss.best));
  if (s.worldBoss.top < s.worldBoss.best) s.worldBoss.top = s.worldBoss.best;
  // 周天試煉: a score can never pass a perfect clear, and the week never sits in the future
  const wk = (s.weekly ?? {}) as unknown as Record<string, unknown>;
  const wkTop = B.weekly.waves * 1000 + B.weekly.limit * 10;
  const thisWeek = Math.floor((today + 3) / 7);
  s.weekly = {
    week: int(wk.week, 0, thisWeek, thisWeek), eq: int(wk.eq, 0, 1e6, 0), best: int(wk.best, 0, wkTop, 0), tries: int(wk.tries, 0, 1e9, 0), top: int(wk.top, 0, wkTop, 0),
    claimed: Array.isArray(wk.claimed) ? B.weekly.tiers.map((_, i) => i).filter((i) => (wk.claimed as unknown[]).includes(i)) : [],
    history: Array.isArray(wk.history) ? (wk.history as unknown[]).filter((h): h is Record<string, unknown> => !!h && typeof h === "object")
      .map((h) => ({ week: int(h.week, 0, thisWeek, 0), rule: typeof h.rule === "string" ? h.rule.slice(0, 24) : "", best: int(h.best, 0, wkTop, 0) })).slice(0, B.weekly.historyMax) : [],
  };
  if (s.weekly.top < s.weekly.best) s.weekly.top = s.weekly.best;
  const tIds = B.daily.tasks.map((t) => t.id);
  const dl = s.daily;
  s.daily = {
    day: int(dl.day, 0, today, 0),
    progress: idCounts(dl.progress, tIds, 1e6),
    done: Array.isArray(dl.done) ? tIds.filter((id) => (dl.done as unknown[]).includes(id)) : [],
    milestones: Array.isArray(dl.milestones) ? B.daily.milestones.map((m) => m.pts).filter((p) => (dl.milestones as unknown[]).includes(p)) : [],
    signin: { streak: int(dl.signin?.streak, 0, 1e6, 0), lastDay: int(dl.signin?.lastDay, -1, today, -1) },
  };
  s.savedAt = num(s.savedAt, now);
  s.autoPush = s.autoPush !== false;
  if (s.autoPlanOff !== true) delete s.autoPlanOff;
  { const a = s.autoPlanAt as unknown as { stage?: unknown; power?: unknown } | undefined;
    const st = Number(a?.stage), pw = Number(a?.power);
    if (a && Number.isFinite(st) && Number.isFinite(pw) && st >= 1 && pw >= 0) s.autoPlanAt = { stage: Math.min(1e6, Math.floor(st)), power: pw }; else delete s.autoPlanAt; }
  s.maxCleared = Math.min(1e6, Math.max(0, num(s.maxCleared, 0)));
  if (!team.some((x) => x !== null)) {
    const first = Object.keys(s.heroes)[0];
    if (first) team[0] = first;
  }
  s.team = team;
  // an unknown or still-locked formation falls back to 自由陣 (hostile or stale saves must not pick a seat map that does not exist)
  const fm = typeof s.formation === "string" ? formationById.get(s.formation) : undefined;
  s.formation = fm && isUnlocked({ maxCleared: s.maxCleared }, fm) ? fm.id : DEFAULT_FORMATION;
  // 戰術: an unknown policy falls back to the default (a hostile value must not reach the targeting code)
  const tc = (s.tactic ?? {}) as unknown as Record<string, unknown>;
  s.tactic = { focus: (FOCUS_POLICIES as string[]).includes(tc.focus as string) ? (tc.focus as GameState["tactic"]["focus"]) : "front", holdStun: tc.holdStun === true };
  // 妖物圖鑑: only known monster ids, counts are non-negative whole numbers
  const bs = (s.bestiary ?? {}) as unknown as Record<string, unknown>;
  s.bestiary = {};
  if (bs && typeof bs === "object" && !Array.isArray(bs)) for (const id of Object.keys(bs)) if (enemyById.has(id)) s.bestiary[id] = Math.min(1e9, Math.max(0, Math.floor(num(bs[id], 0))));
  // 圖鑑與成就: keep only known goal ids, each once (unknown ids and duplicates are dropped; the check below drops goals that are not actually reached)
  const cl = (s.codex as { claimed?: unknown } | undefined)?.claimed;
  s.codex = { claimed: Array.isArray(cl) ? [...new Set(cl.filter((x): x is string => typeof x === "string" && goalById.has(x)))] : [] };
  // a claim only counts if its goal is really reached in this save (progress only ever grows), so editing the list cannot buy the permanent bonus
  s.codex.claimed = s.codex.claimed.filter((id) => { const g = goalById.get(id)!; return goalProgress(s, g) >= g.need; });
  for (const id of Object.keys(s.pets)) if (!petById.has(id) || !s.pets[id] || typeof s.pets[id] !== "object") delete s.pets[id];
  for (const id of Object.keys(s.mounts)) if (!mountById.has(id)) delete s.mounts[id];
  for (const id of Object.keys(s.pets)) s.pets[id] = { level: Math.min(B.petMaxLevel, Math.max(1, Math.floor(num((s.pets[id] as { level?: unknown }).level, 1)))) };
  for (const id of Object.keys(s.mounts)) {
    const m = s.mounts[id];
    if (!m || typeof m !== "object") delete s.mounts[id];
    else s.mounts[id] = { level: Math.min(B.mountMaxLevel, Math.max(1, Math.floor(num((m as { level?: unknown }).level, 1)))) };
  }
  if (typeof s.activePet !== "string" || !own(s.pets, s.activePet)) s.activePet = null;
  s.gold = Math.max(0, num(s.gold, 0)); s.dew = Math.max(0, num(s.dew, 0));
  s.ticket = Math.max(0, num(s.ticket, 0)); s.dao = Math.max(0, num(s.dao, 0));
  s.stage = Math.min(1e6, Math.max(1, Math.floor(num(s.stage, 1)))); s.cleared = Math.min(1e6, Math.max(0, Math.floor(num(s.cleared, 0))));
  // stall and climb times count play (playMs). A save from before has wall-clock stamps in them: start both from 0 of play
  const fromWall = s.playMs === undefined;
  s.playMs = Math.min(1e13, Math.max(0, num(s.playMs, 0)));
  const play = s.playMs;
  { const pa = s.prestige.path as unknown;
    if (pa && typeof pa === "object") {
      const out: Record<string, number> = {};
      for (const [k, v] of Object.entries(pa as Record<string, unknown>).slice(0, 20_000)) { const st = Number(k), p = Number(v); if (Number.isInteger(st) && st >= 1 && st <= 1e6 && Number.isFinite(p) && p >= 0) out[st] = p; }
      s.prestige.path = out;
    } else delete s.prestige.path; }
  const climb = s.prestige.climb as unknown;
  if (climb !== undefined) {
    const c = climb as { at?: unknown; to?: unknown; ms?: unknown };
    const at = Number(c?.at), to = Number(c?.to), ms = c?.ms === undefined ? undefined : Number(c.ms);
    if (climb && typeof climb === "object" && Number.isFinite(at) && Number.isFinite(to) && to >= 0) s.prestige.climb = { at: fromWall ? 0 : Math.min(Math.max(0, at), play), to: Math.min(1e6, Math.floor(to)), ...(ms !== undefined && Number.isFinite(ms) && ms >= 0 ? { ms: Math.min(ms, 1e12) } : {}) };
    else delete s.prestige.climb;
  }
  if (s.recordAt !== undefined) { const r = Number(s.recordAt); if (Number.isFinite(r)) s.recordAt = fromWall ? 0 : Math.min(Math.max(0, r), play); else delete s.recordAt; }
  // quick.day used to be a string; anything that is not a finite number restarts the daily counter
  // a day or timestamp in the future (clock was set ahead, then corrected) would lock the daily quota
  s.quick.day = Math.min(Math.max(0, num(Number(s.quick.day), 0)), Math.floor(now / 86_400_000));
  s.quick.used = Math.max(0, num(s.quick.used, 0)); s.quick.lastAt = Math.min(num(s.quick.lastAt, -1e15), now);
  // currencies and prestige numbers feed straight into stats: keep them finite and bounded
  const cap = (n: number) => Math.min(Math.max(0, num(Number(n), 0)), 1e12);
  s.dao = cap(s.dao); s.prestige.daoSpent = cap(s.prestige.daoSpent); s.prestige.incense = Math.min(10_000, Math.floor(Math.max(0, num(s.prestige.incense, 0)))); if (s.prestige.merit !== undefined) s.prestige.merit = Math.min(1e300, Math.floor(Math.max(0, num(s.prestige.merit, 0)))); s.prestige.count = cap(s.prestige.count);
  // the rebirth record: saves from before it get the stage whose record is worth all the 道果 they ever earned
  const best = Number(((obj as Record<string, unknown>).prestige as { best?: unknown } | undefined)?.best); // the raw save: the merged defaults hold best 0
  if (Number.isFinite(best) && best >= 0) s.prestige.best = Math.min(1e6, Math.floor(best));
  else { const earned = s.dao + s.prestige.daoSpent; let c = 0; while (c < 1e6 && B.daoTotal(c + 1) <= earned && earned > 0) c++; s.prestige.best = earned > 0 ? c : 0; }
  const talents: Record<string, number> = {};
  for (const t of TALENTS) {
    const lv = Math.min(t.max, Math.floor(cap((s.prestige.talents ?? {})[t.id] ?? 0)));
    if (lv > 0) talents[t.id] = lv;
  }
  s.prestige.talents = talents;
  s.premium = normalizePremium((obj as Record<string, unknown>).premium, now);
  s.rift = normalizeRift((obj as Record<string, unknown>).rift, now, s.heroes);
  s.domain = normalizeDomain((obj as Record<string, unknown>).domain, now, Number(obj.rngState ?? 1) >>> 0);
  s.duel = normalizeDuel((obj as Record<string, unknown>).duel, now);
  s.war = normalizeWarShell((obj as Record<string, unknown>).war, s.heroes);
  s.peak = normalizePeakShell((obj as Record<string, unknown>).peak, dayKey(now));
  s.adventure = normalizeAdventureShell((obj as Record<string, unknown>).adventure);
  s.events = normalizeEvents((obj as Record<string, unknown>).events, now, Number(obj.rngState ?? 1) >>> 0);
  s.horde = normalizeHorde((obj as Record<string, unknown>).horde, now);
  s.puzzles = normalizePuzzles((obj as Record<string, unknown>).puzzles);
  return s;
}

export function deserialize(raw: string | null, now: number): GameState | null {
  if (!raw) return null;
  try {
    let obj = JSON.parse(raw) as Record<string, unknown>;
    if (!obj || typeof obj !== "object") return null;
    let v = Number(obj.version ?? 0);
    while (v < SAVE_VERSION) {
      const m = migrations[v];
      if (!m) return null;
      obj = m(obj); v = Number(obj.version);
    }
    if (v !== SAVE_VERSION) return null;
    return normalize(obj, now);
  } catch {
    return null;
  }
}
