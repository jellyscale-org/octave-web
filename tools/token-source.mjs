import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export function readJson(relativePath) {
  return JSON.parse(readFileSync(join(root, relativePath), "utf8"));
}

function flatten(object, prefix, into) {
  for (const [key, value] of Object.entries(object)) {
    if (key.startsWith("$")) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    const isGroup = value && typeof value === "object" && !Array.isArray(value) && !("$value" in value);
    if (isGroup) {
      flatten(value, path, into);
    } else {
      into.set(path, value);
    }
  }
  return into;
}

function collectSources(node) {
  if (Array.isArray(node)) return node.flatMap(collectSources);
  if (!node || typeof node !== "object") return [];
  const sources = [];
  if (typeof node.$ref === "string") sources.push(node.$ref);
  if (Array.isArray(node.sources)) {
    for (const source of node.sources) sources.push(...collectSources(source));
  }
  return sources;
}

function resolveAlias(path, tokens, cache, stack) {
  if (cache.has(path)) return cache.get(path);
  if (stack.has(path)) throw new Error(`Circular token alias at {${path}}`);
  const token = tokens.get(path);
  if (!token || !("$value" in token)) throw new Error(`Unknown token alias {${path}}`);
  stack.add(path);
  const value = resolveValue(token.$value, tokens, cache, stack);
  stack.delete(path);
  cache.set(path, value);
  return value;
}

function resolveValue(value, tokens, cache, stack) {
  if (typeof value === "string") {
    const alias = /^\{([^}]+)\}$/.exec(value);
    return alias ? resolveAlias(alias[1], tokens, cache, stack) : value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => resolveValue(item, tokens, cache, stack));
  }
  if (value && typeof value === "object") {
    const resolved = {};
    for (const [key, item] of Object.entries(value)) {
      resolved[key] = resolveValue(item, tokens, cache, stack);
    }
    return resolved;
  }
  return value;
}

export function resolveFor(config) {
  const resolver = readJson("design/tokens/octave.resolver.json");
  const layers = [
    ...collectSources(resolver.sets.reference),
    ...collectSources(resolver.sets.components),
    ...collectSources(resolver.modifiers.formFactor.contexts[config.formFactor]),
    ...collectSources(resolver.modifiers.contrast.contexts[config.contrast]),
    ...collectSources(resolver.modifiers.motion.contexts[config.motion]),
  ];
  const merged = new Map();
  for (const layer of layers) {
    flatten(readJson(`design/tokens/${layer}`), "", merged);
  }
  // Overrides stand in for whole tokens before aliases resolve, so everything that aliases them follows.
  for (const [path, token] of config.overrides ?? []) merged.set(path, token);
  const cache = new Map();
  const tokens = new Map();
  for (const [path, token] of merged) {
    tokens.set(path, resolveValue(token.$value, merged, cache, new Set()));
  }
  return tokens;
}

export function readPairs() {
  return readJson("design/tokens/contrast-pairs.json");
}
