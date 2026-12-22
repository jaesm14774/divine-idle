// Builds installable native packages with Godot's export presets (godot/export_presets.cfg).
//   npm run native:export                 -> Windows + Linux release builds
//   npm run native:export -- android      -> Android APK (needs the Android SDK and a keystore, see docs/ARCHITECTURE.md §4)
//   npm run native:export -- windows --debug
// Output goes to godot/builds/<platform>/ (git-ignored). Needs the Godot 4.8 export templates installed.
import { spawnSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { requireGodotBinary } from "./godot-cli.mjs";
import { syncGodotProject } from "./sync-godot-assets.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");
const TARGETS = {
  windows: { preset: "Windows Desktop", out: "builds/windows/DivineIdle.exe" },
  linux: { preset: "Linux", out: "builds/linux/DivineIdle.x86_64" },
  android: { preset: "Android", out: "builds/android/DivineIdle.apk" },
};
const args = process.argv.slice(2);
const debug = args.includes("--debug");
const wanted = args.filter((a) => !a.startsWith("--"));
const targets = wanted.length ? wanted : ["windows", "linux"];

await syncGodotProject({ silent: true });
const godotBin = requireGodotBinary({ console: true });
// Fresh checkouts have no import cache yet; exporting without it ships missing textures.
spawnSync(godotBin, ["--headless", "--path", godotDir, "--import"], { stdio: "ignore" });

let failed = false;
for (const name of targets) {
  const t = TARGETS[name];
  if (!t) {
    console.error(`export: unknown target "${name}" (use ${Object.keys(TARGETS).join(", ")})`);
    failed = true;
    continue;
  }
  mkdirSync(join(godotDir, dirname(t.out)), { recursive: true });
  const mode = debug ? "--export-debug" : "--export-release";
  console.log(`export: ${t.preset} -> godot/${t.out}`);
  const res = spawnSync(godotBin, ["--headless", "--path", godotDir, mode, t.preset, t.out], { encoding: "utf8", maxBuffer: 1 << 26 });
  const out = `${res.stdout ?? ""}${res.stderr ?? ""}`;
  const bad = out.split(/\r?\n/).filter((l) => /SCRIPT ERROR|^ERROR:|Parse Error/.test(l));
  if (res.status !== 0 || bad.length) {
    process.stdout.write(out);
    console.error(`export: ${t.preset} FAILED (exit ${res.status})`);
    failed = true;
  }
}
process.exit(failed ? 1 : 0);
