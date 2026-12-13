// Game art URLs. The art lives as PNG in public/assets; production builds ship it as WebP
// (scripts/webp-plugin.mjs), the dev server and tests use the PNG originals.
export const IMG_EXT: "png" | "webp" = import.meta.env.PROD ? "webp" : "png";
export const art = (cat: string, id: string): string => `./assets/${cat}/${id}.${IMG_EXT}`;
