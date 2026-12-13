import { MemorySaveStore } from "../src/core/save";
import { Session } from "../src/core/session";
import { runHours } from "./bot";
import { B } from "../src/core/balance";
for (const h of [8, 24]) {
  const se = new Session(new MemorySaveStore(), () => 0, 1); runHours(se, h, 300, 0); const s = se.state;
  console.log(h + "h", "stage", s.cleared, "gold", s.gold, "dew", s.dew, "ticket", s.ticket, "gear#", s.gear.length);
  for (const id of s.team.filter(Boolean)) { const x = s.heroes[id as string]!; console.log(" ", id, "lv", x.level, "rank", x.rank, "cap", B.rankLevelCap(x.rank), "star", x.star, "shards", x.shards, "nextLv", B.levelCost(x.level), "nextRankDew", B.rankCostDew(x.rank)); }
  console.log("  pets", JSON.stringify(s.pets), "mounts", JSON.stringify(s.mounts));
}
