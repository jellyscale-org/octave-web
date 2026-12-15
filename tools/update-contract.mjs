import { writeFileSync } from "node:fs";
import { join } from "node:path";

import { readJson, root } from "./token-source.mjs";

const pinPath = "spec/contract/source.json";
const pin = readJson(pinPath);
const [commit = pin.commit] = process.argv.slice(2);
const base = `https://raw.githubusercontent.com/jellyscale-org/jellyscale/${commit}/internal/contract/v1/`;

async function fragment(name) {
  const response = await fetch(`${base}${name}`);
  if (!response.ok) throw new Error(`Cannot read ${name} at ${commit}: HTTP ${response.status}`);
  return response.json();
}

// jellyscale marshals its joined document with Go's encoding/json: object keys
// in byte order and HTML characters escaped. Match it so the pin is the served bytes.
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

function stringify(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026")
    .replace(/\u2028/g, "\\u2028")
    .replace(/\u2029/g, "\\u2029");
}

// Adds each entry of additions to holder[key], refusing a name defined twice,
// as jellyscale's mergeInto does.
function mergeInto(holder, key, additions) {
  if (!additions) return;
  holder[key] ??= {};
  for (const [name, item] of Object.entries(additions)) {
    if (name in holder[key]) throw new Error(`${key} ${name} is defined twice`);
    holder[key][name] = item;
  }
}

// Mirrors jellyscale's mergeDocument: contract.json is the base; every other
// fragment adds its paths method by method, its reasons, actions, schemas and
// security schemes.
function joinFragments(fragments) {
  const document = structuredClone(fragments[0]);
  for (const part of fragments.slice(1)) {
    for (const [path, methods] of Object.entries(part.paths ?? {})) {
      mergeInto(document.paths ?? (document.paths = {}), path, methods);
    }
    mergeInto(document, "x-reasons", part["x-reasons"]);
    mergeInto(document, "x-actions", part["x-actions"]);
    for (const section of ["schemas", "securitySchemes"]) {
      if (!part.components?.[section]) continue;
      document.components ??= {};
      mergeInto(document.components, section, part.components[section]);
    }
  }
  return canonical(document);
}

const fragments = await Promise.all(pin.fragments.map(fragment));
writeFileSync(join(root, "spec/contract/contract.json"), `${stringify(joinFragments(fragments))}\n`);
if (commit !== pin.commit) {
  writeFileSync(join(root, pinPath), `${JSON.stringify({ ...pin, commit }, null, 2)}\n`);
}
console.log(`pinned the contract served at jellyscale ${commit}`);
