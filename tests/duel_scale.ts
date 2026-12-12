// one-off calibration of 論道's 天平 (SCALE in src/core/modes/duel.ts): npx tsx tests/duel_scale.ts
// Repeats: measure each hero's win rate over random 5v5s, nudge its scale against the excess, until all sit near 50%.
import { Battle } from "../src/core/battle";
import { HEROES } from "../src/core/data";
import { createState } from "../src/core/game";
import { SCALE, TOPICS, byRole, duelSetup, duelWinner } from "../src/core/modes/duel";
import { Rng } from "../src/core/rng";
const ids = HEROES.map((h) => h.id);
const st = createState(1, 0);
for (const h of ids) SCALE[h] = 1;
for (let it = 0; it < 7; it++) {
  const r = new Rng(100 + it), win: Record<string, number> = {}, seen: Record<string, number> = {};
  for (let i = 0; i < 2400; i++) {
    const p = [...ids]; for (let k = p.length - 1; k > 0; k--) { const j = Math.floor(r.next() * (k + 1)); [p[k], p[j]] = [p[j]!, p[k]!]; }
    const a = p.slice(0, 5), b = p.slice(5, 10);
    const bt = new Battle(st, 1, new Rng(i + 1 + it * 9973), duelSetup(byRole(a), byRole(b), TOPICS[0]!, i + 1 + it * 9973)); bt.runToEnd();
    const aw = duelWinner(bt);
    for (const h of a) { seen[h] = (seen[h] ?? 0) + 1; if (aw) win[h] = (win[h] ?? 0) + 1; }
    for (const h of b) { seen[h] = (seen[h] ?? 0) + 1; if (!aw) win[h] = (win[h] ?? 0) + 1; }
  }
  const wr = (h: string) => (win[h] ?? 0) / (seen[h] ?? 1);
  console.log(`iter ${it}: ` + ids.map((h) => `${h.slice(2)} ${(wr(h) * 100).toFixed(0)}`).join(" "));
  if (it < 6) for (const h of ids) SCALE[h] = Math.round((SCALE[h]! * (1 - (wr(h) - 0.5) * 0.45)) * 1000) / 1000;
}
console.log("SCALE = " + JSON.stringify(SCALE));
