// Does the team matter? Fights one wall stage with four compositions at equal level. Usage: STAGE=61 LV=70 npx tsx tests/comp_sim.ts
import { Battle } from "../src/core/battle";
import { B } from "../src/core/balance";
import { HEROES } from "../src/core/data";
import { createState, setTeamSlot } from "../src/core/game";
import { Rng } from "../src/core/rng";
if (process.env.ATK) (B as { campaignAtkMax: number }).campaignAtkMax = Number(process.env.ATK);
const stage = Number(process.env.STAGE ?? 61), lv = Number(process.env.LV ?? 70);
const teams: Record<string, string[]> = {
  "5 輸出": ["h_yujian", "h_nezha", "h_guanyu", "h_zeus", "h_wukong"],
  "坦+補+3輸出": ["h_athena", "h_yujian", "h_nezha", "h_zeus", "h_guanyin"],
  "坦+2補+2輸出": ["h_athena", "h_nezha", "h_zeus", "h_guanyin", "h_yaochi"],
  "坦+控+補+2輸出": ["h_athena", "h_nezha", "h_zeus", "h_laojun", "h_guanyin"],
  "坦+控+3混合補": ["h_athena", "h_guanyin", "h_mazu", "h_amaterasu", "h_laojun"],
};
for (const [name, ids] of Object.entries(teams)) {
  let wins = 0, hp = 0, tsum = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const s = createState(seed, 0); s.maxCleared = s.cleared = stage - 1;
    for (const h of HEROES) s.heroes[h.id] = { level: lv, rank: 3, star: 1 } as never;
    for (let i = 0; i < 5; i++) setTeamSlot(s, i, ids[i] ?? null);
    const b = new Battle(s, stage, new Rng(seed));
    while (b.result === "ongoing" && b.t < 400) b.step(0.1);
    if (b.result === "win") { wins++; hp += b.allies.reduce((a, u) => a + Math.max(0, u.hp), 0) / b.allies.reduce((a, u) => a + u.maxHp, 0); }
    tsum += b.t;
  }
  console.log(name.padEnd(12), `wins ${wins}/20`, `hp left ${wins ? (100 * hp / wins).toFixed(0) : "-"}%`, `avg t ${(tsum / 20).toFixed(0)}s`);
}
