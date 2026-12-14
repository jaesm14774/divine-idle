// 洞天福地 — resource vein management, raiding, and defence. Contests compare 威懾 totals rather than fighting battles.
// Resources placed in veins can be raided by neighbours; raiding carries affinity/retaliation trade-offs (see docs/GAME_DESIGN.md).
// The five neighbours are simulated locally and are not real players.
// Time: runs on wall clock in 5-second ticks from its own RNG stream (state.domain.rng), up to 8 hours of catch-up.
// NOTE: must not import ../game (game.ts imports defaultDomain from here).
import { fmtNum } from "../fmt";
import { heroById } from "../data";
import { idleRatePerHour } from "../formulas";
import { Rng } from "../rng";
import type { DomainLog, DomainState, GameState, Incursion, NbrVein, Neighbor, Persona, Plot, Role, Vein, VeinKind } from "../types";
import { mfail, mok, type MResult } from "./common";

export const DOMAIN = {
  unlock: 8, plots: 6, tickMs: 5000, capMs: 8 * 3_600_000, maxLv: 10,
  /** unit-seconds of work per grade, and the value (minutes of the player's own idle income) one unit-minute of work is worth */
  work: [300, 900, 2400, 5400, 14400], rate: [0.10, 0.12, 0.14, 0.17, 0.20],
  /** per-unit efficiency by head count on one vein: stacking is safer but slower per head */
  crowd: [1, 0.85, 0.72, 0.62, 0.55], maxPerPlot: 5,
  respawnMs: 60_000, nbrRespawnMs: 300_000,
  affinity: 1.5, lvSpeed: 0.04,
  /** an incursion is announced this long before it lands; a counter-raid lands after 60–120 s */
  incDelayMs: 90_000, counterDelayMs: [60_000, 120_000] as const,
  /** a raiding party is this share of MY total 威懾 (so it scales with the roster); a neighbour's own guard is this share */
  incShare: [0.25, 0.45] as const, guardShare: [0.10, 0.40] as const,
  /** after a plot is taken it cannot be targeted again for this long (an 8-hour absence loses each plot at most a few times) */
  safeMs: 2 * 3_600_000, heldSafeMs: 20 * 60_000, shockMs: 120_000,
  raidsPerDay: 6, giftsPerDay: 3, wardsPerDay: 2, wardMs: 30 * 60_000,
  giftMinutes: 5, giftMood: 20, raidMood: -25, failMood: -10, betrayMood: -60, allyAt: 50, feudAt: -50,
  /** share of the progress value kept when a vein is taken from me / when I am driven off a raid */
  keepOnLoss: 0.5,
  ticketPerValue: 1 / 25, jadePerValue: 0.15,
  actMs: [360_000, 720_000] as const,
  expHeld: 8, raidExp: 1.5,
} as const;

export const KIND_NAME: Record<VeinKind, string> = { ore: "靈礦", herb: "藥圃", talisman: "符林", crystal: "晶簇" };
export const KIND_GIVES: Record<VeinKind, string> = { ore: "靈石", herb: "仙露", talisman: "天命符", crystal: "仙玉" };
export const GRADE_NAME = ["一階", "二階", "三階", "四階", "五階"];
/** which role works which vein 1.5x faster */
export const AFFINITY: Record<Role, VeinKind> = { guard: "ore", support: "herb", controller: "talisman", striker: "crystal" };
const KINDS: VeinKind[] = ["ore", "herb", "talisman", "crystal"];
const KIND_W = [35, 30, 20, 15];

export interface NeighborDef { name: string; persona: Persona; tag: string; blurb: string }
export const NEIGHBORS: NeighborDef[] = [
  { name: "貪狼散人", persona: "greedy", tag: "貪婪", blurb: "看到誰的靈脈守得鬆就伸手。靈脈中上，守得普通。" },
  { name: "守拙真人", persona: "cautious", tag: "謹慎", blurb: "沒有十足把握不出手；自家靈脈守得很嚴。" },
  { name: "睚眥道姑", persona: "vengeful", tag: "記仇", blurb: "平常不惹事。你搶她一次，她幾乎必定加人反搶。她的靈脈最肥。" },
  { name: "醉眠老叟", persona: "lazy", tag: "懶散", blurb: "幾乎不設防，也幾乎不計較——但他的靈脈都很貧瘠。" },
  { name: "善緣居士", persona: "kind", tag: "和善", blurb: "一開始就對你有好感，送幾次禮就能結盟。" },
];
interface PersonaRule { raid: number; counter: number; grades: number[]; guard: number; mood0: number }
/** the safer a neighbour is to raid, the poorer their veins (grades = weights for grade 1..5) */
const P: Record<Persona, PersonaRule> = {
  greedy: { raid: 0.55, counter: 0.5, grades: [10, 25, 35, 22, 8], guard: 1.0, mood0: 0 },
  cautious: { raid: 0.2, counter: 0.3, grades: [15, 35, 30, 15, 5], guard: 1.3, mood0: 0 },
  vengeful: { raid: 0.1, counter: 0.95, grades: [0, 10, 30, 40, 20], guard: 1.1, mood0: -10 },
  lazy: { raid: 0.06, counter: 0.08, grades: [55, 35, 10, 0, 0], guard: 0.4, mood0: 0 },
  kind: { raid: 0.03, counter: 0.2, grades: [25, 40, 25, 10, 0], guard: 0.8, mood0: 30 },
};

const dayOf = (now: number) => Math.floor(now / 86_400_000);
export const domainUnlocked = (s: GameState) => s.maxCleared >= DOMAIN.unlock;
export const domainPass = (s: GameState, now: number) => (s.premium?.domainUntil ?? -1) >= dayOf(now);

export function defaultDomain(now: number, seed = 1): DomainState {
  return {
    lv: 1, exp: 0, rng: (seed ^ 0x51ed270b) >>> 0, at: 0,
    plots: Array.from({ length: DOMAIN.plots }, (): Plot => ({ vein: null, respawnAt: 0, units: [], foe: null, safeUntil: 0 })),
    nbrs: NEIGHBORS.map((n): Neighbor => ({ mood: P[n.persona].mood0, nextAct: 0, giftDay: -1, veins: [0, 1, 2].map(() => deadVein(0)) })),
    inc: [], nextInc: 1, shock: {}, ward: 0,
    day: dayOf(now), raids: 0, gifts: 0, wards: 0,
    frag: { ticket: 0, jade: 0 },
    report: { gold: 0, dew: 0, ticket: 0, jade: 0, lost: 0, held: 0, since: now },
    log: [],
  };
}
const deadVein = (respawnAt: number): NbrVein => ({ kind: "ore", grade: 1, total: 1, left: 0, guard: 0, est: [0, 0], units: [], respawnAt });

// ---------------------------------------------------------------- units
export interface DUnit { id: string; name: string; power: number; hero: boolean; role?: Role }
export const kidCount = (s: GameState, now: number) => 2 + (s.domain.lv >= 3 ? 1 : 0) + (s.domain.lv >= 6 ? 1 : 0) + (domainPass(s, now) ? 1 : 0);
export function powerOf(s: GameState, id: string): number {
  if (id.startsWith("kid")) return 1;
  const def = heroById.get(id), h = s.heroes[id];
  if (!def || !h) return 0;
  return ({ R: 2, SR: 3, SSR: 4 } as const)[def.rarity] + (h.star >= 3 ? 1 : 0);
}
/** everyone who can be stationed: the 靈童 and every owned hero that is NOT in the battle team */
export function unitsOf(s: GameState, now: number): DUnit[] {
  const out: DUnit[] = [];
  for (let i = 1; i <= kidCount(s, now); i++) out.push({ id: `kid${i}`, name: `靈童${"甲乙丙丁戊"[i - 1] ?? i}`, power: 1, hero: false });
  for (const id of Object.keys(s.heroes)) {
    if (s.team.includes(id)) continue;
    const def = heroById.get(id);
    if (def) out.push({ id, name: def.name, power: powerOf(s, id), hero: true, role: def.role });
  }
  return out;
}
export const totalPower = (s: GameState, now: number) => unitsOf(s, now).reduce((a, u) => a + u.power, 0);
export const sumPower = (s: GameState, ids: string[]) => ids.reduce((a, id) => a + powerOf(s, id), 0);
function unitSpeed(id: string, kind: VeinKind): number {
  const def = heroById.get(id);
  return def && AFFINITY[def.role] === kind ? DOMAIN.affinity : 1;
}
/** work per second a group does on a vein */
export function groupSpeed(s: GameState, ids: string[], kind: VeinKind): number {
  if (!ids.length) return 0;
  const eff = DOMAIN.crowd[Math.min(ids.length, DOMAIN.crowd.length) - 1] as number;
  return ids.reduce((a, id) => a + unitSpeed(id, kind), 0) * eff * (1 + DOMAIN.lvSpeed * (s.domain.lv - 1));
}
/** where a unit is right now */
export function whereIs(d: DomainState, id: string): { plot: number } | { nbr: number; vein: number } | null {
  for (let i = 0; i < d.plots.length; i++) if ((d.plots[i] as Plot).units.includes(id)) return { plot: i };
  for (let n = 0; n < d.nbrs.length; n++) { const vs = (d.nbrs[n] as Neighbor).veins; for (let v = 0; v < vs.length; v++) if ((vs[v] as NbrVein).units.includes(id)) return { nbr: n, vein: v }; }
  return null;
}
export const isShocked = (d: DomainState, id: string, now: number) => (d.shock[id] ?? 0) > now;
function pull(d: DomainState, id: string): void {
  for (const p of d.plots) p.units = p.units.filter((x) => x !== id);
  for (const n of d.nbrs) for (const v of n.veins) v.units = v.units.filter((x) => x !== id);
}

// ---------------------------------------------------------------- value and payout
export const veinValue = (v: Pick<Vein, "grade" | "total">) => (v.total / 60) * (DOMAIN.rate[v.grade - 1] as number);
export const progressOf = (v: Pick<Vein, "left" | "total">) => Math.min(1, Math.max(0, 1 - v.left / v.total));
export const veinName = (v: Pick<Vein, "grade" | "kind">) => `${GRADE_NAME[v.grade - 1]}${KIND_NAME[v.kind]}`;
const perMin = (s: GameState) => { const r = idleRatePerHour(s, Math.max(1, s.cleared)); return { gold: r.gold / 60, dew: r.dew / 60 }; };
/** what `value` idle-minutes of a vein kind pay, as text (nothing is paid) */
export function previewPay(s: GameState, kind: VeinKind, value: number): string {
  const m = perMin(s);
  if (kind === "ore") return `靈石 ${fmt(Math.max(1, Math.floor(m.gold * value)))}`;
  if (kind === "herb") return `仙露 ${Math.max(1, Math.round(m.dew * value))}`;
  if (kind === "talisman") return `天命符 ${(value * DOMAIN.ticketPerValue).toFixed(2)}`;
  return `仙玉 ${(value * DOMAIN.jadePerValue).toFixed(1)}`;
}
const fmt = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : String(n));
function pay(s: GameState, kind: VeinKind, value: number): string {
  const d = s.domain, m = perMin(s);
  if (!(value > 0)) return "";
  if (kind === "ore") { const g = Math.max(1, Math.floor(m.gold * value)); s.gold += g; d.report.gold += g; return `靈石 +${fmt(g)}`; }
  if (kind === "herb") { const w = Math.max(1, Math.round(m.dew * value)); s.dew += w; d.report.dew += w; return `仙露 +${fmtNum(w)}`; }
  if (kind === "talisman") {
    d.frag.ticket += value * DOMAIN.ticketPerValue;
    const n = Math.floor(d.frag.ticket + 1e-9);
    if (n > 0) { d.frag.ticket -= n; s.ticket += n; d.report.ticket += n; return `天命符 +${n}`; }
    return `符屑累積 ${Math.round(d.frag.ticket * 100)}%`;
  }
  d.frag.jade += value * DOMAIN.jadePerValue;
  const n = Math.floor(d.frag.jade + 1e-9);
  if (n > 0) { d.frag.jade -= n; s.premium.jade += n; d.report.jade += n; return `仙玉 +${n}`; }
  return `晶屑累積 ${Math.round(d.frag.jade * 100)}%`;
}

export const expNeed = (lv: number) => Math.round(80 * Math.pow(lv, 1.7));
function addExp(d: DomainState, n: number, t: number): void {
  if (d.lv >= DOMAIN.maxLv) return;
  d.exp += n;
  while (d.lv < DOMAIN.maxLv && d.exp >= expNeed(d.lv)) {
    d.exp -= expNeed(d.lv); d.lv++;
    const perk = d.lv === 3 || d.lv === 6 ? "，靈童 +1" : d.lv === 5 ? "，護山陣每日 +1" : "";
    note(d, t, "info", `洞天升到 ${d.lv} 級：採集速度 +${Math.round(DOMAIN.lvSpeed * 100)}%、高階靈脈更常出現${perk}`);
  }
  if (d.lv >= DOMAIN.maxLv) d.exp = 0;
}
function note(d: DomainState, at: number, kind: DomainLog["kind"], text: string): void {
  d.log.unshift({ at, kind, text });
  if (d.log.length > 40) d.log.length = 40;
}

// ---------------------------------------------------------------- spawning
function spawnMine(d: DomainState, rng: Rng): Vein {
  const w = [40, 30, 18, 9, 3].map((x, i) => x * (1 + 0.12 * (d.lv - 1) * i));
  const grade = rng.weighted([1, 2, 3, 4, 5], w);
  const total = DOMAIN.work[grade - 1] as number;
  return { kind: rng.weighted(KINDS, KIND_W), grade, total, left: total };
}
function spawnNbr(s: GameState, ni: number, now: number, rng: Rng): NbrVein {
  const rule = P[(NEIGHBORS[ni] as NeighborDef).persona];
  const grade = rng.weighted([1, 2, 3, 4, 5], rule.grades);
  const total = DOMAIN.work[grade - 1] as number;
  const T = Math.max(2, totalPower(s, now));
  const [lo, hi] = DOMAIN.guardShare;
  // richer veins are better guarded; the lazy neighbour often leaves one unwatched
  const guard = Math.max(0, Math.round(T * (lo + (hi - lo) * rng.next()) * rule.guard * (0.7 + 0.15 * grade)));
  return { kind: rng.weighted(KINDS, KIND_W), grade, total, left: total * (0.5 + 0.5 * rng.next()), guard, est: estOf(guard, rng), units: [], respawnAt: 0 };
}
/** the player only sees a 3-wide band that holds the true value somewhere inside */
function estOf(v: number, rng: Rng): [number, number] {
  const lo = Math.max(0, v - rng.int(0, 2));
  return [lo, lo + 2];
}

// ---------------------------------------------------------------- the clock
export function wardsPerDay(s: GameState, now: number): number { return DOMAIN.wardsPerDay + (s.domain.lv >= 5 ? 1 : 0) + (domainPass(s, now) ? 1 : 0); }
export const raidsPerDay = (s: GameState, now: number) => DOMAIN.raidsPerDay + (domainPass(s, now) ? 2 : 0);

/** run the domain up to `now` (5-second ticks; at most 8 hours are replayed) */
export function advance(s: GameState, now: number): void {
  const d = s.domain;
  if (!domainUnlocked(s)) { d.at = now; return; }
  if (!(d.at > 0) || d.at > now) d.at = now - DOMAIN.tickMs; // first run, or the clock went back
  if (now - d.at > DOMAIN.capMs) d.at = now - DOMAIN.capMs;
  if (now - d.at < DOMAIN.tickMs) return;
  const rng = new Rng(d.rng);
  while (d.at + DOMAIN.tickMs <= now) { d.at += DOMAIN.tickMs; tick(s, d.at, rng); }
  d.rng = rng.state;
}

function tick(s: GameState, t: number, rng: Rng): void {
  const d = s.domain, dt = DOMAIN.tickMs / 1000;
  const today = dayOf(t);
  if (today > d.day) {
    d.day = today; d.raids = 0; d.gifts = 0; d.wards = 0;
    // allies send something back once a day
    d.nbrs.forEach((nb, ni) => {
      if (nb.mood < DOMAIN.allyAt || nb.giftDay >= today) return;
      nb.giftDay = today;
      const kind = rng.pick(KINDS);
      note(d, t, "gift", `盟友 ${(NEIGHBORS[ni] as NeighborDef).name} 送來回禮：${pay(s, kind, 4)}`);
    });
  }
  for (const id of Object.keys(d.shock)) if ((d.shock[id] as number) <= t) delete d.shock[id];
  sanitize(s, t);
  d.plots.forEach((p, pi) => {
    if (!p.vein) { if (t >= p.respawnAt) p.vein = spawnMine(d, rng); return; }
    const v = p.vein;
    if (p.foe) {
      v.left -= Math.max(1, p.foe.power) * dt;
      if (v.left <= 0) { note(d, t, "lost", `${(NEIGHBORS[p.foe.by] as NeighborDef).name} 採走了你 ${pi + 1} 號地的${veinName(v)}`); p.vein = null; p.foe = null; p.respawnAt = t + DOMAIN.respawnMs; }
      return;
    }
    const sp = groupSpeed(s, p.units, v.kind);
    if (sp <= 0) return;
    v.left -= sp * dt;
    if (v.left <= 0) {
      note(d, t, "gain", `${pi + 1} 號地 ${veinName(v)} 採集完成：${pay(s, v.kind, veinValue(v))}`);
      addExp(d, v.grade * 10, t);
      p.vein = null; p.respawnAt = t + DOMAIN.respawnMs;
      d.inc = d.inc.filter((x) => x.plot !== pi);
    }
  });
  d.nbrs.forEach((nb, ni) => {
    const name = (NEIGHBORS[ni] as NeighborDef).name, rule = P[(NEIGHBORS[ni] as NeighborDef).persona];
    // feelings drift back toward the neighbour's own baseline: 1 point per 10 minutes
    const drift = dt / 600;
    nb.mood = Math.abs(nb.mood - rule.mood0) <= drift ? rule.mood0 : nb.mood + (nb.mood < rule.mood0 ? drift : -drift);
    nb.veins.forEach((v, vi) => {
      if (v.left <= 0) { if (t >= v.respawnAt) nb.veins[vi] = spawnNbr(s, ni, t, rng); return; }
      if (v.units.length) {
        v.left -= groupSpeed(s, v.units, v.kind) * dt;
        if (v.left <= 0) {
          note(d, t, "raid", `從 ${name} 那裡採完${veinName(v)}：${pay(s, v.kind, veinValue(v))}`);
          addExp(d, Math.round(v.grade * 10 * DOMAIN.raidExp), t);
          v.units = []; v.respawnAt = t + DOMAIN.nbrRespawnMs;
          d.inc = d.inc.filter((x) => !(x.by === ni && x.nv === vi));
        }
      } else if (v.guard > 0) {
        v.left -= v.guard * dt;
        if (v.left <= 0) v.respawnAt = t + DOMAIN.nbrRespawnMs;
      }
    });
    if (t >= nb.nextAct) {
      const [lo, hi] = DOMAIN.actMs;
      nb.nextAct = t + lo + Math.floor((hi - lo) * rng.next());
      maybeIncursion(s, ni, t, rng);
    }
  });
  const due = d.inc.filter((x) => x.at <= t);
  if (due.length) { d.inc = d.inc.filter((x) => x.at > t); for (const inc of due) resolve(s, inc, t); }
}

/** drop units that can no longer be stationed (a hero that joined the battle team, a 靈童 whose 洞天令 ran out) */
function sanitize(s: GameState, t: number): void {
  const ok = new Set(unitsOf(s, t).map((u) => u.id));
  const seen = new Set<string>();
  const keep = (ids: string[]) => ids.filter((id) => ok.has(id) && !seen.has(id) && (seen.add(id), true)).slice(0, DOMAIN.maxPerPlot);
  for (const p of s.domain.plots) p.units = keep(p.units);
  for (const n of s.domain.nbrs) for (const v of n.veins) v.units = keep(v.units);
}

function raidPower(s: GameState, ni: number, t: number, rng: Rng): number {
  const nb = s.domain.nbrs[ni] as Neighbor, persona = (NEIGHBORS[ni] as NeighborDef).persona;
  const [lo, hi] = DOMAIN.incShare;
  return Math.max(1, Math.round(totalPower(s, t) * (lo + (hi - lo) * rng.next()))) + (persona === "vengeful" && nb.mood < 0 ? 1 : 0);
}

function maybeIncursion(s: GameState, ni: number, t: number, rng: Rng): void {
  const d = s.domain, nb = d.nbrs[ni] as Neighbor, def = NEIGHBORS[ni] as NeighborDef, rule = P[def.persona];
  if (nb.mood >= DOMAIN.allyAt || d.ward > t || d.inc.some((x) => x.by === ni && x.plot != null)) return;
  let prob = def.persona === "vengeful" && nb.mood < 0 ? 0.75 : rule.raid;
  if (nb.mood <= DOMAIN.feudAt) prob = Math.min(0.9, prob * 1.5);
  if (rng.next() >= prob) return;
  const power = raidPower(s, ni, t, rng);
  let best = -1, bs = 0;
  d.plots.forEach((p, pi) => {
    if (!p.vein || p.foe || !p.units.length || t < p.safeUntil || d.inc.some((x) => x.plot === pi)) return;
    const mine = sumPower(s, p.units);
    if (mine >= power || (def.persona === "cautious" && mine > power - 2)) return; // they only come where they expect to win
    const score = p.vein.grade * (0.4 + progressOf(p.vein));
    if (score > bs) { bs = score; best = pi; }
  });
  if (best < 0) return;
  const inc: Incursion = { id: d.nextInc++, by: ni, plot: best, power, est: estOf(power, rng), at: t + DOMAIN.incDelayMs };
  d.inc.push(inc);
  note(d, t, "info", `${def.name} 帶著威懾約 ${inc.est[0]}–${inc.est[1]} 的人手朝你 ${best + 1} 號地來了（${Math.round(DOMAIN.incDelayMs / 1000)} 秒後到）`);
}

function resolve(s: GameState, inc: Incursion, t: number): void {
  const d = s.domain, name = (NEIGHBORS[inc.by] as NeighborDef).name;
  if (inc.plot != null) {
    const p = d.plots[inc.plot];
    if (!p || !p.vein || p.foe) return;
    if (d.ward > t) { d.report.held++; note(d, t, "held", `護山陣擋下了 ${name}（${inc.plot + 1} 號地）`); return; }
    const mine = sumPower(s, p.units);
    if (mine >= inc.power) {
      d.report.held++; p.safeUntil = t + DOMAIN.heldSafeMs; addExp(d, DOMAIN.expHeld, t);
      note(d, t, "held", `守住了 ${inc.plot + 1} 號地：你的威懾 ${mine} 對 ${name} 的 ${inc.power}`);
      return;
    }
    const kept = pay(s, p.vein.kind, veinValue(p.vein) * progressOf(p.vein) * DOMAIN.keepOnLoss);
    d.report.lost++;
    note(d, t, "lost", `${name}（威懾 ${inc.power}）佔了你 ${inc.plot + 1} 號地的${veinName(p.vein)}，你的人（威懾 ${mine}）退回來了${kept ? `；保住已採的一半：${kept}` : ""}`);
    p.units = []; p.foe = { by: inc.by, power: inc.power }; p.safeUntil = t + DOMAIN.safeMs;
    return;
  }
  const v = d.nbrs[inc.by]?.veins[inc.nv ?? -1];
  if (!v || !v.units.length || v.left <= 0) return;
  const mine = sumPower(s, v.units);
  if (mine >= inc.power) { addExp(d, DOMAIN.expHeld, t); note(d, t, "held", `${name} 想奪回${veinName(v)}（威懾 ${inc.power}），被你的人（威懾 ${mine}）擋住了`); return; }
  const kept = pay(s, v.kind, veinValue(v) * progressOf(v) * DOMAIN.keepOnLoss);
  for (const id of v.units) d.shock[id] = t + DOMAIN.shockMs;
  note(d, t, "lost", `${name}（威懾 ${inc.power}）把你的人趕出了${veinName(v)}${kept ? `；帶回已採的一半：${kept}` : ""}。被趕回的人要休息 ${DOMAIN.shockMs / 1000} 秒`);
  v.units = []; v.guard = inc.power; v.est = [inc.power, inc.power];
}

// ---------------------------------------------------------------- player actions
const fail = (msg: string) => mfail(msg);
function freeIds(s: GameState, now: number, ids: string[]): MResult<string[]> {
  const ok = new Set(unitsOf(s, now).map((u) => u.id));
  const list = [...new Set(ids)].filter((id) => ok.has(id));
  if (!list.length) return fail("先選要派的人");
  const tired = list.find((id) => isShocked(s.domain, id, now));
  if (tired) return fail("有人還在休息，稍後再派");
  return mok(list);
}

/** station units on one of my plots (moves them from wherever they were). On a plot a neighbour holds this is an attempt to take it back. */
export function station(s: GameState, now: number, plot: number, ids: string[]): MResult<string> {
  if (!domainUnlocked(s)) return fail(`通關第 ${DOMAIN.unlock} 關後開放`);
  advance(s, now);
  const d = s.domain, p = d.plots[plot];
  if (!p) return fail("沒有這塊地");
  const r = freeIds(s, now, ids);
  if (!r.ok) return r;
  if (p.foe) {
    const name = (NEIGHBORS[p.foe.by] as NeighborDef).name, mine = sumPower(s, r.value);
    if (mine > p.foe.power) {
      for (const id of r.value) pull(d, id);
      p.units = r.value.slice(0, DOMAIN.maxPerPlot); p.foe = null;
      note(d, now, "raid", `奪回 ${plot + 1} 號地：你的威懾 ${mine} 壓過 ${name} 的佔領隊`);
      return mok(`奪回成功（威懾 ${mine}）`);
    }
    for (const id of r.value) { pull(d, id); d.shock[id] = now + DOMAIN.shockMs; }
    note(d, now, "fail", `奪回 ${plot + 1} 號地失敗：威懾 ${mine} 不夠（${name} 留了 ${p.foe.power}），派去的人要休息 ${DOMAIN.shockMs / 1000} 秒`);
    return fail(`威懾 ${mine} 不夠，對方有 ${p.foe.power}。派去的人要休息`);
  }
  const next = [...p.units.filter((x) => !r.value.includes(x)), ...r.value];
  if (next.length > DOMAIN.maxPerPlot) return fail(`一處最多 ${DOMAIN.maxPerPlot} 人`);
  for (const id of r.value) pull(d, id);
  p.units = next;
  note(d, now, "info", `派駐 ${r.value.length} 人到 ${plot + 1} 號地（總威懾 ${sumPower(s, next)}）`);
  return mok("已派駐");
}

export function recall(s: GameState, now: number, id: string): MResult<null> {
  advance(s, now);
  pull(s.domain, id);
  return mok(null);
}
export function recallAll(s: GameState, now: number): MResult<number> {
  advance(s, now);
  const d = s.domain;
  let n = 0;
  for (const p of d.plots) { n += p.units.length; p.units = []; }
  for (const nb of d.nbrs) for (const v of nb.veins) { n += v.units.length; v.units = []; }
  return n ? mok(n) : fail("沒有派出去的人");
}

/** 撤走: pull out of a threatened vein, keeping ALL of what was dug so far (the vein is abandoned) */
export function evacuate(s: GameState, now: number, plot: number): MResult<string> {
  advance(s, now);
  const d = s.domain, p = d.plots[plot];
  if (!p?.vein || p.foe) return fail("這塊地沒有可以撤的靈脈");
  if (!p.units.length) return fail("這裡沒有你的人");
  const got = pay(s, p.vein.kind, veinValue(p.vein) * progressOf(p.vein));
  note(d, now, "info", `從 ${plot + 1} 號地撤走，帶回已採的全部：${got || "還沒採到東西"}`);
  p.vein = null; p.respawnAt = now + DOMAIN.respawnMs; p.units = [];
  d.inc = d.inc.filter((x) => x.plot !== plot);
  return mok(got || "還沒採到東西");
}

/** raid a neighbour's vein (or reinforce one I already hold). `betray` is needed to raid an ally. */
export function raid(s: GameState, now: number, ni: number, vi: number, ids: string[], betray = false): MResult<string> {
  if (!domainUnlocked(s)) return fail(`通關第 ${DOMAIN.unlock} 關後開放`);
  advance(s, now);
  const d = s.domain, nb = d.nbrs[ni], v = nb?.veins[vi], def = NEIGHBORS[ni];
  if (!nb || !v || !def || v.left <= 0) return fail("這條靈脈已經沒了");
  const r = freeIds(s, now, ids);
  if (!r.ok) return r;
  if (v.units.length) {
    const next = [...v.units.filter((x) => !r.value.includes(x)), ...r.value];
    if (next.length > DOMAIN.maxPerPlot) return fail(`一處最多 ${DOMAIN.maxPerPlot} 人`);
    for (const id of r.value) pull(d, id);
    v.units = next;
    return mok("已增援");
  }
  if (r.value.length > DOMAIN.maxPerPlot) return fail(`一處最多 ${DOMAIN.maxPerPlot} 人`);
  if (d.raids >= raidsPerDay(s, now)) return fail("今天的搶奪次數用完了");
  const ally = nb.mood >= DOMAIN.allyAt;
  if (ally && !betray) return fail("他是你的盟友。要搶就得背盟");
  const rng = new Rng(d.rng);
  const mine = sumPower(s, r.value);
  d.raids++;
  let out: MResult<string>;
  if (mine > v.guard) {
    for (const id of r.value) pull(d, id);
    v.units = r.value; const was = v.guard; v.guard = 0; v.est = [0, 0];
    nb.mood = ally ? DOMAIN.betrayMood : Math.max(-100, nb.mood + DOMAIN.raidMood);
    note(d, now, "raid", `搶下 ${def.name} 的${veinName(v)}：你的威懾 ${mine} 對他的 ${was}${ally ? "（背盟）" : ""}`);
    // will they come back for it?
    const rule = P[def.persona];
    let prob = rule.counter + (nb.mood <= DOMAIN.feudAt ? 0.2 : 0);
    const power = raidPower(s, ni, now, rng);
    if (def.persona === "cautious" && power < mine + 2) prob = 0;
    if (rng.next() < prob) {
      const [lo, hi] = DOMAIN.counterDelayMs;
      const inc: Incursion = { id: d.nextInc++, by: ni, nv: vi, power, est: estOf(power, rng), at: now + lo + Math.floor((hi - lo) * rng.next()) };
      d.inc.push(inc);
      note(d, now, "info", `${def.name} 不肯罷休，帶著威懾約 ${inc.est[0]}–${inc.est[1]} 的人要奪回（${Math.round((inc.at - now) / 1000)} 秒後到）`);
    }
    out = mok(`搶下了（威懾 ${mine} 對 ${was}）`);
  } else {
    for (const id of r.value) { pull(d, id); d.shock[id] = now + DOMAIN.shockMs; }
    nb.mood = Math.max(-100, nb.mood + DOMAIN.failMood);
    v.est = [v.guard, v.guard];
    note(d, now, "fail", `搶 ${def.name} 的${veinName(v)}失敗：威懾 ${mine} 不夠（他守了 ${v.guard}），派去的人要休息 ${DOMAIN.shockMs / 1000} 秒`);
    out = fail(`威懾 ${mine} 不夠，他守了 ${v.guard}。派去的人要休息`);
  }
  d.rng = rng.state;
  return out;
}

export const giftCost = (s: GameState) => Math.max(10, Math.floor(perMin(s).gold * DOMAIN.giftMinutes));
/** 送禮: +好感; a neighbour on the way to one of my plots turns back */
export function gift(s: GameState, now: number, ni: number): MResult<string> {
  advance(s, now);
  const d = s.domain, nb = d.nbrs[ni], def = NEIGHBORS[ni];
  if (!nb || !def) return fail("沒有這位鄰居");
  if (d.gifts >= DOMAIN.giftsPerDay) return fail("今天送禮的次數用完了");
  const cost = giftCost(s);
  if (s.gold < cost) return fail("靈石不足");
  s.gold -= cost; d.gifts++;
  const was = nb.mood;
  nb.mood = Math.min(100, nb.mood + DOMAIN.giftMood);
  const turned = d.inc.filter((x) => x.by === ni && x.plot != null).length;
  d.inc = d.inc.filter((x) => !(x.by === ni && x.plot != null));
  const allied = was < DOMAIN.allyAt && nb.mood >= DOMAIN.allyAt;
  note(d, now, "gift", `送禮給 ${def.name}（好感 ${Math.round(was)} → ${Math.round(nb.mood)}）${turned ? "，他帶著人回去了" : ""}${allied ? "。你們結盟了：他不會再來搶，每天還會回禮" : ""}`);
  return mok(allied ? "結盟了" : turned ? "他收下禮物，帶人回去了" : `好感 +${DOMAIN.giftMood}`);
}

/** 護山陣: nobody can take my plots for 30 minutes (stack it before going offline) */
export function ward(s: GameState, now: number): MResult<string> {
  advance(s, now);
  const d = s.domain;
  if (d.wards >= wardsPerDay(s, now)) return fail("今天的護山陣用完了");
  d.wards++;
  d.ward = Math.max(now, d.ward) + DOMAIN.wardMs;
  note(d, now, "info", `開啟護山陣，持續到 ${Math.round((d.ward - now) / 60000)} 分鐘後`);
  return mok(`護山陣還有 ${Math.round((d.ward - now) / 60000)} 分鐘`);
}

/** 一鍵派駐: idle units go to my own veins where they add the most (it never raids, gifts or wards — those are decisions) */
export function autoStation(s: GameState, now: number): MResult<number> {
  if (!domainUnlocked(s)) return fail(`通關第 ${DOMAIN.unlock} 關後開放`);
  advance(s, now);
  const d = s.domain;
  const idle = unitsOf(s, now).filter((u) => !whereIs(d, u.id) && !isShocked(d, u.id, now)).sort((a, b) => b.power - a.power);
  let n = 0;
  for (const u of idle) {
    let best: Plot | null = null, bg = 0;
    for (const p of d.plots) {
      if (!p.vein || p.foe || p.units.length >= DOMAIN.maxPerPlot) continue;
      const gain = (groupSpeed(s, [...p.units, u.id], p.vein.kind) - groupSpeed(s, p.units, p.vein.kind)) * (DOMAIN.rate[p.vein.grade - 1] as number);
      if (gain > bg) { bg = gain; best = p; }
    }
    if (best) { best.units.push(u.id); n++; }
  }
  if (n) note(d, now, "info", `一鍵派駐 ${n} 名閒人到自家靈脈`);
  return n ? mok(n) : fail("沒有閒著的人，或沒有空的靈脈");
}

export function ackReport(s: GameState, now: number): void {
  s.domain.report = { gold: 0, dew: 0, ticket: 0, jade: 0, lost: 0, held: 0, since: now };
}
export const reportHasNews = (d: DomainState) => d.report.gold + d.report.dew + d.report.ticket + d.report.jade + d.report.lost + d.report.held > 0;
export const moodLabel = (m: number) => (m >= DOMAIN.allyAt ? "結盟" : m >= 20 ? "友善" : m > -20 ? "中立" : m > DOMAIN.feudAt ? "不睦" : "結仇");
/** ms until a group finishes a vein (Infinity when nobody works it) */
export function etaMs(s: GameState, v: Vein, ids: string[], foePower = 0): number {
  const sp = foePower > 0 ? foePower : groupSpeed(s, ids, v.kind);
  return sp > 0 ? (v.left / sp) * 1000 : Infinity;
}

// ---------------------------------------------------------------- save hygiene
export function normalizeDomain(raw: unknown, now: number, seed: number): DomainState {
  const d = defaultDomain(now, seed);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const today = dayOf(now);
  const n = (x: unknown, lo: number, hi: number, def: number) => { const v = typeof x === "number" && Number.isFinite(x) ? x : def; return Math.min(hi, Math.max(lo, v)); };
  const i = (x: unknown, lo: number, hi: number, def: number) => Math.floor(n(x, lo, hi, def));
  const ids = (x: unknown) => (Array.isArray(x) ? [...new Set(x.filter((v): v is string => typeof v === "string" && (/^kid[1-5]$/.test(v) || heroById.has(v))))].slice(0, DOMAIN.maxPerPlot) : []);
  const vein = (x: unknown): Vein | null => {
    if (!x || typeof x !== "object") return null;
    const v = x as Record<string, unknown>;
    if (!KINDS.includes(v.kind as VeinKind)) return null;
    const grade = i(v.grade, 1, 5, 1), total = DOMAIN.work[grade - 1] as number;
    return { kind: v.kind as VeinKind, grade, total, left: n(v.left, 0, total, total) };
  };
  try {
    d.lv = i(r.lv, 1, DOMAIN.maxLv, 1); d.exp = n(r.exp, 0, expNeed(d.lv), 0);
    d.rng = i(r.rng, 0, 2 ** 32 - 1, d.rng) >>> 0; d.at = n(r.at, 0, now, 0);
    if (Array.isArray(r.plots)) d.plots = d.plots.map((def, k) => {
      const p = (r.plots as unknown[])[k] as Record<string, unknown> | undefined;
      if (!p || typeof p !== "object") return def;
      const v = vein(p.vein), f = p.foe as Record<string, unknown> | null;
      const foe = v && f && typeof f === "object" ? { by: i(f.by, 0, NEIGHBORS.length - 1, 0), power: i(f.power, 1, 99, 1) } : null;
      return { vein: v && v.left > 0 ? v : null, respawnAt: n(p.respawnAt, 0, now + DOMAIN.respawnMs, 0), units: foe ? [] : ids(p.units), foe, safeUntil: n(p.safeUntil, 0, now + DOMAIN.safeMs, 0) };
    });
    if (Array.isArray(r.nbrs)) d.nbrs = d.nbrs.map((def, k) => {
      const b = (r.nbrs as unknown[])[k] as Record<string, unknown> | undefined;
      if (!b || typeof b !== "object") return def;
      const veins = [0, 1, 2].map((j) => {
        const x = Array.isArray(b.veins) ? (b.veins[j] as Record<string, unknown> | undefined) : undefined;
        const v = vein(x);
        if (!v || !x) return deadVein(0);
        const guard = i(x.guard, 0, 99, 0), e = Array.isArray(x.est) ? x.est : [];
        const lo = i(e[0], 0, 99, Math.max(0, guard - 1));
        return { ...v, guard, est: [Math.min(lo, guard), Math.max(i(e[1], 0, 101, guard + 1), guard)] as [number, number], units: ids(x.units), respawnAt: n(x.respawnAt, 0, now + DOMAIN.nbrRespawnMs, 0) };
      });
      return { mood: n(b.mood, -100, 100, def.mood), nextAct: n(b.nextAct, 0, now + DOMAIN.actMs[1], 0), giftDay: i(b.giftDay, -1, today, -1), veins };
    });
    if (Array.isArray(r.inc)) d.inc = (r.inc as unknown[]).filter((x): x is Record<string, unknown> => !!x && typeof x === "object").slice(0, 12).map((x, k): Incursion => {
      const power = i(x.power, 1, 99, 1), e = Array.isArray(x.est) ? x.est : [];
      const lo = Math.min(i(e[0], 0, 99, power), power);
      const base = { id: k + 1, by: i(x.by, 0, NEIGHBORS.length - 1, 0), power, est: [lo, Math.max(lo + 2, power)] as [number, number], at: n(x.at, 0, now + DOMAIN.counterDelayMs[1], now) };
      return typeof x.nv === "number" ? { ...base, nv: i(x.nv, 0, 2, 0) } : { ...base, plot: i(x.plot, 0, DOMAIN.plots - 1, 0) };
    });
    d.nextInc = d.inc.length + 1;
    if (r.shock && typeof r.shock === "object") for (const [id, until] of Object.entries(r.shock as Record<string, unknown>)) {
      if (/^kid[1-5]$/.test(id) || heroById.has(id)) { const u = n(until, 0, now + DOMAIN.shockMs, 0); if (u > now) d.shock[id] = u; }
    }
    d.ward = n(r.ward, 0, now + DOMAIN.wardMs * 4, 0);
    d.day = i(r.day, 0, today, today); d.raids = i(r.raids, 0, 20, 0); d.gifts = i(r.gifts, 0, DOMAIN.giftsPerDay, 0); d.wards = i(r.wards, 0, 10, 0);
    const fr = (r.frag ?? {}) as Record<string, unknown>;
    d.frag = { ticket: n(fr.ticket, 0, 0.999, 0), jade: n(fr.jade, 0, 0.999, 0) };
    const rp = (r.report ?? {}) as Record<string, unknown>;
    d.report = { gold: n(rp.gold, 0, 1e15, 0), dew: n(rp.dew, 0, 1e12, 0), ticket: i(rp.ticket, 0, 1e6, 0), jade: i(rp.jade, 0, 1e6, 0), lost: i(rp.lost, 0, 1e4, 0), held: i(rp.held, 0, 1e4, 0), since: n(rp.since, 0, now, now) };
    if (Array.isArray(r.log)) d.log = (r.log as unknown[]).filter((x): x is DomainLog => !!x && typeof x === "object" && typeof (x as DomainLog).text === "string").slice(0, 40)
      .map((x) => ({ at: n(x.at, 0, now, now), kind: (["gain", "lost", "held", "raid", "fail", "gift", "info"] as const).find((k) => k === x.kind) ?? "info", text: x.text.slice(0, 200) }));
  } catch { return defaultDomain(now, seed); }
  return d;
}
