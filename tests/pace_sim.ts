import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
const se = new Session(new MemorySaveStore(), () => 0, 1);
const r = runHours(se, Number(process.argv[2] ?? 48), 300, 0);
console.log(process.env.BOT_DUNGEON ? "dungeon" : "plain", "stage by 8h:", r.stageByHour.filter((_, i) => (i + 1) % 8 === 0).join(" "), "dungeon", JSON.stringify(se.state.dungeon.cleared));
