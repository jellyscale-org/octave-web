// First load of the signed-out page and Home: at most 200 kB of compressed scripts and styles. It leaves out the title
// page and Settings, which Home fetches ahead once it is drawn.
// It reads dist/ as built: build for release first, because a sample build is smaller than what ships.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const limit = 200_000;
const built = fileURLToPath(new URL("../dist/", import.meta.url));

// The first load is what index.html names: the entry, its preloaded imports and styles. Chunks loaded later, the title
// page, Settings, the player and hls.js among them, are listed apart so the split stays in view.
const page = readFileSync(join(built, "index.html"), "utf8");
const firstLoad = [...page.matchAll(/(?:src|href)="\.\/(assets\/[^"]+\.(?:js|css))"/g)].map((match) => match[1] ?? "");
if (firstLoad.length === 0) throw new Error("No built scripts or styles; build first");

const everything = readdirSync(join(built, "assets"), { encoding: "utf8" })
  .filter((file) => /\.(js|css)$/.test(file))
  .map((file) => `assets/${file}`);
const later = everything.filter((file) => !firstLoad.includes(file));

const gzipped = (files: string[]) => files.reduce((sum, file) => sum + gzipSync(readFileSync(join(built, file))).byteLength, 0);
const total = gzipped(firstLoad);
console.log(`First load: ${(total / 1000).toFixed(1)} kB gzip of ${limit / 1000} kB, leaving out the title page and Settings, which Home fetches ahead (${firstLoad.join(", ")})`);
console.log(`Loaded later: ${(gzipped(later) / 1000).toFixed(1)} kB gzip (${later.join(", ")})`);

// Fonts are outside this limit; their size is shown so it stays in view. The browser fetches only the subsets a page uses.
const fonts = readdirSync(built, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".woff2"));
const fontBytes = fonts.reduce((sum, file) => sum + readFileSync(join(built, file)).byteLength, 0);
console.log(`Fonts, all subsets: ${(fontBytes / 1000).toFixed(1)} kB (not counted in the limit)`);
if (total > limit) process.exit(1);
