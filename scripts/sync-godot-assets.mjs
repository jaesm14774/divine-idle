// Single-Source-of-Truth sync pipeline:
// 1) Copies canonical src/data/*.json -> godot/data/
// 2) Extracts canonical balance, traits, formations, stances, and divine ults from src/core/*.ts -> godot/data/*.json
// 3) Hardlink-syncs public/assets/** -> godot/assets/** (zero extra disk space, gitignored)
// 4) Generates godot/data/asset_packs.json with per-file SHA-256 hashes & logical pack checksums for native delta updates
import { createHash } from "node:crypto";
import {
  copyFileSync, existsSync, linkSync, mkdirSync, readdirSync, readFileSync,
  rmSync, statSync, unlinkSync, writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const godotDir = join(root, "godot");
const godotDataDir = join(godotDir, "data");
const godotAssetsDir = join(godotDir, "assets");

function walkFiles(dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walkFiles(full));
    else out.push(full);
  }
  return out;
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function hardlinkOrCopy(src, dst) {
  mkdirSync(dirname(dst), { recursive: true });
  if (existsSync(dst)) {
    const sStat = statSync(src);
    const dStat = statSync(dst);
    if (sStat.ino === dStat.ino && sStat.dev === dStat.dev && sStat.size === dStat.size) return "linked";
    unlinkSync(dst);
  }
  try {
    linkSync(src, dst);
    return "linked";
  } catch {
    copyFileSync(src, dst);
    return "copied";
  }
}

async function exportCoreTables() {
  const entrySource = `
    import { B, BEATS } from "./src/core/balance.ts";
    import { TRAITS, TRAIT_OF, TN } from "./src/core/traits.ts";
    import { FORMATIONS, DEFAULT_FORMATION } from "./src/core/formation.ts";
    import { ARCHETYPES, HERO_BUILDS, GEAR_SET_TRAITS } from "./src/core/talents.ts";
    import { ULT, ULTS } from "./src/core/divine.ts";
    import { LANES } from "./src/core/lanes.ts";
    import { ENEMY_MOVES, GAZE_NAME } from "./src/core/enemy-moves.ts";
    import { BOSS_KITS, DEFAULT_KIT, BOSS_PHASES } from "./src/core/boss.ts";
    import { waveOf } from "./src/core/encounters.ts";
    import { ENDLESS_FROM } from "./src/core/data.ts";

    // waveOf() is deterministic and periodic (240 stages) once endless, so a 1..480 table covers every stage
    const TABLE_MAX = ENDLESS_FROM + 239;
    const waves = {};
    for (let s = 1; s <= TABLE_MAX; s++) waves[s] = [0, 1, 2].map((w) => waveOf(s, w));

    function stripFunctions(obj) {
      if (Array.isArray(obj)) return obj.map(stripFunctions);
      if (obj && typeof obj === "object") {
        const out = {};
        for (const [k, v] of Object.entries(obj)) {
          if (typeof v === "function") continue;
          out[k] = stripFunctions(v);
        }
        return out;
      }
      return obj;
    }

    export const exported = {
      balance: {
        ...stripFunctions(B),
        endlessToughByChapter: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => B.endlessTough(i)),
        beats: BEATS,
        lanes: LANES,
      },
      traits: { traits: TRAITS, traitOf: TRAIT_OF, numbers: TN },
      formations: { defaultFormation: DEFAULT_FORMATION, formations: FORMATIONS },
      stances: { archetypes: ARCHETYPES, heroBuilds: HERO_BUILDS, gearSetTraits: GEAR_SET_TRAITS },
      divine: { config: ULT, ults: ULTS },
      enemy_moves: { moves: ENEMY_MOVES, gazeName: GAZE_NAME },
      boss_kits: { kits: BOSS_KITS, defaultKit: DEFAULT_KIT, phases: BOSS_PHASES },
      encounters: { tableMax: TABLE_MAX, endlessFrom: ENDLESS_FROM, waves },
    };
  `;

  const result = await build({
    stdin: { contents: entrySource, resolveDir: root, loader: "ts" },
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
  });
  const code = result.outputFiles[0].text;
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
  return mod.exported;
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

export async function syncGodotProject({ silent = false } = {}) {
  mkdirSync(godotDataDir, { recursive: true });
  mkdirSync(godotAssetsDir, { recursive: true });

  // 1) Sync canonical JSON content tables
  const srcDataDir = join(root, "src", "data");
  const jsonFiles = readdirSync(srcDataDir).filter((f) => f.endsWith(".json")).sort();
  for (const f of jsonFiles) {
    copyFileSync(join(srcDataDir, f), join(godotDataDir, f));
  }

  // 2) Export canonical TS core tables as JSON for Godot native core
  const coreTables = await exportCoreTables();
  for (const [name, payload] of Object.entries(coreTables)) {
    writeFileSync(join(godotDataDir, `${name}.json`), `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  }

  // 3) Hardlink-sync canonical art & 3D .glb assets
  const srcAssetsDir = join(root, "public", "assets");
  const srcFiles = walkFiles(srcAssetsDir);
  const expectedRel = new Set();
  const packs = {};
  let totalBytes = 0;
  let linkedCount = 0;
  let copiedCount = 0;

  for (const src of srcFiles) {
    const rel = relative(srcAssetsDir, src).replaceAll("\\", "/");
    expectedRel.add(rel);
    const dst = join(godotAssetsDir, rel);
    const mode = hardlinkOrCopy(src, dst);
    if (mode === "linked") linkedCount++;
    else copiedCount++;

    if (rel === "manifest.json") continue;
    const size = statSync(src).size;
    const sha256 = sha256File(src);
    totalBytes += size;
    const packId = packIdForRelPath(rel);
    (packs[packId] ??= { id: packId, bytes: 0, files: [] }).files.push({
      path: `res://assets/${rel}`,
      rel,
      bytes: size,
      sha256,
    });
    packs[packId].bytes += size;
  }

  // Prune stale files in godot/assets (never deleting Godot .import metadata files)
  for (const dst of walkFiles(godotAssetsDir)) {
    const rel = relative(godotAssetsDir, dst).replaceAll("\\", "/");
    if (rel.endsWith(".import")) continue;
    if (!expectedRel.has(rel)) rmSync(dst, { force: true });
  }

  // 4) Build native local asset pack & delta-patch manifest
  const packList = Object.values(packs)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((p) => {
      p.files.sort((a, b) => a.rel.localeCompare(b.rel));
      const h = createHash("sha256");
      for (const f of p.files) h.update(`${f.rel}:${f.sha256}\n`);
      return {
        id: p.id,
        fileCount: p.files.length,
        bytes: p.bytes,
        packHash: h.digest("hex"),
        files: p.files,
      };
    });

  const overallHash = createHash("sha256");
  for (const p of packList) overallHash.update(`${p.id}:${p.packHash}\n`);

  const packManifest = {
    schemaVersion: 1,
    deliveryModel: "local-pck-delta",
    totalFiles: packList.reduce((acc, p) => acc + p.fileCount, 0),
    totalBytes,
    overallHash: overallHash.digest("hex"),
    packs: packList,
  };
  writeFileSync(join(godotDataDir, "asset_packs.json"), `${JSON.stringify(packManifest, null, 2)}\n`, "utf8");

  if (!silent) {
    console.log(
      `sync-godot: ${jsonFiles.length} data tables + ${Object.keys(coreTables).length} core exports, ` +
      `${srcFiles.length} assets (${linkedCount} hardlinked, ${copiedCount} copied), ` +
      `${packList.length} packs (${(totalBytes / 1024 / 1024).toFixed(2)} MB, hash ${packManifest.overallHash.slice(0, 12)})`,
    );
  }
  return packManifest;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) {
  await syncGodotProject();
}
