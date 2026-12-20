// Syncs canonical data/assets and launches the Godot 4 native desktop client.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireGodotBinary } from "./godot-cli.mjs";
import { syncGodotProject } from "./sync-godot-assets.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");

await syncGodotProject({ silent: false });
const classCachePath = join(godotDir, ".godot", "global_script_class_cache.cfg");
if (!existsSync(classCachePath)) {
  const consoleBin = requireGodotBinary({ console: true });
  console.log("First-time setup: importing Godot 4 assets & class cache...");
  spawnSync(consoleBin, ["--headless", "--path", godotDir, "--import"], { stdio: "inherit" });
}

const godotBin = requireGodotBinary({ console: false });
console.log(`Launching Divine Idle Native (Godot 4): ${godotBin}`);

const child = spawn(godotBin, ["--path", godotDir], {
  detached: true,
  stdio: "ignore",
});
child.unref();
