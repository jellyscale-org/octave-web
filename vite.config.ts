import { cpSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { breakpointConditions } from "./breakpoints.ts";
import { contentSecurityPolicy } from "./security-policy.ts";

// A sample build serves the generated test films from its own folder; a release build has none.
function testFilms(): Plugin {
  const films = fileURLToPath(new URL("./e2e/films/out/", import.meta.url));
  return {
    name: "octave-test-films",
    apply: "build",
    writeBundle(options) {
      if (process.env.VITE_SAMPLE_DATA !== "true" || !existsSync(films) || !options.dir) return;
      cpSync(films, `${options.dir}/films`, { recursive: true });
    },
  };
}

// Assets are written out even when the module importing them is dropped, so a release build
// resolves the invented sample pictures to nothing instead.
function withoutSampleArt(): Plugin {
  const nothing = "\0octave-no-sample-art";
  return {
    name: "octave-without-sample-art",
    apply: "build",
    enforce: "pre",
    resolveId(source) {
      if (process.env.VITE_SAMPLE_DATA === "true" || !source.includes("/sample-art/")) return null;
      return nothing;
    },
    load(id) {
      return id === nothing ? "export default \"\";" : null;
    },
  };
}

export default defineConfig({
  // Relative asset addresses: one build serves "/" or a prefix.
  base: "./",
  define: {
    // The release build stamps its own version (see release/build.sh); anything else is a development build.
    __OCTAVE_VERSION__: JSON.stringify(process.env.OCTAVE_VERSION ?? "development"),
  },
  plugins: [react(), breakpointConditions(), testFilms(), withoutSampleArt()],
  build: {
    // The sample modules are invented data: a release build must not carry them.
    rollupOptions: {
      treeshake: {
        moduleSideEffects: (id) => !id.endsWith("/src/data/sample.ts") && !id.endsWith("/src/data/sampleDevices.ts"),
      },
    },
    // The policy allows no data: addresses.
    assetsInlineLimit: 0,
    // The polyfill calls fetch, and both promised browsers preload modules natively.
    modulePreload: { polyfill: false },
  },
  // Preview only: the dev server needs inline scripts and styles for hot reload.
  preview: {
    host: "127.0.0.1",
    strictPort: true,
    // Development only: OCTAVE_DEV_API (such as http://127.0.0.1:8420) forwards /api to a local
    // jellyscale. The dev server shows sample data, so try the real server on a preview of a release build.
    proxy: process.env.OCTAVE_DEV_API ? { "/api": process.env.OCTAVE_DEV_API } : undefined,
    headers: { "Content-Security-Policy": contentSecurityPolicy, "Referrer-Policy": "no-referrer" },
  },
});
