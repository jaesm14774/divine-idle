// Copies the slice assets listed in godot/assets/manifest.json from
// public/assets (single source of truth) into godot/assets so Godot can
// import them as res:// resources. Run from the repo root:
//   node godot/tools/sync_assets.mjs
// Copied PNGs are git-ignored (godot/.gitignore); CI runs this before
// import/export. Full 43MB asset set is intentionally not synced yet.
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const godotDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const repoRoot = join(godotDir, "..");
const manifest = JSON.parse(readFileSync(join(godotDir, "assets/manifest.json"), "utf8"));
let copied = 0;
for (const a of manifest.assets) {
  const src = join(repoRoot, a.source);
  const dst = join(godotDir, a.dest);
  if (!existsSync(src)) {
    console.error(`missing source asset: ${a.source}`);
    process.exit(1);
  }
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
  copied++;
}
console.log(`synced ${copied} assets into godot/assets`);
