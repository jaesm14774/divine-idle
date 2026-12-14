import { B } from "../src/core/balance";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { prepareWorldBoss, wbUnit, wbTarget } from "../src/core/modes/worldboss";
import { Battle } from "../src/core/battle";
for (const hrs of [0.5, 1, 3, 6, 12]) {
  const se = new Session(new MemorySaveStore(), () => 0, Number(process.env.SEED ?? 1));
  runHours(se, hrs, 300, -2);
  const s = se.state; s.maxCleared = Math.max(s.maxCleared, 8);
  const now = 86_400_000 * 10;
  const r = prepareWorldBoss(s, now, se.rng);
  if (!r.ok) { console.log(hrs, r.msg); continue; }
  const b = new Battle(s, 1, se.rng, r.value.setup);
  b.autoCast = true;
  for (let i = 0; i < 1000 && b.result === "ongoing"; i++) b.step(0.1);
  const unit = wbUnit(s);
  const tiers = B.worldBoss.tiers.map((_, i) => i).filter((i) => b.dmgDealt >= wbTarget(s, i)).length;
  console.log(`h${hrs} stage ${s.maxCleared} dmg/unit ${(b.dmgDealt / unit).toFixed(1)} tiers ${tiers} t=${b.t.toFixed(0)}s alive ${b.allies.filter((a) => a.alive).length}`);
}
