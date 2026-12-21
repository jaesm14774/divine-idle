// Exports battle-outcome scenarios (random 5-god teams x stage tiers) with TypeScript-core results,
// so godot/tests/battle_parity.gd can compare win rates / fight length between the two battle engines.
// Output: godot/tests/battle_parity.json (gitignored).
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const outPath = join(root, "godot", "tests", "battle_parity.json");
const SEEDS = 10;
const SCENARIOS = Number(process.argv.find((a) => a.startsWith("--n="))?.slice(4) ?? 120);

const entrySource = `
  import { Battle } from "./src/core/battle.ts";
  import { Rng } from "./src/core/rng.ts";
  import { HEROES } from "./src/core/data.ts";
  import { createState } from "./src/core/game.ts";

  const pick = new Rng(424242);
  const tiers = [8, 20, 35, 55, 80, 110, 150];
  const out = [];
  for (let n = 0; n < ${SCENARIOS}; n++) {
    const stage = tiers[n % tiers.length];
    const lvl = Math.max(5, Math.round(stage * 0.75 + 8 + pick.int(-6, 6)));
    const rank = Math.min(9, Math.floor(lvl / 20));
    const pool = HEROES.map((h) => h.id);
    const team = [];
    while (team.length < 5) { const id = pool[pick.int(0, pool.length - 1)]; if (!team.includes(id)) team.push(id); }
    const star = pick.int(0, 2);
    const stance = pick.int(0, 2);
    const heroes = {};
    for (const id of team) heroes[id] = { level: lvl, star, rank, shards: 0, stance, investedGold: 0, investedDew: 0 };
    let wins = 0, time = 0, alive = 0;
    for (let k = 0; k < ${SEEDS}; k++) {
      const s = createState(1000 + n, 1766200000000);
      s.heroes = JSON.parse(JSON.stringify(heroes));
      s.team = [...team];
      s.stage = stage; s.cleared = stage - 1; s.maxCleared = stage - 1;
      const b = new Battle(s, stage, new Rng(7000 + n * 31 + k));
      const r = b.runToEnd();
      if (r === "win") wins++;
      time += b.t;
      alive += b.allies.filter((a) => a.alive).length;
    }
    out.push({ n, stage, level: lvl, rank, star, stance, team, heroes, tsWins: wins / ${SEEDS}, tsTime: time / ${SEEDS}, tsAlive: alive / ${SEEDS} });
  }
  export const scenarios = out;
`;

const res = await build({
  stdin: { contents: entrySource, resolveDir: root, sourcefile: "battle-parity-entry.ts", loader: "ts" },
  bundle: true, write: false, platform: "node", format: "esm", logLevel: "error",
});
const code = res.outputFiles[0].text;
const mod = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, JSON.stringify({ seeds: SEEDS, scenarios: mod.scenarios }));
console.log(`battle-parity: wrote ${mod.scenarios.length} scenarios -> ${outPath}`);
