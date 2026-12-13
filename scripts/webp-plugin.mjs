// Build step: every PNG under public/assets ships as WebP. The art pipeline keeps writing PNGs (and
// scripts/check-assets.mjs keeps checking them); only the built copy in dist/assets is converted, so new art
// is picked up by the next `npm run build` with no extra step. The code asks for `.webp` in production builds
// (src/ui/art.ts). Converted files are cached by content hash in node_modules/.cache/webp.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

// sharp is a native package and is only needed by `npm run build`, so it is loaded on first use. That keeps
// `npm run dev` and the tests working on a checkout where it is missing (e.g. pulled without `npm install`).
let sharpLib;
async function loadSharp() {
  if (!sharpLib) {
    try { sharpLib = (await import("sharp")).default; }
    catch (e) {
      throw new Error(
        "webp-assets: could not load the 'sharp' package, which the build uses to convert images to WebP.\n" +
        "Run `npm install` in the project folder, then build again.\n(" + (e?.message ?? e) + ")",
      );
    }
  }
  return sharpLib;
}

const walk = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? walk(join(dir, e.name)) : e.name.endsWith(".png") ? [join(dir, e.name)] : [],
  );

/** lossy WebP with a high-quality alpha channel; falls back to lossless WebP when that is smaller (tiny icons) */
export async function toWebp(png) {
  const sharp = await loadSharp();
  const lossy = await sharp(png).webp({ quality: 82, alphaQuality: 90, effort: 4 }).toBuffer();
  if (lossy.length <= png.length) return lossy;
  const lossless = await sharp(png).webp({ lossless: true, effort: 6 }).toBuffer();
  return lossless.length < lossy.length ? lossless : lossy;
}

export function webpAssets() {
  let outDir = "dist";
  let root = process.cwd();
  return {
    name: "webp-assets",
    apply: "build",
    configResolved(c) { root = c.root; outDir = resolve(c.root, c.build.outDir); },
    closeBundle: { sequential: true, async handler() {
      const dir = join(outDir, "assets");
      if (!existsSync(dir)) return;
      await loadSharp();
      const cache = join(root, "node_modules/.cache/webp");
      mkdirSync(cache, { recursive: true });
      let before = 0, after = 0;
      for (const file of walk(dir)) {
        const png = readFileSync(file);
        const key = join(cache, `${createHash("sha256").update(png).digest("hex")}.webp`);
        const webp = existsSync(key) ? readFileSync(key) : await toWebp(png);
        if (!existsSync(key)) writeFileSync(key, webp);
        writeFileSync(file.replace(/\.png$/, ".webp"), webp);
        rmSync(file);
        before += png.length; after += webp.length;
      }
      console.log(`webp-assets: ${(before / 1e6).toFixed(1)} MB of PNG -> ${(after / 1e6).toFixed(1)} MB of WebP`);
    } },
  };
}
