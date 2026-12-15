import { readFileSync } from "node:fs";
import { join } from "node:path";

import { root } from "./token-source.mjs";

const header = "/* Generated from design/fonts/ by tools/generate.mjs. Do not edit. */\n";
const manifest = JSON.parse(readFileSync(join(root, "design/fonts/manifest.json"), "utf8"));

function faceBlock(face) {
  return Object.entries(face.files)
    .map(
      ([subset]) => `@font-face {
  font-family: "${face.name}";
  font-style: normal;
  font-weight: ${face.weight};
  font-display: swap;
  src: url("/fonts/${face.id}/${subset}.woff2") format("woff2");
  unicode-range: ${manifest.ranges[subset]};
}`,
    )
    .join("\n\n");
}

function fallbackBlock(name, metrics) {
  return `@font-face {
  font-family: "${name} Fallback";
  src: local("Arial");
  size-adjust: ${metrics.sizeAdjust}%;
  ascent-override: ${metrics.ascentOverride}%;
  descent-override: ${metrics.descentOverride}%;
  line-gap-override: ${metrics.lineGapOverride}%;
}`;
}

export function renderFonts() {
  const fallbacks = new Map();
  for (const face of manifest.faces) fallbacks.set(face.name, face.fallback);
  const blocks = manifest.faces.map(faceBlock);
  for (const [name, metrics] of fallbacks) blocks.push(fallbackBlock(name, metrics));
  return `${header}${blocks.join("\n\n")}\n`;
}
