import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const readJson = (rel: string) => JSON.parse(readFileSync(join(root, rel), "utf8"));

describe("Engine-First Godot 4 architecture integrity", () => {
  it("contains required Godot 4 project, scenes, shaders, and core scripts", () => {
    const required = [
      "godot/project.godot",
      "godot/default_bus_layout.tres",
      "godot/scenes/main.tscn",
      "godot/scenes/arena_3d.tscn",
      "godot/shaders/live_unit.gdshader",
      "godot/shaders/shockwave.gdshader",
      "godot/shaders/arena_floor.gdshader",
      "godot/scripts/core/rng.gd",
      "godot/scripts/core/data_store.gd",
      "godot/scripts/core/formulas.gd",
      "godot/scripts/core/battle_engine.gd",
      "godot/scripts/core/save_manager.gd",
      "godot/scripts/core/game_session.gd",
      "godot/scripts/platform/asset_pack_manager.gd",
      "godot/scripts/platform/audio_manager.gd",
      "godot/scripts/platform/network_transport.gd",
      "godot/scripts/platform/perf_monitor.gd",
      "godot/scripts/scene/arena_3d.gd",
      "godot/scripts/scene/unit_3d.gd",
      "godot/scripts/scene/artifact_descent.gd",
      "godot/scripts/scene/vfx_manager.gd",
      "godot/scripts/scene/hud_controller.gd",
      "godot/tests/run_tests.gd",
      "docs/ARCHITECTURE.md",
      "start_native.bat",
    ];
    for (const rel of required) {
      expect(existsSync(join(root, rel)), `missing ${rel}`).toBe(true);
    }
  });

  it("keeps godot/data/*.json strictly synchronized with canonical src/data/*.json", () => {
    for (const file of ["heroes.json", "skills.json", "world.json", "synergy.json", "poses.json"]) {
      const canonical = readJson(`src/data/${file}`);
      const synced = readJson(`godot/data/${file}`);
      expect(synced, `godot/data/${file} drifted from src/data/${file}; run npm run native:sync`).toEqual(canonical);
    }
  });

  it("exports canonical core balance/traits/formations/stances/divine/encounter tables and valid asset_packs manifest", () => {
    for (const file of ["balance.json", "traits.json", "formations.json", "stances.json", "divine.json", "enemy_moves.json", "boss_kits.json", "encounters.json"]) {
      const parsed = readJson(`godot/data/${file}`);
      expect(Object.keys(parsed).length, `empty godot/data/${file}`).toBeGreaterThan(0);
    }

    const packs = readJson("godot/data/asset_packs.json");
    expect(packs.deliveryModel).toBe("local-pck-delta");
    expect(packs.packs.length).toBe(7);
    const modelsPack = packs.packs.find((p: { id: string }) => p.id === "models_3d_pack");
    expect(modelsPack).toBeDefined();
    expect(modelsPack.fileCount).toBe(5);
    for (const f of modelsPack.files) {
      expect(f.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  });
});
