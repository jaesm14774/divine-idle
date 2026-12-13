// 神器降臨 models: the five glTF files made by scripts/blender/artifacts.py exist, are valid binary glTF, stay small,
// and the offline cache keeps them like the rest of the art.
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ARTIFACT_FACTIONS, artifactUrl } from "../src/ui/vfx/cinema3d";
// @ts-expect-error plain JS build script without type declarations
import { serviceWorker } from "../scripts/sw-plugin.mjs";

const file = (f: string) => join(__dirname, "..", "public", artifactUrl(f as never).replace("./", ""));

describe("神器 models", () => {
  it("covers every faction", () => {
    expect([...ARTIFACT_FACTIONS].sort()).toEqual(["fan", "tian", "xuan", "yao", "you"]);
  });
  for (const f of ARTIFACT_FACTIONS) {
    it(`${f} is a binary glTF 2.0 with meshes and materials, under 400 KB`, () => {
      const buf = readFileSync(file(f));
      expect(buf.subarray(0, 4).toString("ascii")).toBe("glTF");
      expect(buf.readUInt32LE(4)).toBe(2);
      expect(statSync(file(f)).size).toBeLessThan(400 * 1024);
      const jsonLen = buf.readUInt32LE(12);
      const gltf = JSON.parse(buf.subarray(20, 20 + jsonLen).toString("utf8"));
      expect(gltf.meshes.length).toBeGreaterThan(3);
      expect(gltf.materials.length).toBeGreaterThan(1);
      expect(gltf.materials.some((m: { emissiveFactor?: number[] }) => (m.emissiveFactor ?? [0, 0, 0]).some((x) => x > 0))).toBe(true);
    });
  }
  it("is cached by the service worker like other art", () => {
    const src: string = serviceWorker(["index.html", "assets/models/artifact_tian.glb"], () => Buffer.from("x"));
    expect(src).toContain("glb");
  });
});
