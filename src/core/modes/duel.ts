// 論道 — ban/pick duel on a level playing field: both sides field heroes at identical level, star, and rarity multipliers,
// with no gear, pet, formation bonus, or daily blessing. Per-duel 論題 rules shift which drafts excel (see docs/GAME_DESIGN.md).
// The rival is a local AI opponent, not a real player.
import { B } from "../balance";
import type { Battle, BattleSetup, DuelRules, FoeSpec } from "../battle";
import { HEROES, heroById, skillById } from "../data";
import { ULT } from "../divine";
import { faction, heroStats, type UnitStats } from "../formulas";
import { createState } from "../game";
import { Rng } from "../rng";
import { factionCounts, synergies, teamFx } from "../strategy";
import type { DuelPersona, DuelRun, DuelState, GameState, Role } from "../types";
import { mfail, mok, type Challenge, type MResult } from "./common";

export const DUEL = {
  unlock: 15, perDay: 3, level: 50, star: 2, rank: 2, limit: 75, k: 32, startRating: 1000,
  winJade: 15, loseJade: 5, winTicket: 1, streakEvery: 3, streakTicket: 2,
  tiers: [{ at: 0, name: "初悟" }, { at: 1000, name: "明心" }, { at: 1120, name: "通玄" }, { at: 1260, name: "化神" }, { at: 1420, name: "合道" }],
} as const;
export const duelUnlocked = (s: GameState) => s.maxCleared >= DUEL.unlock;
export const duelTier = (rating: number) => [...DUEL.tiers].reverse().find((t) => rating >= t.at) ?? DUEL.tiers[0];
export const rankedLeft = (s: GameState) => Math.max(0, DUEL.perDay - s.duel.used);
export const defaultDuel = (day: number): DuelState => ({ day, used: 0, rating: DUEL.startRating, best: DUEL.startRating, wins: 0, losses: 0, streak: 0, run: null });

// ---------------------------------------------------------------- 論題 (a rule that binds both sides)
export type Tag = "burn" | "heal" | "shield" | "stun" | "back" | "aoe" | "cleanse" | "taunt";
export const TAG_NAME: Record<Tag, string> = { burn: "灼燒", heal: "治療", shield: "護盾", stun: "眩暈", back: "直取後排", aoe: "範圍", cleanse: "淨化", taunt: "嘲諷" };
export interface Topic { id: string; name: string; desc: string; hint: string; rules: DuelRules; likes: Tag[]; dislikes: Tag[] }
export const TOPICS: Topic[] = [
  { id: "calm", name: "無極", desc: "沒有額外規則。", hint: "純比搭配：共鳴、搭檔、相剋。", rules: {}, likes: [], dislikes: [] },
  { id: "fire", name: "烈陽", desc: "雙方的灼燒傷害加倍。", hint: "會放灼燒的值錢；能淨化的也值錢。", rules: { dotMult: 1 }, likes: ["burn", "cleanse"], dislikes: [] },
  { id: "wither", name: "枯榮", desc: "雙方的治療只剩四成。", hint: "靠治療撐場的隊伍會垮，護盾不受影響。", rules: { healMult: 0.4 }, likes: ["shield"], dislikes: ["heal"] },
  { id: "gale", name: "疾風", desc: "雙方速度 +15%、技能冷卻 −30%。", hint: "技能放得更勤：眩暈與範圍技更常出現。", rules: { spd: 0.15, cdr: 0.3 }, likes: ["stun", "aoe"], dislikes: [] },
  { id: "breach", name: "破陣", desc: "雙方後排受到的傷害 +35%。", hint: "能打到後排的值錢；你的後排也更危險。", rules: { backTaken: 0.35 }, likes: ["back", "aoe"], dislikes: [] },
  { id: "omen", name: "天威", desc: "雙方的神通開場就是滿的。", hint: "第一發神通決定開局：隊伍陣營人數最多的那一系決定你放哪一招。", rules: { ultStart: ULT.max }, likes: ["shield"], dislikes: [] },
  { id: "clash", name: "相剋", desc: "陣營相剋的優勢與劣勢都加倍。", hint: "天界剋幽冥、幽冥剋玄門、玄門剋梵境、梵境剋天界。看對手拿了什麼再選。", rules: { adv: 2 }, likes: [], dislikes: [] },
];
export const topicById = new Map(TOPICS.map((t) => [t.id, t]));

/** what a hero's active skill does, as tags (derived from the skill data, so it never drifts from the real effects) */
export function heroTags(id: string): Tag[] {
  const sk = skillById.get(heroById.get(id)?.active ?? "");
  const out = new Set<Tag>();
  for (const e of sk?.effects ?? []) {
    if (e.type === "dot" || e.type === "detonate") out.add("burn");
    if (e.type === "heal") out.add("heal");
    if (e.type === "shield") out.add("shield");
    if (e.type === "stun") out.add("stun");
    if (e.type === "cleanse") out.add("cleanse");
    if (e.type === "taunt") out.add("taunt");
    if (e.type === "damage" && e.target === "enemy_all") out.add("aoe");
    if (e.target === "enemy_back") out.add("back");
  }
  return [...out];
}

// ---------------------------------------------------------------- the level field
const ROLE_ORDER: Record<Role, number> = { guard: 0, striker: 1, controller: 2, support: 3 };
/** sturdy roles first: the tail of a line-up is its back row */
export const byRole = (ids: string[]) => [...ids].sort((a, b) => ROLE_ORDER[heroById.get(a)!.role] - ROLE_ORDER[heroById.get(b)!.role]);

/**
 * 天平 (原創): on the level field the two strongest kits won 67% of random 5v5s and the weakest 36% (tests/duel_sim.ts tier),
 * which makes the bans a foregone conclusion. Each hero's HP and attack are therefore scaled here until every hero sits in a 42–58% band.
 * Only 論道 uses this table; the campaign is untouched. Re-measure after touching a skill.
 */
export const SCALE: Record<string, number> = {
  h_chiyan: 0.979, h_yaochi: 1.012, h_leiding: 1.08, h_yunjie: 0.995, h_duee: 0.934, h_fumo: 0.747, h_banruo: 1.058, h_puti: 0.894,
  h_yujian: 1.013, h_fulu: 1.07, h_danlu: 1.294, h_lingui: 0.906, h_fenyu: 0.788, h_panguan: 1.095, h_yinhun: 1.225, h_yecha: 1.039,
};

/** stats of a drafted side: same level / star for everyone, and every hero uses the SSR rarity multiplier (so rarity decides nothing) */
export function sideStats(team: string[]): Record<string, UnitStats> {
  const syn = createState(1, 0);
  syn.heroes = {}; syn.team = [null, null, null, null, null];
  team.slice(0, 5).forEach((id, k) => { syn.heroes[id] = { level: DUEL.level, star: DUEL.star, rank: DUEL.rank, shards: 0 }; syn.team[k] = id; });
  syn.daily.day = 4; // the blessed faction of day 4 is 妖魔, which no hero belongs to: nobody is blessed
  const out: Record<string, UnitStats> = {};
  for (const id of team.slice(0, 5)) {
    const st = heroStats(syn, id), k = B.rarityMult.SSR / B.rarityMult[heroById.get(id)!.rarity];
    const m = k * (SCALE[id] ?? 1);
    out[id] = { ...st, hp: Math.floor(st.hp * m), atk: Math.floor(st.atk * m), def: Math.floor(st.def * k) };
  }
  return out;
}

/** the battle of two drafted sides under a topic (also used by the bot-vs-bot measurements in tests/duel_sim.ts) */
export function duelSetup(mine: string[], theirs: string[], topic: Topic, seed: number, label = "論道"): BattleSetup {
  const ts = sideStats(theirs);
  const skillMult = 1 + B.starSkillMult * DUEL.star;
  const specs: FoeSpec[] = theirs.map((id) => {
    const d = heroById.get(id)!, sk = skillById.get(d.active);
    return { defId: id, name: d.name, faction: d.faction, arch: "hero", role: d.role, stats: ts[id] as UnitStats, img: "heroes", skill: sk ? { def: sk, mult: skillMult } : null };
  });
  return {
    waves: [specs], limit: DUEL.limit, bgId: "arena", label,
    fair: { stats: sideStats(mine), skillMult }, team: [...mine, null, null, null, null, null].slice(0, 5),
    foeFx: teamFx(theirs), rules: topic.rules, seed,
  };
}
/** who won: a side that is wiped loses; at the time limit the side with more of its total HP left wins (ties go to the rival) */
export function duelWinner(b: Battle): boolean {
  const frac = (us: Battle["allies"]) => us.reduce((a, u) => a + Math.max(0, u.hp), 0) / Math.max(1, us.reduce((a, u) => a + u.maxHp, 0));
  if (b.result === "win") return true;
  if (!b.allies.some((u) => u.alive)) return false;
  return frac(b.allies) > frac(b.enemies);
}

// ---------------------------------------------------------------- the draft
/** 12 steps: A bans, B bans, then picks A B B A A B B A A B (five each) */
const SEQ = "ABABBAABBAAB";
export const STEPS = SEQ.length;
export const stepKind = (step: number): "ban" | "pick" => (step < 2 ? "ban" : "pick");
export const sideAt = (run: DuelRun, step = run.step): "me" | "foe" => ((SEQ[step] === "A") === run.first ? "me" : "foe");
export const draftDone = (run: DuelRun) => run.step >= STEPS;
export function available(run: DuelRun): string[] {
  const gone = new Set([...run.out, run.banMe, run.banFoe, ...run.mine, ...run.theirs]);
  return HEROES.map((h) => h.id).filter((id) => !gone.has(id));
}

/** how much a line-up's resonance and pairs are worth (faction tiers count their size, a pair or 四象 counts 1.5) */
export function synScore(team: string[]): number {
  let n = 0;
  for (const c of Object.values(factionCounts(team))) if (c >= 2) n += c - 1;
  for (const s of synergies(team)) if (s.active && s.kind !== "faction") n += 1.5;
  return n;
}

/**
 * Standalone strength of each hero on the level field AFTER the 天平 above: (win rate when drafted − 50%) × 20 + 5, measured over
 * random 5v5 line-ups (tests/duel_scale.ts, last pass; `npx tsx tests/duel_sim.ts tier` re-measures). All within 3.6–6.6, i.e. 43–58%.
 */
export const TIER: Record<string, number> = {
  h_chiyan: 5.2, h_yaochi: 4.6, h_leiding: 4.6, h_yunjie: 5.4, h_duee: 5.0, h_fumo: 6.6, h_banruo: 5.2, h_puti: 5.6,
  h_yujian: 4.8, h_fulu: 4.4, h_danlu: 4.4, h_lingui: 5.4, h_fenyu: 5.6, h_panguan: 4.8, h_yinhun: 3.6, h_yecha: 4.8,
};

export interface Weights { tier: number; syn: number; counter: number; topic: number; deny: number }
export const PERSONA: Record<DuelPersona, { name: string; desc: string; w: Weights }> = {
  tyrant: { name: "霸道", desc: "先搶最強的單卡，不太管搭配。", w: { tier: 1.6, syn: 0.4, counter: 0.5, topic: 0.6, deny: 0.3 } },
  schemer: { name: "謀士", desc: "看你選什麼就剋什麼，也會搶走你差一人的搭檔。", w: { tier: 1, syn: 0.8, counter: 1.8, topic: 1, deny: 1.8 } },
  kin: { name: "同修", desc: "湊同陣營共鳴與搭檔。", w: { tier: 0.8, syn: 2, counter: 0.6, topic: 1.2, deny: 0.6 } },
};
export const BALANCED: Weights = { tier: 1, syn: 1, counter: 1, topic: 1, deny: 1 };

/** what picking `h` is worth to a side that already holds `own` against `opp` */
export function draftValue(h: string, own: string[], opp: string[], topic: Topic, w: Weights): number {
  const def = heroById.get(h)!;
  let v = (TIER[h] ?? 5) * w.tier;
  v += (synScore([...own, h]) - synScore(own)) * 1.3 * w.syn;
  const roles = own.map((id) => heroById.get(id)!.role);
  if (def.role === "guard" && !roles.includes("guard")) v += 1.5;
  if (def.role === "support" && !roles.includes("support")) v += 1.2;
  const same = roles.filter((r) => r === def.role).length;
  if (same >= 2) v -= 1.2 * (same - 1);
  if (own.length === 4 && !roles.includes("guard") && def.role !== "guard") v -= 1.5;
  for (const q of opp) { const f = faction(def.faction, heroById.get(q)!.faction); v += (f > 1 ? 0.5 : f < 1 ? -0.4 : 0) * w.counter * (topic.rules.adv ?? 1); }
  const tags = heroTags(h);
  v += (tags.filter((t) => topic.likes.includes(t)).length - tags.filter((t) => topic.dislikes.includes(t)).length) * 1.4 * w.topic;
  v += (synScore([...opp, h]) - synScore(opp)) * 0.8 * w.deny;
  return v;
}
/** the hero a drafter with these weights takes (noise = how often it misjudges) */
export function choose(pool: string[], own: string[], opp: string[], topic: Topic, w: Weights, noise: number, rng: Rng): string {
  let best = pool[0] as string, bv = -Infinity;
  for (const h of pool) { const v = draftValue(h, own, opp, topic, w) + (rng.next() - 0.5) * 2 * noise; if (v > bv) { bv = v; best = h; } }
  return best;
}
/** the rival misjudges less the higher the player's rating */
export const noiseAt = (rating: number) => Math.min(3, Math.max(0.3, 3 - (rating - 900) / 200));

function runAi(run: DuelRun): void {
  const topic = topicById.get(run.topic) ?? (TOPICS[0] as Topic);
  const w = PERSONA[run.foe.persona].w;
  while (run.step < STEPS && sideAt(run) === "foe") {
    const rng = new Rng((run.seed + run.step * 7919) >>> 0);
    const pool = available(run);
    if (!pool.length) break;
    if (stepKind(run.step) === "ban") run.banFoe = choose(pool, [], run.theirs, topic, { ...w, syn: 0, counter: 0 }, noiseAt(run.foe.rating), rng);
    else run.theirs.push(choose(pool, run.theirs, run.mine, topic, w, noiseAt(run.foe.rating), rng));
    run.step++;
  }
  if (draftDone(run)) run.theirs = byRole(run.theirs);
}

const SURNAME = ["玄", "赤", "青", "白", "墨", "紫", "金", "雲", "霜", "雷"];
const GIVEN = ["無咎", "驚鴻", "歸塵", "斷水", "拂曉", "孤燈", "鎮嶽", "望舒", "寒潭", "聽雪"];

/** open a duel: the first three of a day are ranked, anything after is 切磋 (no rating, no reward) */
export function startDuel(s: GameState, rng: Rng): MResult<DuelRun> {
  if (!duelUnlocked(s)) return mfail(`通關第 ${DUEL.unlock} 關後開放`);
  if (s.duel.run) return mfail("還有一場論道沒結束");
  const ranked = s.duel.used < DUEL.perDay;
  if (ranked) s.duel.used++;
  const seed = Math.floor(rng.next() * 2 ** 31) >>> 0;
  const r = new Rng(seed);
  const ids = HEROES.map((h) => h.id);
  const out = [ids.splice(Math.floor(r.next() * ids.length), 1)[0] as string, ids.splice(Math.floor(r.next() * ids.length), 1)[0] as string];
  const persona = r.pick(["tyrant", "schemer", "kin"] as DuelPersona[]);
  const run: DuelRun = {
    seed, topic: r.pick(TOPICS).id,
    foe: { name: `${r.pick(SURNAME)}${r.pick(GIVEN)}`, persona, rating: Math.max(600, s.duel.rating + r.int(-60, 120)) },
    first: (s.duel.wins + s.duel.losses) % 2 === 0, out, banMe: null, banFoe: null, mine: [], theirs: [], step: 0, ranked,
  };
  runAi(run);
  s.duel.run = run;
  return mok(run);
}

/** my ban or pick; the rival then answers until it is my turn again */
export function draftAct(s: GameState, heroId: string): MResult<DuelRun> {
  const run = s.duel.run;
  if (!run) return mfail("沒有進行中的論道");
  if (draftDone(run)) return mfail("已經選完了");
  if (sideAt(run) !== "me") return mfail("還沒輪到你");
  if (!available(run).includes(heroId)) return mfail("這位神明不能選");
  if (stepKind(run.step) === "ban") run.banMe = heroId; else run.mine.push(heroId);
  run.step++;
  runAi(run);
  if (draftDone(run)) run.mine = byRole(run.mine);
  return mok(run);
}

/** after the draft: swap two of my seats (the last two stand in the back row) */
export function swapSeats(s: GameState, a: number, b: number): MResult<null> {
  const run = s.duel.run;
  if (!run || !draftDone(run)) return mfail("選完人才能調站位");
  if (!(a in run.mine) || !(b in run.mine)) return mfail("沒有這個位置");
  [run.mine[a], run.mine[b]] = [run.mine[b] as string, run.mine[a] as string];
  return mok(null);
}

export function prepareDuel(s: GameState): MResult<Challenge> {
  const run = s.duel.run;
  if (!run || !draftDone(run)) return mfail("先把人選完");
  const topic = topicById.get(run.topic) ?? (TOPICS[0] as Topic);
  const label = `論道・${topic.name}・${run.foe.name}`;
  return mok({
    // the fight rolls from the run's own seed: a reload replays the same fight, it never rerolls it
    setup: duelSetup(run.mine, run.theirs, topic, (run.seed ^ 0x9e3779b9) >>> 0, label),
    title: label,
    onEnd: (_w, battle) => settle(s, battle ? duelWinner(battle) : false),
  });
}

function settle(s: GameState, won: boolean): { won: boolean; title: string; lines: string[] } {
  const d = s.duel, run = d.run;
  d.run = null;
  if (!run) return { won, title: "論道結束", lines: [] };
  const title = won ? `論道勝・${run.foe.name}` : `論道負・${run.foe.name}`;
  if (!run.ranked) return { won, title, lines: ["切磋：不計積分、沒有獎勵", "想換個選法就再來一場"] };
  const exp = 1 / (1 + Math.pow(10, (run.foe.rating - d.rating) / 400));
  const delta = Math.round(DUEL.k * ((won ? 1 : 0) - exp));
  const before = d.rating;
  d.rating = Math.max(0, before + delta); d.best = Math.max(d.best, d.rating);
  const lines = [`論道積分 ${before} → ${d.rating}（${delta >= 0 ? "+" : ""}${delta}）`];
  if (won) {
    d.wins++; d.streak++;
    s.premium.jade += DUEL.winJade; s.ticket += DUEL.winTicket;
    lines.push(`仙玉 +${DUEL.winJade}`, `天命符 +${DUEL.winTicket}`);
    if (d.streak % DUEL.streakEvery === 0) { s.ticket += DUEL.streakTicket; lines.push(`${d.streak} 連勝：天命符 +${DUEL.streakTicket}`); }
  } else {
    d.losses++; d.streak = 0;
    s.premium.jade += DUEL.loseJade;
    lines.push(`仙玉 +${DUEL.loseJade}`);
  }
  return { won, title, lines };
}

/** walk away from a duel (a ranked one counts as a loss, so a bad draft cannot be dodged) */
export function abandonDuel(s: GameState): MResult<{ title: string; lines: string[] }> {
  if (!s.duel.run) return mfail("沒有進行中的論道");
  const r = settle(s, false);
  return mok({ title: r.title, lines: r.lines });
}

export function rollDuel(s: GameState, today: number): void {
  if (today > s.duel.day) { s.duel.day = today; s.duel.used = 0; }
}

/** facts about a candidate for the draft screen (the player still has to weigh them) */
export function hints(run: DuelRun, h: string): { text: string; good: boolean }[] {
  const def = heroById.get(h)!, topic = topicById.get(run.topic) ?? (TOPICS[0] as Topic);
  const out: { text: string; good: boolean }[] = [];
  for (const sy of synergies([...run.mine, h])) if (sy.active && sy.kind === "pair" && sy.need.includes(def.name) && !synergies(run.mine).find((x) => x.id === sy.id)?.active) out.push({ text: `搭檔「${sy.name}」`, good: true });
  const c = (factionCounts(run.mine)[def.faction] ?? 0) + 1;
  if (c >= 2) out.push({ text: `同陣營 ${c} 人`, good: true });
  let beat = 0, lose = 0;
  for (const q of run.theirs) { const f = faction(def.faction, heroById.get(q)!.faction); if (f > 1) beat++; else if (f < 1) lose++; }
  if (beat) out.push({ text: `剋對方 ${beat} 人`, good: true });
  if (lose) out.push({ text: `被對方 ${lose} 人剋`, good: false });
  const tags = heroTags(h);
  if (tags.some((t) => topic.likes.includes(t))) out.push({ text: "合論題", good: true });
  if (tags.some((t) => topic.dislikes.includes(t))) out.push({ text: "逆論題", good: false });
  if (synScore([...run.theirs, h]) - synScore(run.theirs) >= 1.5) out.push({ text: "對方也想要", good: false });
  return out;
}

// ---------------------------------------------------------------- save hygiene
export function normalizeDuel(raw: unknown, now: number): DuelState {
  const today = Math.floor(now / 86_400_000);
  const d = defaultDuel(today);
  if (!raw || typeof raw !== "object") return d;
  const r = raw as Record<string, unknown>;
  const n = (x: unknown, lo: number, hi: number, def: number) => { const v = typeof x === "number" && Number.isFinite(x) ? Math.floor(x) : def; return Math.min(hi, Math.max(lo, v)); };
  d.day = n(r.day, 0, today, today); d.used = n(r.used, 0, DUEL.perDay, 0);
  d.rating = n(r.rating, 0, 5000, DUEL.startRating); d.best = Math.max(d.rating, n(r.best, 0, 5000, DUEL.startRating));
  d.wins = n(r.wins, 0, 1e6, 0); d.losses = n(r.losses, 0, 1e6, 0); d.streak = n(r.streak, 0, d.wins, 0);
  const x = r.run as Record<string, unknown> | null;
  // a draft that does not add up exactly is dropped (the entry stays spent)
  try {
    if (x && typeof x === "object" && typeof x.topic === "string" && topicById.has(x.topic)) {
      const hero = (v: unknown): v is string => typeof v === "string" && heroById.has(v);
      const list = (v: unknown) => (Array.isArray(v) ? v.filter(hero) : []);
      const foe = (x.foe ?? {}) as Record<string, unknown>;
      const run: DuelRun = {
        seed: n(x.seed, 0, 2 ** 31, 1), topic: x.topic,
        foe: { name: typeof foe.name === "string" ? foe.name.replace(/[<>&"']/g, "").slice(0, 8) || "無名" : "無名", persona: (["tyrant", "schemer", "kin"] as const).find((p) => p === foe.persona) ?? "tyrant", rating: n(foe.rating, 0, 5000, d.rating) },
        first: x.first === true, out: list(x.out).slice(0, 2), banMe: hero(x.banMe) ? x.banMe : null, banFoe: hero(x.banFoe) ? x.banFoe : null,
        mine: list(x.mine).slice(0, 5), theirs: list(x.theirs).slice(0, 5), step: n(x.step, 0, STEPS, 0), ranked: x.ranked === true,
      };
      // the lists must be exactly what `step` steps of the order produce, with no hero used twice
      let me = 0, foeN = 0, banM = 0, banF = 0;
      for (let i = 0; i < run.step; i++) { const mineTurn = sideAt(run, i) === "me"; if (stepKind(i) === "ban") { if (mineTurn) banM++; else banF++; } else if (mineTurn) me++; else foeN++; }
      const all = [...run.out, ...run.mine, ...run.theirs, ...(run.banMe ? [run.banMe] : []), ...(run.banFoe ? [run.banFoe] : [])];
      if (run.out.length === 2 && run.mine.length === me && run.theirs.length === foeN && (run.banMe ? 1 : 0) === banM && (run.banFoe ? 1 : 0) === banF && new Set(all).size === all.length && (draftDone(run) || sideAt(run) === "me")) d.run = run;
    }
  } catch { d.run = null; }
  return d;
}
