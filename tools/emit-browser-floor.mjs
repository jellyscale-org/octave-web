import { writeFileSync } from "node:fs";
import { resolveBrowserFloor } from "./browser-floor.mjs";

const output = process.argv[2];
if (!output) throw new Error("usage: emit-browser-floor.mjs OUT");

writeFileSync(output, `${JSON.stringify(resolveBrowserFloor(), null, 2)}\n`);
