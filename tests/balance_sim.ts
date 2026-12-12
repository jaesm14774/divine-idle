import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { ULT } from "../src/core/divine";
// NO_ULT=1 : play without the 神通 team ultimate (for before/after comparisons)
if (process.env.NO_ULT) (ULT as { power: number }).power = 0;

const hours = Number(process.argv[2] ?? 6);
const store = new MemorySaveStore();
const se = new Session(store, () => 0, Number(process.env.SEED ?? 1));
// TAC=back|weak|threat HOLD=1 : play with that 戰術 (default: front, no hold)
if (process.env.TAC) se.state.tactic.focus = process.env.TAC as never;
if (process.env.HOLD) se.state.tactic.holdStun = true;
const t0 = Date.now();
const r = runHours(se, hours, 300, Number(process.argv[3] ?? 0));
console.log("cleared by hour:", r.stageByHour.join(","), "prestiges", r.prestiges, "peak", r.peak);
console.log("state:", JSON.stringify({ gold: se.state.gold, dew: se.state.dew, heroes: Object.keys(se.state.heroes).length, gear: se.state.gear.length, kills: se.state.stats.kills }));
console.log("wall", Date.now() - t0, "ms");
