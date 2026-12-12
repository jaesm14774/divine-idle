import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { arenaFoes, prepareArena, expectedWin } from "../src/core/modes/arena";
import { prepareDungeon, unlockedLevel } from "../src/core/modes/dungeon";
import { prepareTower } from "../src/core/modes/tower";
import type { Challenge } from "../src/core/modes/common";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { teamPower } from "../src/core/formulas";
import { runHours } from "./bot";

export function fight(se: Session, ch: Challenge) {
  const b = new Battle(se.state, 1, se.rng, ch.setup);
  const r = b.runToEnd();
  return ch.onEnd(r === "win");
}

const hours = Number(process.argv[2] ?? 8);
const se = new Session(new MemorySaveStore(), () => 0, 1);
// TAC=back|weak|threat HOLD=1 : play the whole run with that 戰術 (default: front, no hold)
if (process.env.TAC) se.state.tactic.focus = process.env.TAC as never;
if (process.env.HOLD) se.state.tactic.holdStun = true;
runHours(se, hours, 300, 0);
const s = se.state;
console.log(`after ${hours}h: cleared ${s.cleared}, power ${teamPower(s)}`);
// tower: climb until the first loss on a floor (3 tries)
let floor = 1;
for (; floor < 400; floor++) {
  let won = false;
  for (let t = 0; t < 3 && !won; t++) { const c = prepareTower(s, floor, se.rng); if (!c.ok) break; won = fight(se, c.value).won; }
  if (!won) break;
}
console.log("tower best", s.tower.best);
for (const d of B.dungeons) {
  let n = 0;
  while (true) {
    const lv = unlockedLevel(s, d.id);
    s.dungeon.used[d.id] = 0;
    const c = prepareDungeon(s, d.id, lv, se.rng);
    if (!c.ok) break;
    if (!fight(se, c.value).won) break;
    n++;
    if (n > 40) break;
  }
  console.log(d.id, "cleared", s.dungeon.cleared[d.id] ?? 0);
}
const foes = arenaFoes(s);
const wins: string[] = [];
for (let i = 0; i < 5; i++) {
  s.arena.used = 0;
  const c = prepareArena(s, i, se.rng);
  if (!c.ok) { wins.push("x"); continue; }
  wins.push(fight(se, c.value).won ? "W" : "L");
}
console.log("arena", foes.map((f, i) => `${f.factor}:${wins[i]}(E${expectedWin(f.factor).toFixed(2)})`).join(" "), "rating", s.arena.rating);
