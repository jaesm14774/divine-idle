// Runs the Godot 4 auto-playtest suite headless: the gameplay bot (every hero / skill / stance / boss / mode,
// plus an hours-long fuzzed session) and the UI fuzz (presses every HUD button while battles run).
// Fails on any bot PROBLEM line or any engine SCRIPT ERROR / ERROR output.
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireGodotBinary } from "./godot-cli.mjs";
import { syncGodotProject } from "./sync-godot-assets.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");
const hours = process.argv.find((a) => a.startsWith("--hours="))?.slice(8) ?? "3";

await syncGodotProject({ silent: true });
const godotBin = requireGodotBinary({ console: true });

let failed = false;
for (const [label, script, extra] of [
  ["gameplay bot", "res://tests/playtest_bot.gd", ["--", `--hours=${hours}`]],
  ["ui fuzz", "res://tests/playtest_ui.gd", []],
]) {
  console.log(`playtest: ${label}`);
  const res = spawnSync(godotBin, ["--headless", "--path", godotDir, "--script", script, ...extra], { encoding: "utf8", maxBuffer: 1 << 28 });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  process.stdout.write(out);
  const bad = out.split(/\r?\n/).filter((l) => /SCRIPT ERROR|^ERROR:|PROBLEM:|Parse Error/.test(l));
  if (res.status !== 0 || bad.length) {
    failed = true;
    console.error(`playtest: ${label} FAILED (exit ${res.status}, ${bad.length} error line(s))`);
  }
}
process.exit(failed ? 1 : 0);
