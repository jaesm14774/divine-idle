// How hard are the side fights (世界王, 周天試煉) for a bot player after N hours? Usage: npx tsx tests/side_sim.ts [hours]
import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { prepareWorldBoss, wbTarget } from "../src/core/modes/worldboss";
import { prepareWeekly } from "../src/core/modes/weekly";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { teamPower } from "../src/core/formulas";
import { runHours } from "./bot";

const hours = Number(process.argv[2] ?? 8);
const se = new Session(new MemorySaveStore(), () => 0, 1);
runHours(se, hours, 300, 0);
const s = se.state;
const now = 1e12;
console.log(`after ${hours}h: cleared ${s.maxCleared}, power ${teamPower(s)}`);
s.worldBoss.used = -9;
for (let i = 0; i < 2; i++) {
  const c = prepareWorldBoss(s, now, se.rng); if (!c.ok) { console.log("wb", c); break; }
  const b = new Battle(s, 1, se.rng, c.value.setup); b.runToEnd();
  const tiers = B.worldBoss.tiers.map((_, j) => wbTarget(s, j));
  const top = tiers[tiers.length - 1] as number;
  console.log(`world boss dmg ${Math.floor(b.dmgDealt)} = ${(b.dmgDealt / top).toFixed(2)}x top tier; tiers reached ${tiers.filter((t) => b.dmgDealt >= t).length}/${tiers.length}; allies alive ${b.allies.filter((a) => a.alive).length}`);
}
for (let i = 0; i < 3; i++) {
  const c = prepareWeekly(s, now); if (!c.ok) { console.log("wk", c); break; }
  const b = new Battle(s, 1, se.rng, c.value.setup); const r = b.runToEnd();
  const res = c.value.onEnd(r === "win", b);
  console.log(`weekly ${r} in ${b.t.toFixed(1)}s, wave ${b.wave + 1}: ${res.title}`);
}
