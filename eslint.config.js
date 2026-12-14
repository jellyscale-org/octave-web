import js from "@eslint/js";
import { defineConfig, globalIgnores } from "eslint/config";
import compat from "eslint-plugin-compat";
import tseslint from "typescript-eslint";
import { resolveBrowserFloor } from "./tools/browser-floor.mjs";

const { browsers } = resolveBrowserFloor();
import {
  boundaryRules,
  keptColorStorageRules,
  linkGuardRules,
  mediaClientRules,
  pageKeyImporters,
  pageKeyImportRules,
  pageKeyStorageRules,
  preferenceStorageRules,
  serverClientRules,
  tabMessageRules,
  tabPlaceStorageRules,
} from "./eslint.boundary.js";

export default defineConfig(
  globalIgnores(["dist", "dist-probe", "dist-release", "dist-preview", "test-results", "playwright-report", "tools"]),
  // No eslint-disable comments: an exception to a rule is made here, where review sees it.
  { linterOptions: { noInlineConfig: true } },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    rules: {
      "no-nested-ternary": "error",
      "@typescript-eslint/no-non-null-assertion": "error",
    },
  },
  // Only shipped code must work in every browser in the floor.
  {
    files: ["src/**/*.{ts,tsx}"],
    plugins: { compat },
    rules: { "compat/compat": "error" },
    settings: { browsers },
  },
  // Everything that can ship. Tests and check scripts attack and fetch on purpose.
  {
    ignores: ["e2e/**", "budgets/**"],
    // The eval rules only see these names when ESLint knows they are globals.
    languageOptions: { globals: { window: "readonly", setTimeout: "readonly", setInterval: "readonly" } },
    rules: boundaryRules,
  },
  { ignores: ["e2e/**", "budgets/**", ...pageKeyImporters], rules: pageKeyImportRules },
  { files: ["src/data/preferences.ts"], rules: preferenceStorageRules },
  { files: ["src/data/keptColors.ts"], rules: keptColorStorageRules },
  { files: ["src/data/tabPlaces.ts"], rules: tabPlaceStorageRules },
  { files: ["src/signIn/pageKey.ts"], rules: pageKeyStorageRules },
  { files: ["src/signIn/client.ts"], rules: serverClientRules },
  { files: ["src/player/mediaFetch.ts"], rules: mediaClientRules },
  { files: ["src/player/linkGuard.ts"], rules: linkGuardRules },
  { files: ["src/data/otherTabs.ts"], rules: tabMessageRules },
);
