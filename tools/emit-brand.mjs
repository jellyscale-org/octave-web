import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

import { root } from "./token-source.mjs";

const brand = join(root, "design/brand");

function attributes(text) {
  const result = {};
  for (const match of text.matchAll(/([a-z-]+)="([^"]*)"/g)) result[match[1]] = match[2];
  return result;
}

function readSvg(path) {
  const content = readFileSync(path, "utf8");
  const viewBox = /viewBox="([^"]+)"/.exec(content)?.[1];
  if (!viewBox) throw new Error(`${path} has no viewBox`);
  const [minX, minY, width, height] = viewBox.split(/\s+/).map(Number);
  const paths = [...content.matchAll(/<path\s+([^>]+)\/>/g)].map((match) => attributes(match[1]));
  if (paths.length === 0) throw new Error(`${path} has no paths`);
  return { minX, minY, width, height, paths, content };
}

export function renderBrand() {
  const outputs = [];
  const icons = readdirSync(join(brand, "icons")).filter((name) => name.endsWith(".svg")).sort();
  for (const filename of icons) {
    const name = filename.replace(/\.svg$/, "");
    const svg = readSvg(join(brand, "icons", filename));
    outputs.push({ path: `public/icons/${filename}`, content: svg.content });
  }
  const wordmark = readSvg(join(brand, "wordmark.svg"));
  outputs.push({ path: "public/wordmark.svg", content: wordmark.content });
  return outputs;
}
