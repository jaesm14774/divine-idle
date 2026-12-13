import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { art } from "../src/ui/art";

const walk = (d: string): string[] =>
  readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : e.name.endsWith(".ts") ? [join(d, e.name)] : []));

describe("art URLs", () => {
  it("point at the PNG originals outside production builds", () => {
    expect(art("heroes", "h_wukong")).toBe("./assets/heroes/h_wukong.png");
  });
  it("are all built by art(), so production builds get the WebP copies", () => {
    // a hard-coded ./assets/....png would 404 in a build, where only .webp files ship
    const offenders = walk("src/ui").filter((f) => /["'`]\.\/assets\/[^"'`]*\.png/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});
