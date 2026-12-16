import { readJson } from "./token-source.mjs";

const header = "// Generated from spec/contract/contract.json by tools/generate.mjs. Do not edit.\n";

function capitalize(value) {
  return value[0].toUpperCase() + value.slice(1);
}

function nestedName(parent, key) {
  const singular = key.endsWith("s") ? key.slice(0, -1) : key;
  return parent + capitalize(singular);
}

function quote(value) {
  return JSON.stringify(value);
}

const supportedKeywords = {
  object: ["type", "properties", "required", "additionalProperties", "oneOf", "example", "description"],
  array: ["type", "items", "example", "description"],
  string: ["type", "const", "enum", "example", "pattern", "format", "description"],
  boolean: ["type", "example", "description"],
  integer: ["type", "example", "minimum", "format", "description"],
  number: ["type", "example", "minimum", "maximum", "description"],
};

// A string's enum stays a plain string: the contract's sets of values are open.
// The contract marks a field that may be null as ["string", "null"], ["integer", "null"],
// ["number", "null"] or ["array", "null"]; no other union is modeled.
function schemaType(schema, name) {
  if (!Array.isArray(schema.type)) return schema.type;
  const union = [...schema.type].sort().join();
  if (union === "null,string") return "string";
  if (union === "integer,null") return "integer";
  if (union === "null,number") return "number";
  if (union === "array,null") return "array";
  throw new Error(`${name}: unsupported schema type in ${quote(schema)}`);
}

function isNullable(schema) {
  return Array.isArray(schema.type);
}

// The contract marks a reference that may be null as oneOf with a null beside it.
function nullableReference(schema) {
  const options = schema.oneOf;
  if (!Array.isArray(options) || options.length !== 2) return null;
  const reference = options.find((option) => Object.hasOwn(option, "$ref"));
  const absent = options.find((option) => option.type === "null");
  if (!reference || !absent) return null;
  return reference;
}

function referenceName(schema, document) {
  const prefix = "#/components/schemas/";
  const name = schema.$ref?.startsWith(prefix) ? schema.$ref.slice(prefix.length) : "";
  if (!name || !document.components?.schemas?.[name]) {
    throw new Error(`unsupported reference ${quote(schema.$ref)}`);
  }
  return name;
}

// An object may say which of its optional fields come together; the model keeps them all optional.
function isFieldChoice(schema) {
  return schema.type === "object" && schema.oneOf.every((option) => Object.keys(option).join() === "required");
}

// Guessing a type would ship a model that silently misreads the server, so stop instead.
function assertSupported(schema, name, document) {
  if (Object.hasOwn(schema, "$ref")) {
    const unknown = Object.keys(schema).filter((keyword) => keyword !== "$ref");
    if (unknown.length > 0) throw new Error(`${name}: unsupported schema keywords: ${unknown.join(", ")}`);
    return;
  }
  if (Object.hasOwn(schema, "oneOf") && !isFieldChoice(schema)) {
    const reference = nullableReference(schema);
    if (!reference) throw new Error(`${name}: unsupported schema in ${quote(schema)}`);
    referenceName(reference, document);
    return;
  }
  const type = schemaType(schema, name);
  if (!Object.hasOwn(supportedKeywords, type)) {
    throw new Error(`${name}: unsupported schema type in ${quote(schema)}`);
  }
  const unknown = Object.keys(schema).filter((keyword) => !supportedKeywords[type].includes(keyword));
  if (unknown.length > 0) throw new Error(`${name}: unsupported schema keywords: ${unknown.join(", ")}`);
  if (type === "object" && !schema.properties && !schema.additionalProperties) {
    throw new Error(`${name}: unsupported object without properties`);
  }
  // A map type would drop the named fields, and a record type the other keys.
  if (type === "object" && schema.properties && schema.additionalProperties) {
    throw new Error(`${name}: unsupported object with both properties and additionalProperties`);
  }
  if (type === "object" && schema.additionalProperties) assertSupported(schema.additionalProperties, name, document);
}

function assertSupportedModel(schema, name) {
  if (schema.type !== "object") throw new Error(`${name}: unsupported model that is not an object`);
}

// A name that means one thing in every model keeps its value as a constant; a name that means
// something else in another model, such as a title's kind, has no single value and is left out.
function constants(document) {
  const found = new Map();
  const differing = new Set();
  for (const schema of Object.values(document.components.schemas)) {
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      if (property.const === undefined || differing.has(key)) continue;
      if (found.has(key) && found.get(key) !== property.const) {
        found.delete(key);
        differing.add(key);
        continue;
      }
      found.set(key, property.const);
    }
  }
  return found;
}

function renderTypeScript(document) {
  const lines = [header];
  for (const [name, schema] of Object.entries(document.components.schemas)) {
    assertSupportedModel(schema, name);
    emitTypeScriptObject(name, schema, lines, document);
  }
  for (const [key, value] of constants(document)) lines.push(`export const ${key} = ${quote(value)};`);
  const actions = Object.keys(document["x-actions"]).map(quote).join(", ");
  lines.push(`export const actions = [${actions}] as const;`, "export type Action = (typeof actions)[number];");
  const reasons = Object.keys(document["x-reasons"] ?? {}).map(quote).join(", ");
  lines.push(`export const reasons = [${reasons}] as const;`, "");
  return lines.join("\n");
}

function emitTypeScriptObject(name, schema, lines, document) {
  assertSupported(schema, name, document);
  const required = new Set(schema.required ?? []);
  const fields = Object.entries(schema.properties ?? {}).map(([key, property]) => {
    const optional = required.has(key) ? "" : "?";
    const type = typeScriptType(property, nestedName(name, key), lines, document);
    return `  ${key}${optional}: ${type};`;
  });
  lines.push(`export interface ${name} {`, ...fields, "}", "");
}

function typeScriptType(schema, name, lines, document) {
  if (Object.hasOwn(schema, "$ref")) return referenceName(schema, document);
  assertSupported(schema, name, document);
  const nullable = nullableReference(schema);
  if (nullable) return `${referenceName(nullable, document)} | null`;
  const type = schemaType(schema, name);
  if (type === "array") {
    const list = `readonly ${typeScriptType(schema.items, name, lines, document)}[]`;
    return isNullable(schema) ? `${list} | null` : list;
  }
  if (type === "boolean") return "boolean";
  if (type === "object" && schema.additionalProperties) {
    return `Readonly<Record<string, ${typeScriptType(schema.additionalProperties, name, lines, document)}>>`;
  }
  if (type === "object") {
    emitTypeScriptObject(name, schema, lines, document);
    return name;
  }
  if (type === "number") return isNullable(schema) ? "number | null" : "number";
  if (type === "integer") return isNullable(schema) ? "number | null" : "number";
  return isNullable(schema) ? "string | null" : "string";
}

export function renderContractModels(document = readJson("spec/contract/contract.json")) {
  return [
    { path: "src/contract/models.ts", content: renderTypeScript(document) },
  ];
}
