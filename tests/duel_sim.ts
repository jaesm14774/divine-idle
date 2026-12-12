// 論道 measurements (bot vs bot, both sides fire 神通 the moment it fills).
//   npx tsx tests/duel_sim.ts mirror   same five on both sides: is the player's side favoured by the engine?
//   npx tsx tests/duel_sim.ts tier     random 5v5: win rate of each hero when drafted (→ TIER in src/core/modes/duel.ts)
//   npx tsx tests/duel_sim.ts draft    does drafting matter? smart vs random, topic-aware vs topic-blind, single-card vs synergy, first vs second
import { Battle } from "../src/core/battle";
import { HEROES } from "../src/core/data";
import { createState } from "../src/core/game";
import { BALANCED, PERSONA, TOPICS, byRole, choose, duelSetup, duelWinner, type Topic, type Weights } from "../src/core/modes/duel";
import { Rng } from "../src/core/rng";

const ids = HEROES.map((h) => h.id);
const state = createState(1, 0);
export function fight(a: string[], b: string[], topic: Topic, seed: number): boolean {
  const bt = new Battle(state, 1, new Rng(seed), duelSetup(byRole(a), byRole(b), topic, seed));
  bt.runToEnd();
  return duelWinner(bt);
}
/** a fair verdict for "is line-up a better than b": play both seatings and several seeds; returns a's share of wins */
export function versus(a: string[], b: string[], topic: Topic, seed: number, rounds = 3): number {
  let w = 0;
  for (let i = 0; i < rounds; i++) { if (fight(a, b, topic, seed + i * 2)) w++; if (!fight(b, a, topic, seed + i * 2 + 1)) w++; }
  return w / (rounds * 2);
}
const shuffle = (r: Rng) => { const p = [...ids]; for (let i = p.length - 1; i > 0; i--) { const j = Math.floor(r.next() * (i + 1)); [p[i], p[j]] = [p[j] as string, p[i] as string]; } return p; };

export interface Drafter { w: Weights | null; noise: number; blind?: boolean }
/** play one full draft (2 heroes sit out, 1 ban each, 5 picks each); `first` = side A opens */
export function draft(A: Drafter, Bd: Drafter, topic: Topic, r: Rng): { a: string[]; b: string[] } {
  const pool = shuffle(r).slice(2);
  const calm = TOPICS[0] as Topic;
  const take = (d: Drafter, own: string[], opp: string[], ban: boolean): string => {
    const h = d.w ? choose(pool, ban ? [] : own, opp, d.blind ? calm : topic, ban ? { ...d.w, syn: 0, counter: 0 } : d.w, d.noise, r) : (pool[Math.floor(r.next() * pool.length)] as string);
    pool.splice(pool.indexOf(h), 1);
    return h;
  };
  const a: string[] = [], b: string[] = [];
  take(A, a, b, true); take(Bd, b, a, true);
  for (const c of "ABBAABBAAB") { if (c === "A") a.push(take(A, a, b, false)); else b.push(take(Bd, b, a, false)); }
  return { a, b };
}
/** share of duels drafter X wins against Y over n drafts (seats alternate, every topic in turn) */
export function series(X: Drafter, Y: Drafter, n: number, seed = 1): number {
  const r = new Rng(seed);
  let w = 0;
  for (let i = 0; i < n; i++) {
    const topic = TOPICS[i % TOPICS.length] as Topic;
    const xFirst = i % 2 === 0;
    const d = xFirst ? draft(X, Y, topic, r) : draft(Y, X, topic, r);
    const x = xFirst ? d.a : d.b, y = xFirst ? d.b : d.a;
    w += versus(x, y, topic, 1000 + i * 17, 1);
  }
  return w / n;
}

const pct = (x: number) => `${(x * 100).toFixed(1)}%`;
const mode = process.argv[2];
if (mode === "mirror") {
  const r = new Rng(7);
  let w = 0, n = 0;
  for (let i = 0; i < 300; i++) { const t = shuffle(r).slice(0, 5); if (fight(t, t, TOPICS[i % TOPICS.length] as Topic, i + 1)) w++; n++; }
  console.log(`mirror: player side wins ${pct(w / n)} of ${n}`);
} else if (mode === "tier") {
  const r = new Rng(11);
  const win: Record<string, number> = {}, seen: Record<string, number> = {};
  const N = Number(process.argv[3] ?? 2500);
  for (let i = 0; i < N; i++) {
    const p = shuffle(r), a = p.slice(0, 5), b = p.slice(5, 10);
    const aw = fight(a, b, TOPICS[0] as Topic, i + 1);
    for (const h of a) { seen[h] = (seen[h] ?? 0) + 1; if (aw) win[h] = (win[h] ?? 0) + 1; }
    for (const h of b) { seen[h] = (seen[h] ?? 0) + 1; if (!aw) win[h] = (win[h] ?? 0) + 1; }
  }
  const rows = ids.map((h) => ({ h, name: HEROES.find((x) => x.id === h)!.name, wr: (win[h] ?? 0) / (seen[h] ?? 1) })).sort((x, y) => y.wr - x.wr);
  for (const x of rows) console.log(`${x.h.padEnd(10)} ${pct(x.wr).padStart(6)}  tier ${((x.wr - 0.5) * 20 + 5).toFixed(1)}  ${x.name}`);
  console.log(`TIER = { ${rows.map((x) => `${x.h}: ${((x.wr - 0.5) * 20 + 5).toFixed(1)}`).join(", ")} }`);
} else if (mode === "draft") {
  const N = Number(process.argv[3] ?? 210);
  const smart: Drafter = { w: BALANCED, noise: 0 }, rand: Drafter = { w: null, noise: 0 };
  console.log(`smart vs random          ${pct(series(smart, rand, N, 1))}`);
  console.log(`smart vs topic-blind     ${pct(series(smart, { w: BALANCED, noise: 0, blind: true }, N, 2))}`);
  console.log(`smart vs 霸道 (tier only) ${pct(series(smart, { w: PERSONA.tyrant.w, noise: 0 }, N, 3))}`);
  console.log(`smart vs 謀士             ${pct(series(smart, { w: PERSONA.schemer.w, noise: 0 }, N, 4))}`);
  console.log(`smart vs 同修             ${pct(series(smart, { w: PERSONA.kin.w, noise: 0 }, N, 5))}`);
  // first-mover edge: the same drafter on both sides, side A always opens
  const r = new Rng(9); let fw = 0;
  for (let i = 0; i < N; i++) { const topic = TOPICS[i % TOPICS.length] as Topic; const d = draft(smart, smart, topic, r); fw += versus(d.a, d.b, topic, 5000 + i * 13, 1); }
  console.log(`first mover (same drafter) ${pct(fw / N)}`);
}
