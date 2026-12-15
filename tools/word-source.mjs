import { messageArguments, parseMessage } from "./icu.mjs";
import { readJson } from "./token-source.mjs";

function resolveReason(reasons, group, key) {
  const reason = reasons[group][key];
  if (!reason.use) return reason;
  const [sourceGroup, sourceKey] = reason.use.split(".");
  const source = reasons[sourceGroup]?.[sourceKey];
  if (!source) throw new Error(`${group}.${key} uses unknown words '${reason.use}'`);
  return { ...source, ...reason };
}

function reasonEntries(reasons) {
  const entries = [];
  for (const [key, action] of Object.entries(reasons.actions)) {
    if (action.sentence) entries.push({ key: `reason.action.${key}.sentence`, template: action.sentence });
  }
  for (const group of ["server", "octave"]) {
    for (const key of Object.keys(reasons[group])) {
      const reason = resolveReason(reasons, group, key);
      entries.push({ key: `reason.${group}.${key}.title`, template: reason.title });
      if (reason.body) entries.push({ key: `reason.${group}.${key}.body`, template: reason.body });
      for (const action of reason.actions) {
        if (action.sentence) entries.push({ key: `reason.action.${key}.sentence`, template: action.sentence });
      }
    }
  }
  return entries;
}

export function checkContractWords(contract, reasons) {
  const missing = [];
  for (const key of Object.keys(contract["x-reasons"])) {
    const reason = reasons.server[key];
    if (!reason || (!reason.title && !reason.use)) missing.push(`reason '${key}'`);
  }
  for (const key of Object.keys(contract["x-actions"])) {
    if (!reasons.actions[key]?.label) missing.push(`action '${key}'`);
  }
  if (missing.length > 0) throw new Error(`contract entries without words: ${missing.join(", ")}`);
}

export function wordEntries() {
  const vocabulary = readJson("design/words/vocabulary.en.json");
  const reasons = readJson("design/words/reasons.en.json");
  const entries = [
    ...Object.entries(vocabulary.messages).map(([key, template]) => ({ key, template })),
    ...reasonEntries(reasons),
  ];
  for (const entry of entries) {
    const nodes = parseMessage(entry.template, entry.key);
    entry.nodes = nodes;
    entry.arguments = messageArguments(nodes);
  }
  const declared = new Set(Object.keys(reasons.arguments));
  for (const entry of entries) {
    if (!entry.key.startsWith("reason.")) continue;
    for (const name of entry.arguments.keys()) {
      if (!declared.has(name)) throw new Error(`${entry.key} uses an undeclared reason argument '${name}'`);
    }
  }
  return entries;
}
