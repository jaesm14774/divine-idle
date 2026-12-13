// How dangerous is the campaign? Runs the bot and reports how battles end: a wall that is only ever a timeout means
// survival (guards, healers, cleanse, shields) never matters. Usage: npx tsx tests/threat_sim.ts [hours]
import { Battle } from "../src/core/battle";
import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { B } from "../src/core/balance";
if (process.env.ATK) (B as { campaignAtkMax: number }).campaignAtkMax = Number(process.env.ATK);
if (process.env.HP) (B as { campaignHp: number }).campaignHp = Number(process.env.HP);
const hours = Number(process.argv[2] ?? 6);
const st = { win: 0, wipe: 0, timeout: 0, deathsInWins: 0, hpLeftSum: 0 };
const orig = Battle.prototype.step;
Battle.prototype.step = function (dt: number) {
  const was = this.result; orig.call(this, dt);
  if (was !== "ongoing" || this.result === "ongoing" || (this as unknown as { setup?: unknown }).setup) return;
  if (this.result === "win") {
    st.win++; st.deathsInWins += this.allies.filter((a) => !a.alive).length;
    st.hpLeftSum += this.allies.reduce((s, a) => s + Math.max(0, a.hp), 0) / this.allies.reduce((s, a) => s + a.maxHp, 0);
  } else if (this.allies.every((a) => !a.alive)) st.wipe++; else st.timeout++;
};
const se = new Session(new MemorySaveStore(), () => 0, Number(process.env.SEED ?? 1));
const r = runHours(se, hours, 300, 0);
console.log("cleared by hour:", r.stageByHour.join(","));
console.log(`wins ${st.win} (avg deaths ${(st.deathsInWins / st.win).toFixed(2)}, avg team HP left ${(100 * st.hpLeftSum / st.win).toFixed(0)}%) | losses: wipe ${st.wipe}, timeout ${st.timeout}`);
