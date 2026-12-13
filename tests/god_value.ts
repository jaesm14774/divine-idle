// God value per stage TYPE. All gods at the same level/star/gear; N random role-quota teams fight each mode;
// a god's value = mean score of teams with it minus mean of teams without it (same role-quota sampling).
// Usage: BASE=state_h48_never.json MODES=241,242,243,244,245,246,250,tower:120,wb,arena:2 LV=200 STAR=3 N=200 npx tsx tests/god_value.ts
import { readFileSync } from "node:fs";
import { HEROES, heroById } from "../src/core/data";
import { createState } from "../src/core/game";
import { trial } from "../src/core/autoteam";
import { arrange, formationById } from "../src/core/formation";
import { Rng } from "../src/core/rng";
import { Battle } from "../src/core/battle";
import { prepareTower } from "../src/core/modes/tower";
import { prepareWorldBoss } from "../src/core/modes/worldboss";
import { prepareArena } from "../src/core/modes/arena";
import { affixOf } from "../src/core/strategy";
import type { GameState, Role } from "../src/core/types";

const lv = Number(process.env.LV ?? 200), star = Number(process.env.STAR ?? 3), N = Number(process.env.N ?? 200);
const form = process.env.FORM ?? "bagua", focus = (process.env.FOCUS ?? "front") as never;
const modes = (process.env.MODES ?? "241,250").split(",");
const s: GameState = process.env.BASE ? JSON.parse(readFileSync(process.env.BASE, "utf8")) : createState(1, 0);
if (process.env.BASE) { const g = s.equipped[s.team.find(Boolean)!]!; for (const h of HEROES) s.equipped[h.id] = { ...g }; }
s.heroes = {};
for (const h of HEROES) s.heroes[h.id] = { level: lv, rank: 9, star, shards: 0 } as never;
s.formation = form; s.tactic = { ...s.tactic, focus };
const roleOf = (id: string) => heroById.get(id)!.role as Role;
const by: Record<Role, string[]> = { guard: [], support: [], controller: [], striker: [] };
for (const h of HEROES) by[h.role as Role].push(h.id);
const rng = new Rng(Number(process.env.SEED ?? 7));
const pick = <T,>(a: T[]) => a[Math.floor(rng.next() * a.length)]!;
const seeds = [11, 23, 37];
const QUOTA: [Role, number][] = [["guard", 1], ["support", 1], ["controller", 1], ["striker", 2]];
const teams: string[][] = [];
for (let i = 0; i < N; i++) { const t: string[] = []; for (const [r, k] of QUOTA) while (t.filter((x) => roleOf(x) === r).length < k) { const c = pick(by[r]); if (!t.includes(c)) t.push(c); } teams.push(t); }
const alive = (b: Battle) => b.allies.reduce((a, u) => a + Math.max(0, u.hp), 0) / b.allies.reduce((a, u) => a + u.maxHp, 0);
function score(mode: string, team: string[]): { sc: number; win: number } {
  const seated = arrange(team, formationById.get(form)!, roleOf);
  if (/^\d+$/.test(mode)) { const r = trial(s, seated, Number(mode), seeds, { formation: form, focus }); return { sc: r.score, win: r.wins / seeds.length }; }
  let sc = 0, win = 0;
  for (const seed of seeds) {
    const c: GameState = structuredClone(s); c.team = seated;
    let ch;
    if (mode.startsWith("tower")) { const f = Number(mode.split(":")[1]); c.tower.best = f - 1; ch = prepareTower(c, f, new Rng(seed)); }
    else if (mode === "wb") { c.worldBoss.used = -99; c.worldBoss.eq = 0; ch = prepareWorldBoss(c, 86_400_000 * (20000 + seed), new Rng(seed)); }
    else { c.arena.used = -99; ch = prepareArena(c, Number(mode.split(":")[1]), new Rng(seed)); }
    if (!ch.ok) throw new Error(mode + " " + ch.msg);
    const b = new Battle(c, 1, new Rng(seed), ch.value.setup as never); b.autoUlt = false;
    const r = b.runToEnd();
    if (mode === "wb") sc += b.dmgDealt; else { if (r === "win") { win++; sc += 2 + alive(b); } else sc += alive(b) * 0.2; }
  }
  return { sc: sc / seeds.length, win: win / seeds.length };
}
const table = new Map<string, number[]>();
const head: string[] = [];
for (const mode of modes) {
  const t0 = Date.now();
  const rows = teams.map((t) => ({ t, ...score(mode, t) }));
  let mean = rows.reduce((a, r) => a + r.sc, 0) / rows.length;
  if (mode === "wb") { for (const r of rows) r.sc /= mean; mean = 1; } // relative damage
  const wr = rows.reduce((a, r) => a + r.win, 0) / rows.length;
  const af = /^\d+$/.test(mode) ? (Number(mode) % 10 === 0 ? "BOSS" : affixOf(Number(mode))?.name ?? "quiet") : "";
  head.push(mode);
  console.log(`# ${mode} ${af} mean ${mean.toFixed(3)} win ${(100 * wr).toFixed(0)}% (${((Date.now() - t0) / 1000).toFixed(0)}s)`);
  for (const h of HEROES) {
    const a = rows.filter((r) => r.t.includes(h.id)), o = rows.filter((r) => !r.t.includes(h.id) && r.t.some((x) => roleOf(x) === h.role));
    const m = (xs: typeof rows) => xs.reduce((q, r) => q + (process.env.WIN ? 100 * r.win : r.sc), 0) / Math.max(1, xs.length);
    const v = a.length ? m(a) - m(o) : NaN;
    table.set(h.id, [...(table.get(h.id) ?? []), v]);
  }
}
console.log(`\nvalue vs same-role average (score units; wb = relative damage)\n${"god".padEnd(22)} ${head.map((x) => x.padStart(8)).join("")}   min    max`);
const ids = HEROES.map((h) => h.id).sort((a, b) => { const sa = table.get(a)!, sb = table.get(b)!; return sb.reduce((x, y) => x + y, 0) - sa.reduce((x, y) => x + y, 0); });
for (const id of ids) { const h = heroById.get(id)!; const v = table.get(id)!; console.log(`${(h.rarity + " " + h.role.slice(0, 5) + " " + h.name).padEnd(22)} ${v.map((x) => ((x >= 0 ? "+" : "") + x.toFixed(2)).padStart(8)).join("")}  ${Math.min(...v).toFixed(2).padStart(6)} ${Math.max(...v).toFixed(2).padStart(6)}`); }
