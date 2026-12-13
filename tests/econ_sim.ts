// econ_sim: how much a dungeon run is worth, in minutes of idle income, after N hours of bot play
import { B } from "../src/core/balance";
import { dungeonReward, prepareDungeon, unlockedLevel } from "../src/core/modes/dungeon";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { fight } from "./modes_sim_fight";

for (const hours of (process.argv[2] ?? "2,8,24,48").split(",").map(Number)) {
  const se = new Session(new MemorySaveStore(), () => 0, 1);
  runHours(se, hours, 300, 0);
  const s = se.state;
  const st = Math.max(1, s.cleared);
  const goldMin = B.goldPerKill(st) * B.killsPerSec * 60;
  const dewMin = B.offlineDewPerHour(st) / 60;
  const out: string[] = [];
  for (const d of B.dungeons) {
    for (let n = 0; n < 60; n++) { const lv = unlockedLevel(s, d.id); s.dungeon.used[d.id] = 0; const c = prepareDungeon(s, d.id, lv, se.rng); if (!c.ok || !fight(se, c.value).won) break; }
    const lv = s.dungeon.cleared[d.id] ?? 0; const r = dungeonReward(d.id, Math.max(1, lv));
    out.push(`${d.id} L${lv} gold=${(r.gold / goldMin).toFixed(1)}min dew=${(r.dew / dewMin).toFixed(1)}min tk=${r.ticket} gear=${r.gear}`);
  }
  console.log(`${hours}h stage ${s.cleared} gold ${s.gold} dew ${s.dew} | goldMin ${goldMin.toFixed(0)} dewMin ${dewMin.toFixed(1)}\n  ` + out.join("\n  "));
}
