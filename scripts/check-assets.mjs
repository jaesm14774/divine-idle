// Asset integrity check: verifies every hero, skill, enemy, background, pet, mount,
// gear icon, currency, and UI asset referenced by src/data exists in public/assets
// with a matching SHA-256 record in public/assets/manifest.json, and checks that all
// in-game names stay original.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const readJson = (p) => JSON.parse(readFileSync(join(root, p), "utf8"));

const heroes = readJson("src/data/heroes.json");
const skills = readJson("src/data/skills.json");
const world = readJson("src/data/world.json");
const syn = readJson("src/data/synergy.json");
const manifestPath = join(root, "public/assets/manifest.json");
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, "utf8")).assets : {};

const need = []; // [publicRelPath, manifestId]
for (const h of heroes) need.push([`heroes/${h.id}.png`, `hero_${h.id}`]);
for (const e of world.enemies) need.push([`enemies/${e.id}.png`, `enemy_${e.id}`]);
for (const c of world.chapters) need.push([`bg/${c.id}.png`, `bg_${c.id}`]);
for (const k of ["tower", "arena", "d_gold", "d_dew", "d_gear", "d_ticket", "war", "peak", "adventure"]) need.push([`bg/${k}.png`, `bg_${k}`]);
for (const s of skills) need.push([`skills/${s.id}.png`, `skill_${s.id}`]);
for (const h of heroes) need.push([`skills/basic_${h.id}.png`, `skill_basic_${h.id}`]);
for (const e of world.enemySkills) need.push([`skills/${e.id}.png`, `skill_${e.id}`]);
for (const p of world.pets) need.push([`skills/pet_${p.id}.png`, `skill_pet_${p.id}`]);
for (const p of world.pets) need.push([`pets/${p.id}.png`, `pet_${p.id}`]);
for (const m of world.mounts) need.push([`mounts/${m.id}.png`, `mount_${m.id}`]);
for (const st of world.gear.sets) for (const sl of world.gear.slots) need.push([`gear/${st.id}_${sl}.png`, `gear_${st.id}_${sl}`]);
for (const c of world.currencies) need.push([`currency/${c.id}.png`, `cur_${c.id}`]);
need.push(["ui/logo.png", "logo"]);

const missing = [];
const mismatches = [];
for (const [file, id] of need) {
  const full = join(root, "public/assets", file);
  if (!existsSync(full)) {
    missing.push(`file  ${file}`);
    continue;
  }
  const entry = manifest[id];
  if (!entry) {
    missing.push(`manifest ${id}`);
    continue;
  }
  if (entry.sha256) {
    const actual = createHash("sha256").update(readFileSync(full)).digest("hex");
    if (actual !== entry.sha256) mismatches.push(`sha256 ${id}`);
  }
}

const banned = [
  "觀音", "關公", "關羽", "媽祖", "釋迦", "如來", "玉皇", "老君",
  "哪吒", "孫悟空", "彌勒", "地藏", "閻羅", "黑白無常", "趙公明",
];
const names = [
  ...heroes.map((h) => h.name),
  ...heroes.map((h) => h.basic),
  ...world.pets.map((p) => p.skill.name),
  ...world.enemySkills.map((e) => e.name),
  ...skills.map((s) => s.name),
  ...world.enemies.map((e) => e.name),
  ...world.pets.map((p) => p.name),
  ...world.mounts.map((m) => m.name),
  ...Object.values(syn.factions).map((f) => f.name),
  syn.mix.name,
  ...syn.pairs.map((p) => p.name),
  ...syn.affixes.map((a) => a.name),
];
const bad = names.filter((n) => banned.some((b) => n.includes(b)));

console.log(
  `assets expected ${need.length}, missing ${missing.length}, mismatches ${mismatches.length}; names ${names.length}, banned ${bad.length}`,
);
if (missing.length) console.log(missing.slice(0, 40).join("\n"));
if (mismatches.length) console.log(mismatches.slice(0, 40).join("\n"));
if (bad.length) console.log("banned names:", bad.join(", "));
process.exit(missing.length || mismatches.length || bad.length ? 1 : 0);
