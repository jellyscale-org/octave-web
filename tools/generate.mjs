import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { findAmbientFailures, renderAmbientTokens } from "./ambient.mjs";
import { renderAmbientHueCases } from "./ambient-hue.mjs";
import { checkColorPairs } from "./contrast.mjs";
import { renderBrand } from "./emit-brand.mjs";
import { renderBreakpoints } from "./emit-breakpoints.mjs";
import { renderContractModels } from "./emit-contract.mjs";
import { renderCss } from "./emit-css.mjs";
import { renderFonts } from "./emit-fonts.mjs";
import { renderWebWords } from "./emit-words-web.mjs";
import { readJson, readPairs, resolveFor, root } from "./token-source.mjs";
import { checkContractWords, wordEntries } from "./word-source.mjs";

const contrastConfigs = ["phone", "tablet", "tv", "desktop"].flatMap((formFactor) =>
  ["standard", "more"].map((contrast) => ({ label: `${formFactor} ${contrast}`, formFactor, contrast })),
);

export function buildOutputs() {
  const words = wordEntries();
  return [
    renderAmbientTokens(),
    renderAmbientHueCases(),
    { path: "src/tokens.css", content: renderCss() },
    renderBreakpoints(),
    { path: "src/fonts.css", content: renderFonts() },
    { path: "src/words.ts", content: renderWebWords(words) },
    ...renderBrand(),
    ...renderContractModels(),
  ];
}

export function findStale(outputs, read) {
  return outputs.filter(({ path, content }) => read(join(root, path)) !== content).map(({ path }) => path);
}

export function findContrastFailures(pairs = readPairs()) {
  const configs = contrastConfigs.map((config) => ({
    label: config.label,
    formFactor: config.formFactor,
    tokens: resolveFor({ ...config, motion: "full" }),
  }));
  return checkColorPairs(pairs, configs);
}

function checkPairs() {
  const failures = [...findContrastFailures(), ...findAmbientFailures()];
  if (failures.length === 0) return true;
  for (const failure of failures) console.error(`contrast: ${failure}`);
  return false;
}

function checkWords() {
  try {
    checkContractWords(readJson("spec/contract/contract.json"), readJson("design/words/reasons.en.json"));
    return true;
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    return false;
  }
}

function writeOutput({ path, content }) {
  const absolute = join(root, path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content);
  console.log(`generated ${path}`);
}

function main() {
  const isCheck = process.argv.includes("--check");
  // The ambient table is a token source for everything else, so it is written first.
  if (!isCheck) writeOutput(renderAmbientTokens());
  if (!checkPairs()) process.exit(1);
  const outputs = buildOutputs();
  if (isCheck) {
    if (!checkWords()) process.exit(1);
    const stale = findStale(outputs, (path) => readFileSync(path, "utf8"));
    if (stale.length === 0) {
      console.log(`generate --check: ${outputs.length} generated files are current`);
      return;
    }
    for (const path of stale) console.error(`stale generated file: ${path}`);
    process.exit(1);
  }
  for (const output of outputs) writeOutput(output);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
