import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vite";
import appConfig from "../../vite.config.ts";

export default mergeConfig(
  appConfig,
  defineConfig({
    root: fileURLToPath(new URL(".", import.meta.url)),
    build: { outDir: fileURLToPath(new URL("../../dist-probe", import.meta.url)), emptyOutDir: true },
  }),
);
