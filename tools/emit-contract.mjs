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
  array: ["type", "items", "minItems", "maxItems", "example", "description"],
  string: ["type", "const", "enum", "example", "pattern", "format", "minLength", "maxLength", "description"],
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

function isConstantValue(value) {
  return typeof value === "string" || typeof value === "boolean";
}

function isConstantSchema(valueSchema) {
  return Object.keys(valueSchema).join() === "const" && isConstantValue(valueSchema.const);
}

function isForbiddenField(fieldName, schema, option) {
  return Object.hasOwn(schema.properties, fieldName) && !option.required.includes(fieldName);
}

// A branch forbids fields either as anyOf of single-field requirements or, for one field, as a bare required.
function forbiddenFields(option, schema) {
  if (!Object.hasOwn(option, "not")) return [];
  const notSchema = option.not;
  if (!notSchema || typeof notSchema !== "object" || Array.isArray(notSchema)) return null;
  if (Object.keys(notSchema).join() === "required") {
    if (!Array.isArray(notSchema.required) || notSchema.required.length !== 1) return null;
    const [fieldName] = notSchema.required;
    return isForbiddenField(fieldName, schema, option) ? [fieldName] : null;
  }
  if (Object.keys(notSchema).join() !== "anyOf" || !Array.isArray(notSchema.anyOf) || notSchema.anyOf.length === 0) return null;
  const forbidden = [];
  for (const entry of notSchema.anyOf) {
    if (!entry || Object.keys(entry).join() !== "required") return null;
    if (!Array.isArray(entry.required) || entry.required.length !== 1) return null;
    const [fieldName] = entry.required;
    if (!isForbiddenField(fieldName, schema, option)) return null;
    forbidden.push(fieldName);
  }
  return forbidden;
}

function isConditionalOption(option, schema) {
  if (!option || typeof option !== "object" || Array.isArray(option)) return false;
  const keywords = Object.keys(option);
  if (keywords.length === 0 || keywords.some((keyword) => !["required", "properties", "not"].includes(keyword))) return false;
  if (!keywords.includes("required") || !keywords.includes("properties")) return false;
  if (!Array.isArray(option.required) || option.required.length === 0) return false;
  if (option.required.some((fieldName) => typeof fieldName !== "string" || !Object.hasOwn(schema.properties, fieldName))) return false;
  if (!option.properties || typeof option.properties !== "object" || Object.keys(option.properties).length === 0) return false;
  for (const [fieldName, valueSchema] of Object.entries(option.properties)) {
    if (!Object.hasOwn(schema.properties, fieldName) || !isConstantSchema(valueSchema)) return false;
    const declared = schema.properties[fieldName].const;
    if (declared !== undefined && declared !== valueSchema.const) return false;
  }
  // Whether every companion field is forbidden is checked against the other branch below.
  return forbiddenFields(option, schema) !== null;
}

// PlayableHere pins one field to a different constant in each branch and forbids the
// companion fields in the branch that lacks them; the model keeps the fields plain.
function isConditionalChoice(schema) {
  if (schema.type !== "object" || !schema.properties || !Array.isArray(schema.oneOf) || schema.oneOf.length !== 2) return false;
  if (Object.keys(schema).some((keyword) => !supportedKeywords.object.includes(keyword))) return false;
  if (!schema.oneOf.every((option) => isConditionalOption(option, schema))) return false;
  const [first, second] = schema.oneOf;
  const discriminators = Object.keys(first.properties).filter(
    (fieldName) => Object.hasOwn(second.properties, fieldName) && first.properties[fieldName].const !== second.properties[fieldName].const,
  );
  if (discriminators.length === 0) return false;
  if (!schema.oneOf.every((option) => discriminators.every((fieldName) => option.required.includes(fieldName)))) return false;
  // Each branch must forbid the fields the other branch requires and it does not.
  // It may also forbid a field no branch pins or requires, such as a true-only optional.
  for (const [index, option] of schema.oneOf.entries()) {
    const others = schema.oneOf.filter((other, otherIndex) => otherIndex !== index);
    const companions = new Set(
      others.flatMap((other) => other.required).filter((fieldName) => !option.required.includes(fieldName)),
    );
    const pinnedElsewhere = new Set(others.flatMap((other) => Object.keys(other.properties)));
    const forbidden = forbiddenFields(option, schema);
    if (new Set(forbidden).size !== forbidden.length) return false;
    if (forbidden.some((fieldName) => !Object.hasOwn(schema.properties, fieldName) || option.required.includes(fieldName))) return false;
    if (forbidden.some((fieldName) => !companions.has(fieldName) && pinnedElsewhere.has(fieldName))) return false;
    if ([...companions].some((fieldName) => !forbidden.includes(fieldName))) return false;
  }
  return true;
}

// Guessing a type would ship a model that silently misreads the server, so stop instead.
function assertSupported(schema, name, document) {
  if (Object.hasOwn(schema, "$ref")) {
    const unknown = Object.keys(schema).filter((keyword) => keyword !== "$ref");
    if (unknown.length > 0) throw new Error(`${name}: unsupported schema keywords: ${unknown.join(", ")}`);
    return;
  }
  if (Object.hasOwn(schema, "oneOf") && !isFieldChoice(schema)) {
    if (isConditionalChoice(schema)) {
      // The model emits only the named fields, so a map schema here would be dropped silently.
      if (schema.additionalProperties) throw new Error(`${name}: unsupported conditional object with additionalProperties`);
      return;
    }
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
// "reason" and "action" name open sets, so no single value can stand for either field.
const openSetFields = new Set(["reason", "action"]);

function constants(document) {
  const found = new Map();
  const differing = new Set();
  for (const schema of Object.values(document.components.schemas)) {
    for (const [key, property] of Object.entries(schema.properties ?? {})) {
      if (openSetFields.has(key)) continue;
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
