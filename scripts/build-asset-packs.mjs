// Rebuilds godot/data/asset_packs.json (logical asset packs with per-file SHA-256, used by
// AssetPackManager.compute_delta for delta updates) from the files in godot/assets/.
// godot/data/*.json and godot/assets/ are the single source of truth; nothing is generated from TypeScript.
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");
const assetsDir = join(godotDir, "assets");

function walkFiles(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function packIdForRelPath(rel) {
  const top = rel.split("/")[0];
  if (top === "heroes") return "heroes_pack";
  if (top === "enemies") return "enemies_pack";
  if (top === "skills") return "skills_pack";
  if (top === "bg") return "chapters_pack";
  if (top === "models") return "models_3d_pack";
  if (top === "pets" || top === "mounts" || top === "gear") return "companions_pack";
  return "core_ui_pack";
}

export function buildAssetPacks({ silent = false, write = true } = {}) {
  const packs = {};
  let totalBytes = 0;
  for (const full of walkFiles(assetsDir)) {
    const rel = relative(assetsDir, full).replaceAll("\\", "/");
    if (rel === "manifest.json" || rel.endsWith(".import")) continue;
    const buf = readFileSync(full);
    const packId = packIdForRelPath(rel);
    (packs[packId] ??= { id: packId, bytes: 0, files: [] }).files.push({
      path: `res://assets/${rel}`,
      rel,
      bytes: buf.length,
      sha256: createHash("sha256").update(buf).digest("hex"),
    });
    packs[packId].bytes += buf.length;
    totalBytes += buf.length;
  }
  const packList = Object.values(packs)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => {
      p.files.sort((a, b) => a.rel.localeCompare(b.rel));
      const h = createHash("sha256");
      for (const f of p.files) h.update(`${f.rel}:${f.sha256}\n`);
      return { id: p.id, fileCount: p.files.length, bytes: p.bytes, packHash: h.digest("hex"), files: p.files };
    });
  const overall = createHash("sha256");
  for (const p of packList) overall.update(`${p.id}:${p.packHash}\n`);
  const manifest = {
    schemaVersion: 1,
    deliveryModel: "local-pck-delta",
    totalFiles: packList.reduce((acc, p) => acc + p.fileCount, 0),
    totalBytes,
    overallHash: overall.digest("hex"),
    packs: packList,
  };
  manifest.text = `${JSON.stringify(manifest, null, 2)}\n`;
  if (write) writeFileSync(join(godotDir, "data", "asset_packs.json"), manifest.text, "utf8");
  if (!silent) {
    console.log(`asset-packs: ${manifest.totalFiles} files in ${packList.length} packs (${(totalBytes / 1048576).toFixed(2)} MB, hash ${manifest.overallHash.slice(0, 12)})`);
  }
  return manifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) buildAssetPacks();
