// Runs the Godot 4 headless verification suite (core + golden regression vectors + save v11 + asset packs + 3D scenes).
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireGodotBinary } from "./godot-cli.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");


const godotBin = requireGodotBinary({ console: true });
console.log(`godot-test: using ${godotBin}`);

// Ensure Godot's global_script_class_cache.cfg & resource imports exist on fresh checkouts / CI
const classCachePath = join(godotDir, ".godot", "global_script_class_cache.cfg");
if (!existsSync(classCachePath)) {
  console.log("godot-test: warming Godot 4 class cache & imports (--headless --import)...");
  const imp = spawnSync(godotBin, ["--headless", "--path", godotDir, "--import"], {
    stdio: "inherit",
    encoding: "utf8",
  });
  if (imp.status !== 0) {
    console.error("godot-test: --import failed with code", imp.status);
    process.exit(imp.status ?? 1);
  }
}

// run_tests.gd: core, golden vectors, saves, packs, scenes. replay_check.gd: every battle reproduces from its
// replay record after a JSON round trip (what server-side verification relies on), and tampering is caught.
let status = 0;
for (const script of ["res://tests/run_tests.gd", "res://tests/replay_check.gd", "res://tests/advisor_check.gd", "res://tests/puzzle_check.gd", "res://tests/horde_check.gd", "res://tests/shop_check.gd", "res://tests/weekly_check.gd", "res://tests/save_check_test.gd", "res://tests/loss_hint_check.gd"]) {
  const res = spawnSync(godotBin, ["--headless", "--path", godotDir, "--script", script], { stdio: "inherit", encoding: "utf8" });
  if (res.error) {
    console.error("godot-test: failed to spawn Godot:", res.error);
    process.exit(1);
  }
  if (res.status !== 0) status = res.status ?? 1;
}
process.exit(status);
