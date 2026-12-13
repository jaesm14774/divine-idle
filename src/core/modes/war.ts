// 三界爭鋒 — territory war map + 3-squad siege + AI sect diplomacy (save v11).
// Features war declarations with lock windows, multi-squad attrition with persistent defender HP, and AI sect diplomacy (see docs/GAME_DESIGN.md).
// The three rival sects are simulated locally and are not real players.
import { Battle, type BattleSetup, type FoeSpec } from "../battle";
import { HEROES, chapterOf, heroById, skillById } from "../data";
import { heroStats, idleRatePerHour, teamPower } from "../formulas";
import { createState } from "../game";
import { Rng } from "../rng";
import { teamFx } from "../strategy";
import type { GameState } from "../types";
import { mfail, mok, monsterFoe, type Challenge, type MResult } from "./common";

export type SectId = "me" | "s1" | "s2" | "s3";
export type AiSectId = "s1" | "s2" | "s3";
export type NodeKind = "capital" | "vein" | "pass" | "altar" | "gate";
export type SectPersona = "tyrant" | "schemer" | "coalition";

export interface WarNodeDef {
  id: number; name: string; kind: NodeKind;
  x: number; y: number; // map percentages 0..100
  adj: number[];
  ptsPerHour: number;
  defHpBonus: number; // terrain bonus for defenders
  teams: number; // number of defender squads when neutral/AI
  home?: SectId;
}

export const WAR_NODES: WarNodeDef[] = [
  { id: 0, name: "我方宗門", kind: "capital", x: 12, y: 18, adj: [4, 5, 8], ptsPerHour: 1, defHpBonus: 0, teams: 0, home: "me" },
  { id: 1, name: "玄霄宗", kind: "capital", x: 88, y: 18, adj: [4, 6, 10], ptsPerHour: 1, defHpBonus: 0, teams: 0, home: "s1" },
  { id: 2, name: "血河殿", kind: "capital", x: 12, y: 82, adj: [5, 7, 11], ptsPerHour: 1, defHpBonus: 0, teams: 0, home: "s2" },
  { id: 3, name: "萬象閣", kind: "capital", x: 88, y: 82, adj: [6, 7, 9], ptsPerHour: 1, defHpBonus: 0, teams: 0, home: "s3" },
  { id: 4, name: "青玉靈脈", kind: "vein", x: 38, y: 16, adj: [0, 1, 8, 10], ptsPerHour: 1, defHpBonus: 0, teams: 1 },
  { id: 5, name: "幽蘭靈脈", kind: "vein", x: 14, y: 50, adj: [0, 2, 8, 11], ptsPerHour: 1, defHpBonus: 0, teams: 1 },
  { id: 6, name: "赤焰靈脈", kind: "vein", x: 86, y: 50, adj: [1, 3, 9, 10], ptsPerHour: 1, defHpBonus: 0, teams: 1 },
  { id: 7, name: "霜華靈脈", kind: "vein", x: 62, y: 84, adj: [2, 3, 9, 11], ptsPerHour: 1, defHpBonus: 0, teams: 1 },
  { id: 8, name: "北辰關", kind: "pass", x: 34, y: 36, adj: [0, 4, 5, 12], ptsPerHour: 1, defHpBonus: 0.2, teams: 1 },
  { id: 9, name: "南斗關", kind: "pass", x: 66, y: 64, adj: [3, 6, 7, 12], ptsPerHour: 1, defHpBonus: 0.2, teams: 1 },
  { id: 10, name: "望舒祭壇", kind: "altar", x: 66, y: 34, adj: [1, 4, 6, 12], ptsPerHour: 3, defHpBonus: 0.1, teams: 2 },
  { id: 11, name: "歸墟祭壇", kind: "altar", x: 34, y: 66, adj: [2, 5, 7, 12], ptsPerHour: 3, defHpBonus: 0.1, teams: 2 },
  { id: 12, name: "諸天天門", kind: "gate", x: 50, y: 50, adj: [8, 9, 10, 11], ptsPerHour: 5, defHpBonus: 0.3, teams: 3 },
];

export interface SectDef { id: AiSectId; name: string; persona: SectPersona; tag: string; color: string; blurb: string }
export const SECTS: SectDef[] = [
  { id: "s1", name: "玄霄宗", persona: "tyrant", tag: "霸道", color: "#f08c4b", blurb: "好戰擴張，專挑相鄰最弱的據點下手，不易結盟。" },
  { id: "s2", name: "血河殿", persona: "schemer", tag: "陰謀", color: "#d95b8a", blurb: "專撿殘血據點與趁虛而入；你領先或空虛時可能背盟。" },
  { id: "s3", name: "萬象閣", persona: "coalition", tag: "合縱", color: "#5bc0eb", blurb: "樂於結盟抗強，優先圍攻積分第一的宗門。" },
];
export const SECT_NAME: Record<SectId | "yao", string> = { me: "我方宗門", s1: "玄霄宗", s2: "血河殿", s3: "萬象閣", yao: "妖魔守軍" };

export const WAR = {
  unlock: 25,
  seasonDays: 3,
  tickMs: 60_000,
  capMs: 8 * 3_600_000,
  declsPerDay: 3,
  scoutsPerDay: 2,
  giftsPerDay: 3,
  declMs: 20 * 60_000,
  marchMs: 10 * 60_000,
  maxStamina: 3,
  staminaRegenMs: 2 * 3_600_000,
  hpRegenPer10m: 0.10,
  defRegenPer10m: 0.15,
  fatiguePerWin: 0.10,
  maxFatigue: 0.40,
  giftMinutes: 5,
  allyMinutes: 15,
  giftMood: 15,
  allyAt: 40,
  betrayMood: -80,
  betrayScoreLoss: 0.10,
  discordDrop: -40,
  actMs: [10 * 60_000, 20 * 60_000] as const,
  /** 1st..4th season rewards (原創) */
  seasonRewards: [
    { rank: 1, title: "三界盟主", jade: 300, ticket: 10 },
    { rank: 2, title: "諸天豪傑", jade: 180, ticket: 6 },
    { rank: 3, title: "一方霸主", jade: 100, ticket: 3 },
    { rank: 4, title: "初涉爭鋒", jade: 50, ticket: 1 },
  ],
} as const;

export const KIND_LABEL: Record<NodeKind, string> = { capital: "宗門", vein: "靈脈", pass: "關隘", altar: "祭壇", gate: "天門" };

export interface WarDefTeam {
  /** hero ids (if sect defender) or monster ids (if yao) */
  ids: string[];
  kind: "hero" | "monster";
  /** remaining HP fraction 0..1 (0 = defeated) */
  hp: number;
  /** strength factor relative to player's team power */
  factor: number;
}
export interface WarNodeState {
  owner: SectId | "yao";
  /** defender teams guarding this node (for non-player owners) */
  defs: WarDefTeam[];
  /** active declaration locking this node */
  declBy: SectId | null;
  declUntil: number;
  /** consecutive wins per player squad during the current declaration (drives 連斬疲勞) */
  siegeWins: [number, number, number];
  /** whether the player scouted this node (cleared when owner changes) */
  scouted: boolean;
}
export interface WarSquadMeta {
  stamina: number;
  staminaAt: number;
  hp: Record<string, number>;
  /** node id this squad is garrisoning, or null if available to attack */
  garrison: number | null;
}
export interface WarMarch {
  id: number;
  by: AiSectId;
  node: number;
  at: number;
  factor: number;
  /** preview hero ids of the marching force */
  heroes: string[];
}
export interface WarLog { at: number; kind: "win" | "loss" | "dipl" | "season" | "info"; text: string }
export interface WarBody {
  rng: number;
  at: number;
  day: number;
  decls: number;
  scouts: number;
  gifts: number;
  nodes: WarNodeState[];
  squadMeta: [WarSquadMeta, WarSquadMeta, WarSquadMeta];
  scores: Record<SectId, number>;
  mood: Record<AiSectId, number>;
  allied: Record<AiSectId, boolean>;
  aiMood: Record<string, number>;
  nextAct: Record<AiSectId, number>;
  /** revealed next target for a sect (via scout) */
  intel: Partial<Record<AiSectId, number>>;
  marches: WarMarch[];
  nextMarch: number;
  lastSeason: { season: number; rank: number; score: number; jade: number; ticket: number; title: string; claimed: boolean } | null;
  log: WarLog[];
  /** the absolute season this player's war began in, so the panel counts seasons from 1 */
  firstSeason?: number;
}

const dayOf = (now: number) => Math.floor(now / 86_400_000);
export const warSeasonOf = (now: number) => Math.floor(dayOf(now) / WAR.seasonDays) + 1;
/** the player's own season count: 1 for their first season (the absolute number counts from 1970) */
export const warSeasonNo = (b: WarBody, season: number) => Math.max(1, season - (b.firstSeason ?? season) + 1);
export const warUnlocked = (s: GameState) => s.maxCleared >= WAR.unlock;
export const warPassActive = (s: GameState, now: number) => ((s.premium as unknown as { warPassSeason?: number })?.warPassSeason ?? 0) === warSeasonOf(now);
export const scoutsPerDay = (s: GameState, now: number) => WAR.scoutsPerDay + (warPassActive(s, now) ? 1 : 0);

function note(b: WarBody, at: number, kind: WarLog["kind"], text: string): void {
  b.log.unshift({ at, kind, text });
  if (b.log.length > 40) b.log.length = 40;
}

function makeDefTeams(def: WarNodeDef, owner: SectId | "yao", rng: Rng): WarDefTeam[] {
  if (def.kind === "capital" || owner === "me") return [];
  const baseFactor = def.kind === "gate" ? 1.12 : def.kind === "altar" ? 0.96 : def.kind === "pass" ? 0.88 : 0.78;
  const out: WarDefTeam[] = [];
  for (let i = 0; i < def.teams; i++) {
    const f = +(baseFactor + i * 0.08).toFixed(2);
    if (owner === "yao") {
      const ch = chapterOf(Math.min(150, 20 + def.id * 10));
      const ids = def.kind === "gate" && i === def.teams - 1 ? [ch.boss, ch.enemies[0]!, ch.enemies[1]!, ch.enemies[2]!] : [ch.enemies[0]!, ch.enemies[1]!, ch.enemies[2]!, ch.enemies[i % 3]!];
      out.push({ ids, kind: "monster", hp: 1, factor: f });
    } else {
      const pool = [...HEROES];
      const ids: string[] = [];
      for (let k = 0; k < 5; k++) ids.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!.id);
      out.push({ ids, kind: "hero", hp: 1, factor: f });
    }
  }
  return out;
}

function freshBody(now: number, seed: number): WarBody {
  const rng = new Rng((seed ^ 0x7a31f9c5) >>> 0);
  const nodes: WarNodeState[] = WAR_NODES.map((n) => {
    const owner: SectId | "yao" = n.home ?? "yao";
    return { owner, defs: makeDefTeams(n, owner, rng), declBy: null, declUntil: 0, siegeWins: [0, 0, 0], scouted: false };
  });
  const mkSq = (): WarSquadMeta => ({ stamina: WAR.maxStamina, staminaAt: now, hp: {}, garrison: null });
  const next = () => now + WAR.actMs[0] + Math.floor((WAR.actMs[1] - WAR.actMs[0]) * rng.next());
  return {
    rng: rng.state, at: now, day: dayOf(now), decls: 0, scouts: 0, gifts: 0,
    nodes, squadMeta: [mkSq(), mkSq(), mkSq()],
    scores: { me: 0, s1: 0, s2: 0, s3: 0 },
    mood: { s1: -10, s2: 0, s3: 20 },
    allied: { s1: false, s2: false, s3: false },
    aiMood: { "s1:s2": 0, "s1:s3": -15, "s2:s3": 0 },
    nextAct: { s1: next(), s2: next(), s3: next() },
    intel: {}, marches: [], nextMarch: 1, lastSeason: null, log: [],
  };
}

/** ensure war body exists and is structurally valid */
export function ensureWar(s: GameState, now: number): WarBody {
  const curSeason = warSeasonOf(now);
  if (!s.war.body || !Array.isArray((s.war.body as unknown as WarBody).nodes) || (s.war.body as unknown as WarBody).nodes.length !== WAR_NODES.length) {
    s.war.season = curSeason;
    const b = freshBody(now, s.rngState || 1);
    b.firstSeason = curSeason;
    s.war.body = b as unknown as Record<string, unknown>;
    if (s.war.squads.every((sq) => sq.filter(Boolean).length === 0)) autoFillSquads(s);
    return b;
  }
  const b = s.war.body as unknown as WarBody;
  if (!s.war.season) s.war.season = curSeason;
  if (!b.firstSeason) b.firstSeason = s.war.season;
  return b;
}

// ---------------------------------------------------------------- squads
export function squadHeroes(s: GameState, idx: number): string[] {
  return (s.war.squads[idx] ?? []).filter((id): id is string => !!id && !!s.heroes[id]);
}

export function squadPower(s: GameState, idx: number): number {
  const ids = squadHeroes(s, idx);
  let total = 0;
  for (const id of ids) {
    const st = heroStats(s, id);
    total += st.atk * 2.4 + st.hp * 0.25 + st.def * 1.8;
  }
  return Math.floor(total);
}

/** set a squad's heroes (enforces uniqueness across all 3 squads and max 5 per squad) */
export function setSquad(s: GameState, idx: number, ids: string[]): MResult<string[]> {
  if (idx < 0 || idx > 2) return mfail("無效的戰隊編號");
  const clean = [...new Set(ids)].filter((id) => !!s.heroes[id]).slice(0, 5);
  // remove chosen heroes from other squads so a hero is never in two squads
  for (let k = 0; k < 3; k++) {
    if (k === idx) continue;
    s.war.squads[k] = (s.war.squads[k] ?? []).filter((id) => !id || !clean.includes(id));
  }
  s.war.squads[idx] = clean;
  return mok(clean);
}

/** fill squads with owned heroes (team first into squad 0, strongest bench into 1 & 2) */
export function autoFillSquads(s: GameState): void {
  const main = s.team.filter((id): id is string => !!id && !!s.heroes[id]).slice(0, 5);
  const rest = Object.keys(s.heroes)
    .filter((id) => !main.includes(id))
    .sort((a, b) => {
      const sa = heroStats(s, a), sb = heroStats(s, b);
      return (sb.atk * 2.4 + sb.hp * 0.25) - (sa.atk * 2.4 + sa.hp * 0.25);
    });
  s.war.squads = [main, rest.slice(0, 5), rest.slice(5, 10)];
}

export function squadAvgHp(s: GameState, b: WarBody, idx: number): number {
  const ids = squadHeroes(s, idx);
  if (!ids.length) return 0;
  const hp = b.squadMeta[idx]!.hp;
  return ids.reduce((a, id) => a + (hp[id] ?? 1), 0) / ids.length;
}

// ---------------------------------------------------------------- adjacency & queries
export function adjacentTo(b: WarBody, who: SectId): number[] {
  const owned = new Set<number>();
  b.nodes.forEach((n, i) => { if (n.owner === who) owned.add(i); });
  const adj = new Set<number>();
  for (const id of owned) {
    for (const nb of WAR_NODES[id]!.adj) if (!owned.has(nb) && WAR_NODES[nb]!.kind !== "capital") adj.add(nb);
  }
  return [...adj];
}

export function standings(b: WarBody): { id: SectId; score: number }[] {
  return (["me", "s1", "s2", "s3"] as SectId[]).map((id) => ({ id, score: b.scores[id] })).sort((a, c) => c.score - a.score);
}

export function nodePowerEst(s: GameState, n: WarNodeState): { teams: number; alive: number; power: number; band: [number, number] } {
  const myP = Math.max(100, teamPower(s));
  const alive = n.defs.filter((d) => d.hp > 0);
  const exact = Math.floor(alive.reduce((a, d) => a + myP * d.factor * d.hp, 0));
  return { teams: n.defs.length, alive: alive.length, power: exact, band: [Math.floor(exact * 0.85), Math.ceil(exact * 1.15)] };
}

// ---------------------------------------------------------------- battle builder helper
function buildDefSpecs(s: GameState, dt: WarDefTeam, hpBonus: number, stageEq: number): FoeSpec[] {
  if (dt.kind === "monster") {
    return dt.ids.map((id) => {
      const f = monsterFoe(id, stageEq, dt.factor);
      f.stats = { ...f.stats, hp: Math.max(1, Math.floor(f.stats.hp * (1 + hpBonus) * dt.hp)) };
      return f;
    });
  }
  const myP = Math.max(100, teamPower(s));
  const teamIds = s.team.filter((x): x is string => !!x);
  const lv = Math.max(1, Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.level ?? 1), 0) / Math.max(1, teamIds.length)));
  const rank = Math.round(teamIds.reduce((a, id) => a + (s.heroes[id]?.rank ?? 0), 0) / Math.max(1, teamIds.length));
  const syn = createState(1, 0);
  syn.heroes = {}; syn.team = [null, null, null, null, null];
  dt.ids.forEach((id, i) => { syn.heroes[id] = { level: lv, star: 0, rank, shards: 0 }; syn.team[i] = id; });
  syn.daily.day = 4; // unblessed
  const k = (myP * dt.factor) / Math.max(1, teamPower(syn));
  return dt.ids.map((id) => {
    const d = heroById.get(id)!;
    const sk = skillById.get(d.active);
    const st = heroStats(syn, id);
    return {
      defId: id, name: d.name, faction: d.faction, arch: "hero", role: d.role, img: "heroes",
      stats: { ...st, hp: Math.max(1, Math.floor(st.hp * k * (1 + hpBonus) * dt.hp)), atk: Math.floor(st.atk * k), def: Math.floor(st.def * k) },
      skill: sk ? { def: sk, mult: 1 } : null,
    };
  });
}

// ---------------------------------------------------------------- clock & AI simulation
export function advanceWar(s: GameState, now: number): void {
  if (!warUnlocked(s)) return;
  const b = ensureWar(s, now);
  if (!(b.at > 0) || b.at > now) b.at = now;
  if (now - b.at > WAR.capMs) b.at = now - WAR.capMs;
  const rng = new Rng(b.rng);

  // check season rollover
  const curSeason = warSeasonOf(now);
  if (curSeason > s.war.season) {
    settleSeason(s, b, s.war.season, now);
    s.war.season = curSeason;
    const fresh = freshBody(now, (rng.state ^ curSeason * 2654435761) >>> 0);
    fresh.lastSeason = b.lastSeason;
    fresh.firstSeason = b.firstSeason ?? s.war.season;
    fresh.log = b.log.slice(0, 15);
    s.war.body = fresh as unknown as Record<string, unknown>;
    return;
  }

  if (now - b.at < WAR.tickMs) return;
  while (b.at + WAR.tickMs <= now) {
    b.at += WAR.tickMs;
    tickWar(s, b, b.at, rng);
  }
  b.rng = rng.state;
}

function settleSeason(s: GameState, b: WarBody, endedSeason: number, now: number): void {
  const table = standings(b);
  const rank = Math.max(1, table.findIndex((x) => x.id === "me") + 1);
  const rew = WAR.seasonRewards[Math.min(3, rank - 1)]!;
  const mult = ((s.premium as unknown as { warPassSeason?: number })?.warPassSeason ?? 0) === endedSeason ? 1.5 : 1;
  const jade = Math.round(rew.jade * mult);
  const ticket = Math.round(rew.ticket * mult);
  b.lastSeason = { season: endedSeason, rank, score: Math.floor(b.scores.me), jade, ticket, title: rew.title, claimed: false };
  note(b, now, "season", `第 ${warSeasonNo(b, endedSeason)} 季結算：第 ${rank} 名「${rew.title}」（積分 ${Math.floor(b.scores.me)}），可領仙玉 ${jade}、天命符 ${ticket}`);
}

export function claimWarSeasonReward(s: GameState, now: number): MResult<string[]> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  const b = ensureWar(s, now);
  if (!b.lastSeason || b.lastSeason.claimed) return mfail("沒有待領的賽季獎勵");
  b.lastSeason.claimed = true;
  s.premium.jade += b.lastSeason.jade;
  s.ticket += b.lastSeason.ticket;
  return mok([`第 ${warSeasonNo(b, b.lastSeason.season)} 季第 ${b.lastSeason.rank} 名「${b.lastSeason.title}」`, `仙玉 +${b.lastSeason.jade}`, `天命符 +${b.lastSeason.ticket}`]);
}

function tickWar(s: GameState, b: WarBody, t: number, rng: Rng): void {
  const today = dayOf(t);
  if (today > b.day) {
    b.day = today; b.decls = 0; b.scouts = 0; b.gifts = 0;
  }

  // 1. Stamina & HP regen
  for (let i = 0; i < 3; i++) {
    const m = b.squadMeta[i]!;
    if (m.stamina < WAR.maxStamina && t - m.staminaAt >= WAR.staminaRegenMs) {
      const add = Math.floor((t - m.staminaAt) / WAR.staminaRegenMs);
      m.stamina = Math.min(WAR.maxStamina, m.stamina + add);
      m.staminaAt += add * WAR.staminaRegenMs;
    } else if (m.stamina >= WAR.maxStamina) {
      m.staminaAt = t;
    }
    // regen 10% per 10 min => 1% per minute
    const gain = WAR.hpRegenPer10m / 10;
    for (const id of Object.keys(m.hp)) {
      m.hp[id] = Math.min(1, (m.hp[id] ?? 1) + gain);
      if (m.hp[id]! >= 0.999) delete m.hp[id];
    }
  }

  // 2. Hourly score trickle + vein resource trickle + defender HP regen + expired declarations
  const dtHours = WAR.tickMs / 3_600_000;
  const r = idleRatePerHour(s, Math.max(1, s.cleared));
  b.nodes.forEach((n, ni) => {
    const def = WAR_NODES[ni]!;
    if (n.owner !== "yao") {
      b.scores[n.owner] += def.ptsPerHour * dtHours;
      if (n.owner === "me" && def.kind === "vein") {
        s.gold += Math.floor((r.gold * 0.04) * dtHours);
        if (ni % 2 === 1) s.dew += (r.dew * 0.04) * dtHours >= 1 ? Math.floor((r.dew * 0.04) * dtHours) : 0;
      }
    }
    if (n.declBy && t >= n.declUntil) {
      if (n.declBy === "me") note(b, t, "info", `對 ${def.name} 的宣戰鎖定已到期`);
      n.declBy = null; n.declUntil = 0; n.siegeWins = [0, 0, 0];
    }
    // wounded defenders slowly recover (15% per 10m => 1.5% per minute)
    const dGain = WAR.defRegenPer10m / 10;
    for (const dt of n.defs) {
      if (dt.hp > 0 && dt.hp < 1) dt.hp = Math.min(1, dt.hp + dGain);
      else if (dt.hp <= 0 && !n.declBy) dt.hp = Math.min(1, dGain); // outside siege lock, defeated garrison slowly rebuilds
    }
  });

  // 3. Schemer betrayal drift when player leads
  const leader = standings(b)[0]!.id;
  if (b.allied.s2 && (leader === "me" || b.squadMeta.every((m) => m.garrison === null))) {
    b.mood.s2 = Math.max(-100, b.mood.s2 - 0.12); // ~7.2/hour
    if (b.mood.s2 < 25 && b.mood.s2 + 0.12 >= 25) {
      note(b, t, "dipl", "血河殿使者口氣轉冷，似乎對盟約有所動搖…");
    }
    if (b.mood.s2 <= 0) {
      b.allied.s2 = false; b.mood.s2 = -30;
      note(b, t, "dipl", "血河殿單方面撕毀盟約！");
    }
  }

  // 4. Resolve due marches
  const due = b.marches.filter((m) => m.at <= t);
  if (due.length) {
    b.marches = b.marches.filter((m) => m.at > t);
    for (const m of due) resolveMarch(s, b, m, t, rng);
  }

  // 5. AI sect actions
  for (const sect of SECTS) {
    if (t < b.nextAct[sect.id]) continue;
    b.nextAct[sect.id] = t + WAR.actMs[0] + Math.floor((WAR.actMs[1] - WAR.actMs[0]) * rng.next());
    aiAct(s, b, sect, t, rng);
  }
}

function pairKey(a: AiSectId, c: AiSectId): string { return a < c ? `${a}:${c}` : `${c}:${a}`; }

function aiAct(s: GameState, b: WarBody, sect: SectDef, t: number, rng: Rng): void {
  const candidates = adjacentTo(b, sect.id).filter((ni) => {
    const n = b.nodes[ni]!;
    if (n.declBy && n.declUntil > t) return false;
    if (n.owner === "me" && b.allied[sect.id]) return false;
    if (b.marches.some((m) => m.node === ni)) return false;
    return true;
  });
  if (!candidates.length) return;
  const leader = standings(b)[0]!.id;

  // score candidates by persona
  let best = candidates[0]!, bestScore = -1e9;
  for (const ni of candidates) {
    const n = b.nodes[ni]!, def = WAR_NODES[ni]!;
    let sc = def.ptsPerHour * 10 + rng.next() * 4;
    if (n.owner !== "yao" && n.owner !== "me") {
      const rel = b.aiMood[pairKey(sect.id, n.owner)] ?? 0;
      if (rel < -20) sc += 25; // discord worked!
    }
    if (sect.persona === "tyrant") {
      sc += (n.owner === "me" && !b.squadMeta.some((m) => m.garrison === ni)) ? 20 : 0;
      sc -= def.teams * 4;
    } else if (sect.persona === "schemer") {
      const wounded = n.defs.some((d) => d.hp < 0.85);
      if (wounded) sc += 30;
      if (n.owner === "me" && !b.squadMeta.some((m) => m.garrison === ni)) sc += 25;
    } else if (sect.persona === "coalition") {
      if (n.owner === leader) sc += 35;
    }
    if (sc > bestScore) { bestScore = sc; best = ni; }
  }

  const target = b.nodes[best]!, def = WAR_NODES[best]!;
  b.intel[sect.id] = best;

  if (target.owner === "me") {
    // telegraph a march on the player's node!
    const pool = [...HEROES];
    const heroes: string[] = [];
    for (let k = 0; k < 5; k++) heroes.push(pool.splice(Math.floor(rng.next() * pool.length), 1)[0]!.id);
    const factor = sect.persona === "tyrant" ? 0.98 : sect.persona === "schemer" ? 0.90 : 0.92;
    b.marches.push({ id: b.nextMarch++, by: sect.id, node: best, at: t + WAR.marchMs, factor, heroes });
    note(b, t, "info", `${sect.name} 正向你的 ${def.name} 進軍（${Math.round(WAR.marchMs / 60000)} 分後到達）`);
    return;
  }

  // AI vs neutral/AI resolution
  const attackChance = target.owner === "yao" ? (def.kind === "gate" ? 0.25 : 0.55) : 0.45;
  if (rng.next() < attackChance) {
    const prev = target.owner;
    target.owner = sect.id;
    target.defs = makeDefTeams(def, sect.id, rng);
    target.scouted = false;
    note(b, t, "info", `${sect.name} 攻下了 ${SECT_NAME[prev]} 的 ${def.name}`);
  }
}

function resolveMarch(s: GameState, b: WarBody, m: WarMarch, t: number, rng: Rng): void {
  const n = b.nodes[m.node]!, def = WAR_NODES[m.node]!;
  if (n.owner !== "me") return;
  if (b.allied[m.by]) {
    note(b, t, "dipl", `盟友 ${SECT_NAME[m.by]} 撤回對 ${def.name} 的進軍`);
    return;
  }
  const garIdx = b.squadMeta.findIndex((sq) => sq.garrison === m.node);
  const attacker: WarDefTeam = { ids: m.heroes, kind: "hero", hp: 1, factor: m.factor };

  if (garIdx < 0 || squadHeroes(s, garIdx).length === 0) {
    // weak militia: loses unless RNG luck is extreme (always loses to a real sect march)
    n.owner = m.by;
    n.defs = makeDefTeams(def, m.by, rng);
    n.scouted = false;
    note(b, t, "loss", `${SECT_NAME[m.by]} 攻陷無人駐守的 ${def.name}`);
    return;
  }

  // Run real headless Battle simulation: player garrison (with terrain HP bonus) vs marching sect!
  const garIds = squadHeroes(s, garIdx);
  const garMeta = b.squadMeta[garIdx]!;
  const allyHp: Record<string, number> = {};
  for (const id of garIds) allyHp[id] = garMeta.hp[id] ?? 1;
  const specs = buildDefSpecs(s, attacker, 0, Math.max(25, s.cleared));
  const setup: BattleSetup = {
    waves: [specs], limit: 60, bgId: "war", label: `守城・${def.name}`,
    team: [...garIds, null, null, null, null, null].slice(0, 5),
    allyHp, allyMods: def.defHpBonus > 0 ? { hp_pct: def.defHpBonus } : undefined,
    foeFx: teamFx(m.heroes), seed: rng.nextInt(),
  };
  const battle = new Battle(s, Math.max(25, s.cleared), new Rng(rng.nextInt()), setup);
  battle.autoCast = true; battle.autoUlt = true;
  let guard = 0;
  while (battle.result === "ongoing" && guard++ < 700) battle.step(0.1);
  // persist garrison HP
  for (const u of battle.allies) garMeta.hp[u.defId] = u.alive ? Math.max(0.05, u.hp / u.maxHp) : 0.05;

  if (battle.result === "win") {
    b.scores.me += 2;
    note(b, t, "win", `第 ${garIdx + 1} 戰隊守住了 ${def.name}，擊退 ${SECT_NAME[m.by]}！`);
  } else {
    garMeta.garrison = null;
    n.owner = m.by;
    n.defs = makeDefTeams(def, m.by, rng);
    // carry over attacker's damage to their first defender team
    const foeRemain = battle.enemies.reduce((a, u) => a + Math.max(0, u.hp), 0) / Math.max(1, battle.enemies.reduce((a, u) => a + u.maxHp, 0));
    if (n.defs[0]) n.defs[0].hp = Math.max(0.15, foeRemain);
    n.scouted = false;
    note(b, t, "loss", `${def.name} 失守，被 ${SECT_NAME[m.by]} 奪去（守軍已撤回）`);
  }
}

// ---------------------------------------------------------------- player actions
export function declareWar(s: GameState, now: number, nodeId: number, betray = false): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放三界爭鋒`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  const def = WAR_NODES[nodeId], n = b.nodes[nodeId];
  if (!def || !n) return mfail("無效據點");
  if (def.kind === "capital") return mfail("宗門主殿不可攻佔");
  if (n.owner === "me") return mfail("這是你的據點");
  if (!adjacentTo(b, "me").includes(nodeId)) return mfail("只能宣戰與我方據點相鄰的格子");
  if (n.declBy && n.declUntil > now) return mfail(n.declBy === "me" ? "你已經宣戰這個據點了" : `已被 ${SECT_NAME[n.declBy]} 宣戰鎖定`);
  if (b.decls >= WAR.declsPerDay) return mfail("今日宣戰令已用完");
  if (n.owner !== "yao" && b.allied[n.owner]) {
    if (!betray) return mfail(`${SECT_NAME[n.owner]} 是你的盟友，攻打將視為背盟`);
    b.allied[n.owner] = false;
    b.mood[n.owner] = WAR.betrayMood;
    b.scores.me = Math.max(0, b.scores.me * (1 - WAR.betrayScoreLoss));
    note(b, now, "dipl", `你背棄了與 ${SECT_NAME[n.owner]} 的盟約（賽季積分 −10%）`);
  }
  b.decls++;
  n.declBy = "me";
  n.declUntil = now + WAR.declMs;
  n.siegeWins = [0, 0, 0];
  note(b, now, "info", `向 ${def.name} 宣戰，鎖定 20 分鐘！`);
  return mok(`已向 ${def.name} 宣戰（鎖定 20 分鐘）`);
}

export function prepareWarAttack(s: GameState, now: number, nodeId: number, squadIdx: number, rng: Rng): MResult<Challenge> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  const def = WAR_NODES[nodeId], n = b.nodes[nodeId];
  if (!def || !n) return mfail("無效據點");
  if (n.declBy !== "me" || n.declUntil <= now) return mfail("請先對此據點宣戰");
  const meta = b.squadMeta[squadIdx];
  if (!meta) return mfail("無效戰隊");
  if (meta.garrison !== null) return mfail(`第 ${squadIdx + 1} 戰隊正在駐守 ${WAR_NODES[meta.garrison]!.name}，無法出擊`);
  if (meta.stamina < 1) return mfail("此戰隊體力不足（每 2 小時恢復 1 點）");
  const ids = squadHeroes(s, squadIdx);
  if (!ids.length) return mfail(`第 ${squadIdx + 1} 戰隊尚未編入神明`);
  const aliveAlly = ids.some((id) => (meta.hp[id] ?? 1) > 0.05);
  if (!aliveAlly) return mfail("此戰隊全員重傷，請等待恢復或換隊");

  const defIdx = n.defs.findIndex((d) => d.hp > 0);
  if (defIdx < 0) return mfail("守軍已全滅");
  const dt = n.defs[defIdx]!;

  meta.stamina--;
  const fatigue = Math.min(WAR.maxFatigue, n.siegeWins[squadIdx]! * WAR.fatiguePerWin);
  const allyHp: Record<string, number> = {};
  for (const id of ids) allyHp[id] = meta.hp[id] ?? 1;
  const specs = buildDefSpecs(s, dt, def.defHpBonus, Math.max(25, s.cleared));
  const title = `爭鋒・攻打 ${def.name}（守軍 ${defIdx + 1}/${n.defs.length}）`;
  const setup: BattleSetup = {
    waves: [specs], limit: 60, bgId: "war", label: title,
    team: [...ids, null, null, null, null, null].slice(0, 5),
    allyHp,
    allyMods: fatigue > 0 ? { atk_pct: -fatigue, def_pct: -fatigue } : undefined,
    foeFx: dt.kind === "hero" ? teamFx(dt.ids) : undefined,
    seed: rng.nextInt(),
  };

  return mok({
    setup, title,
    onEnd: (won, battle) => {
      if (battle) {
        for (const u of battle.allies) meta.hp[u.defId] = u.alive ? Math.max(0.05, u.hp / u.maxHp) : 0.05;
        const foeRem = battle.enemies.reduce((a, u) => a + Math.max(0, u.hp), 0) / Math.max(1, battle.enemies.reduce((a, u) => a + u.maxHp, 0));
        dt.hp = won ? 0 : Math.max(0.01, dt.hp * foeRem);
      } else if (won) {
        dt.hp = 0;
      }
      const lines: string[] = [];
      if (won) {
        n.siegeWins[squadIdx] = (n.siegeWins[squadIdx] ?? 0) + 1;
        const left = n.defs.filter((d) => d.hp > 0).length;
        if (left === 0) {
          const prev = n.owner;
          n.owner = "me"; n.defs = []; n.declBy = null; n.declUntil = 0; n.siegeWins = [0, 0, 0]; n.scouted = false;
          if (prev !== "yao" && prev !== "me") b.mood[prev] = Math.max(-100, b.mood[prev] - 20);
          const bonusPts = def.ptsPerHour * 2;
          b.scores.me += bonusPts;
          note(b, now, "win", `攻佔 ${def.name}！賽季積分 +${bonusPts}`);
          lines.push(`成功攻佔 ${def.name}！`, `賽季積分 +${bonusPts}`, "記得決定是否派一隊駐守，或繼續推進。");
        } else {
          lines.push(`擊破第 ${defIdx + 1} 支守軍，尚餘 ${left} 支守軍`, `第 ${squadIdx + 1} 戰隊連斬疲勞：下次攻防 −${Math.min(40, n.siegeWins[squadIdx]! * 10)}%`);
        }
      } else {
        const pct = Math.round(dt.hp * 100);
        lines.push(`未能擊破，但守軍血量已降至 ${pct}%（損傷保留）`, "可換其他戰隊補刀，趁宣戰鎖定期間拿下。");
      }
      return { won, title: won ? `攻城捷報・${def.name}` : `攻城受挫・${def.name}`, lines };
    },
  });
}

export function garrisonNode(s: GameState, now: number, nodeId: number, squadIdx: number | null): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  const n = b.nodes[nodeId], def = WAR_NODES[nodeId];
  if (!n || !def) return mfail("無效據點");
  if (n.owner !== "me") return mfail("只能駐守我方據點");
  // clear any squad currently garrisoning this node
  for (const m of b.squadMeta) if (m.garrison === nodeId) m.garrison = null;
  if (squadIdx === null) return mok(`已撤回 ${def.name} 的駐守戰隊`);
  if (squadIdx < 0 || squadIdx > 2) return mfail("無效戰隊");
  if (!squadHeroes(s, squadIdx).length) return mfail(`第 ${squadIdx + 1} 戰隊沒有神明`);
  b.squadMeta[squadIdx]!.garrison = nodeId;
  note(b, now, "info", `派第 ${squadIdx + 1} 戰隊駐守 ${def.name}`);
  return mok(`第 ${squadIdx + 1} 戰隊已駐守 ${def.name}`);
}

export function scoutNode(s: GameState, now: number, nodeId: number): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  const n = b.nodes[nodeId], def = WAR_NODES[nodeId];
  if (!n || !def || n.owner === "me") return mfail("無需偵查此據點");
  if (n.scouted) return mfail("已經偵查過此據點");
  if (b.scouts >= scoutsPerDay(s, now)) return mfail("今日斥候令已用完");
  b.scouts++;
  n.scouted = true;
  note(b, now, "info", `斥候回報 ${def.name} 守軍情報（共 ${n.defs.length} 隊）`);
  return mok(`已取得 ${def.name} 完整守軍情報`);
}

export function sowDiscord(s: GameState, now: number, a: AiSectId, c: AiSectId): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  if (a === c) return mfail("請選擇兩個不同的宗門");
  if (b.scouts >= scoutsPerDay(s, now)) return mfail("今日斥候令已用完");
  b.scouts++;
  const k = pairKey(a, c);
  b.aiMood[k] = Math.max(-100, (b.aiMood[k] ?? 0) + WAR.discordDrop);
  note(b, now, "dipl", `施展離間計：${SECT_NAME[a]} 與 ${SECT_NAME[c]} 關係惡化，將優先互攻`);
  return mok(`離間成功：${SECT_NAME[a]} 與 ${SECT_NAME[c]} 關係 −40`);
}

export function warGiftCost(s: GameState, mult: number = WAR.giftMinutes): number {
  const r = idleRatePerHour(s, Math.max(1, s.cleared));
  return Math.max(20, Math.floor((r.gold / 60) * mult));
}

export function giftSect(s: GameState, now: number, sectId: AiSectId): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  if (b.gifts >= WAR.giftsPerDay) return mfail("今日外交送禮次數已用完");
  const cost = warGiftCost(s);
  if (s.gold < cost) return mfail("靈石不足");
  s.gold -= cost; b.gifts++;
  b.mood[sectId] = Math.min(100, b.mood[sectId] + WAR.giftMood);
  // gifting also calls off any incoming march from that sect if mood >= 20
  const calledOff = b.mood[sectId] >= 20 ? b.marches.filter((m) => m.by === sectId).length : 0;
  if (calledOff) b.marches = b.marches.filter((m) => m.by !== sectId);
  note(b, now, "dipl", `送禮予 ${SECT_NAME[sectId]}（好感 ${Math.round(b.mood[sectId])}）${calledOff ? "，對方退兵了" : ""}`);
  return mok(calledOff ? `${SECT_NAME[sectId]} 收禮退兵！` : `${SECT_NAME[sectId]} 好感 +${WAR.giftMood}`);
}

export function allySect(s: GameState, now: number, sectId: AiSectId): MResult<string> {
  if (!warUnlocked(s)) return mfail(`通關第 ${WAR.unlock} 關後開放`);
  advanceWar(s, now);
  const b = ensureWar(s, now);
  if (b.allied[sectId]) return mfail("已經是盟友");
  if (b.mood[sectId] < WAR.allyAt) return mfail(`好感需達 ${WAR.allyAt} 才可結盟（目前 ${Math.round(b.mood[sectId])}）`);
  const cost = warGiftCost(s, WAR.allyMinutes);
  if (s.gold < cost) return mfail("靈石不足以備盟禮");
  s.gold -= cost;
  b.allied[sectId] = true;
  b.marches = b.marches.filter((m) => m.by !== sectId);
  note(b, now, "dipl", `與 ${SECT_NAME[sectId]} 締結同盟！雙方互不侵犯`);
  return mok(`與 ${SECT_NAME[sectId]} 結盟成功`);
}
