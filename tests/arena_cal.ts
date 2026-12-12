import { B } from "../src/core/balance";
import { Battle } from "../src/core/battle";
import { arenaFoes } from "../src/core/modes/arena";
import { Rng } from "../src/core/rng";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { ULT } from "../src/core/divine";
if (process.env.NO_ULT) (ULT as { power: number }).power = 0;
import { heroById, skillById } from "../src/core/data";
import type { FoeSpec } from "../src/core/battle";

const hours = Number(process.argv[2] ?? 8);
const se = new Session(new MemorySaveStore(), () => 0, 1);
runHours(se, hours, 300, 0);
const s = se.state;
for (const f of [1.0, 1.5, 2.0, 2.5, 3.0, 4.0, 5.0]) {
  (B.arena.foeStrength as number[]).fill(f);
  let w = 0, n = 0;
  for (let refresh = 0; refresh < 6; refresh++) {
    s.arena.refresh = refresh;
    for (const foe of arenaFoes(s)) {
      const specs: FoeSpec[] = foe.heroes.map((id) => { const d = heroById.get(id)!; const sk = skillById.get(d.active); return { defId: id, name: d.name, faction: d.faction, arch: "hero", role: d.role, stats: foe.stats[id]!, img: "heroes", skill: sk ? { def: sk, mult: 1 } : null }; });
      const b = new Battle(s, 1, new Rng(refresh * 31 + n), { waves: [specs], limit: 60, bgId: "arena", label: "" });
      if (b.runToEnd() === "win") w++; n++;
    }
  }
  console.log(`factor ${f}: win ${(w / n * 100).toFixed(0)}% (${n})`);
}
