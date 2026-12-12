import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { playerTurn } from "./bot";
const se = new Session(new MemorySaveStore(), () => 0, Number(process.env.SEED ?? 1));
const every = Number(process.env.EVERY ?? 30);
const rows: string[] = [];
for (let i = 0; i < Number(process.env.TURNS ?? 20); i++) {
  playerTurn(se);
  for (let k = 0; k < every / 0.1; k++) se.update(0.1, 1);
  rows.push(`${Math.round((i + 1) * every / 60 * 10) / 10}m:${se.state.cleared}`);
}
console.log(rows.join(" "));
