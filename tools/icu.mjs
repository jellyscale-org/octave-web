// Parses the small ICU subset used by design/words: arguments, plural, select and '#'.

const pluralKeys = new Set(["zero", "one", "two", "few", "many", "other"]);

function fail(where, message) {
  throw new Error(`${where}: ${message}`);
}

function flush(buffer, nodes) {
  if (buffer.length === 0) return;
  nodes.push({ type: "text", value: buffer.join("") });
  buffer.length = 0;
}

function readName(text, index, stop, where) {
  let name = "";
  while (index < text.length && !stop.includes(text[index])) name += text[index++];
  if (name.trim() !== name || name.length === 0) fail(where, `bad argument name near ${JSON.stringify(text.slice(index - 12, index + 12))}`);
  return { name, index };
}

function readCases(text, index, kind, name, pluralName, where) {
  const cases = new Map();
  while (index < text.length) {
    while (/\s/.test(text[index] ?? "")) index++;
    if (text[index] === "}") return { cases, index: index + 1 };
    const selector = readName(text, index, ["{", "}", " ", "\t", "\r", "\n"], where);
    index = selector.index;
    while (/\s/.test(text[index] ?? "")) index++;
    if (text[index] !== "{") fail(where, `expected a case body after '${selector.name}'`);
    const parsed = readNodes(text, index + 1, true, where, kind === "plural" ? name : pluralName);
    if (cases.has(selector.name)) fail(where, `duplicate case '${selector.name}' in '${name}'`);
    cases.set(selector.name, parsed.nodes);
    index = parsed.index;
  }
  fail(where, `unclosed '${kind}' argument '${name}'`);
}

function readBlock(text, index, pluralName, where) {
  const argument = readName(text, index + 1, [",", "}"], where);
  index = argument.index;
  if (text[index] === "}") {
    return { node: { type: "argument", name: argument.name }, index: index + 1 };
  }
  if (text[index] === ",") index++;
  while (/\s/.test(text[index] ?? "")) index++;
  const kind = readName(text, index, [" ", "\t", "\r", "\n", ","], where);
  if (kind.name !== "plural" && kind.name !== "select") fail(where, `unsupported argument type '${kind.name}'`);
  index = kind.index;
  if (text[index] === ",") index++;
  const read = readCases(text, index, kind.name, argument.name, pluralName, where);
  if (!read.cases.has("other")) fail(where, `'${argument.name}' has no 'other' case`);
  for (const selector of read.cases.keys()) {
    if (selector === "other" || selector.startsWith("=")) continue;
    if (kind.name === "plural" && !pluralKeys.has(selector)) fail(where, `unknown plural case '${selector}'`);
    if (kind.name === "select" && !/^[a-zA-Z][a-zA-Z0-9]*$/.test(selector)) fail(where, `unknown select case '${selector}'`);
  }
  return {
    node: { type: kind.name, name: argument.name, cases: read.cases },
    index: read.index,
  };
}

function readNodes(text, index, nested, where, pluralName) {
  const nodes = [];
  const buffer = [];
  while (index < text.length) {
    const char = text[index];
    if (char === "}") {
      if (nested) {
        flush(buffer, nodes);
        return { nodes, index: index + 1 };
      }
      fail(where, "unexpected '}'");
    }
    if (char === "{") {
      flush(buffer, nodes);
      const block = readBlock(text, index, pluralName, where);
      nodes.push(block.node);
      index = block.index;
      continue;
    }
    if (char === "#" && pluralName) {
      flush(buffer, nodes);
      nodes.push({ type: "hash", name: pluralName });
      index++;
      continue;
    }
    buffer.push(char);
    index++;
  }
  if (nested) fail(where, "unclosed case body");
  flush(buffer, nodes);
  return { nodes, index };
}

export function parseMessage(text, where = "message") {
  if (typeof text !== "string") fail(where, "not text");
  if (text.includes("'")) fail(where, "ASCII apostrophes are reserved for ICU quoting; use a typographic one");
  const parsed = readNodes(text, 0, false, where, null);
  return parsed.nodes;
}

export function messageArguments(nodes, into = new Map()) {
  for (const node of nodes) {
    if (node.type === "plural") into.set(node.name, "number");
    if (node.type === "select") into.set(node.name, "string");
    if (node.type === "argument" && !into.has(node.name)) into.set(node.name, "string");
    if (node.type === "plural" || node.type === "select") {
      for (const branch of node.cases.values()) messageArguments(branch, into);
    }
  }
  return into;
}
