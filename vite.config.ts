import { defineConfig } from "vite";
import { webpAssets } from "./scripts/webp-plugin.mjs";
import { offlineCache } from "./scripts/sw-plugin.mjs";
export default defineConfig({
  base: "./",
  plugins: [webpAssets(), offlineCache()],
  build: {
    // three.js (~560 kB) is the one big chunk, and it is loaded after the game has started
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      output: {
        // three.js is only reached through the lazily loaded WebGL layer (src/ui/vfx/layer3d.ts); keeping it in its
        // own chunk also lets browsers keep it cached when only the game code changes
        manualChunks(id: string) { if (id.includes("/node_modules/three/")) return "three"; },
      },
    },
  },
  test: { include: ["tests/**/*.test.ts"] },
} as never);
