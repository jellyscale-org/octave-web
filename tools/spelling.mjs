import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { readJson, root } from "./token-source.mjs";

// British spellings and their American forms, as Merriam-Webster gives first. Each source is matched as a whole word.
const britishSpellings = [
  ["(?:col|behavi|fav|hon|neighb|lab|flav|hum|rum|od|vap|arm|harb|endeav|vig|sav|splend|clam|parl)our(?:s|ed|ing|ful|less|able|ably|ite|ites|al|ally|hood|hoods|ly)?", "-or"],
  ["licenc(?:e|es|ed|ing)", "license"],
  ["(?:defen|offen|preten)ces?", "-se"],
  ["(?:cent|met|theat|fib|lit|calib|spect|sab)r(?:e|es|ed|ing)", "-er"],
  ["catalogu(?:e|es|ed|ing)", "catalog"],
  ["grey(?:s|ed|ing|er|est|ish|ness)?", "gray"],
  ["(?:cancel|label|model|travel|signal|channel|level|fuel|total|dial|marvel|tunnel|counsel|jewel)l(?:ed|ing|er|ers)", "one l: canceled, labeled"],
  ["(?:colour|normal|custom|organ|recogn|real|priorit|minim|maxim|optim|personal|summar|apolog|author|final|initial|synchron|categor|visual|emphas|util|standard|special|memor|character|capital|symbol|serial|local|global|stabil|familiar|critic|sanit|central|neutral|random)is(?:e|es|ed|ing|er|ers|ation|ations)", "-ize, -ization"],
  ["(?:analy|paraly|cataly)s(?:e|ed|ing)", "-yze"],
  ["programmes?", "program"],
  ["ageing", "aging"],
  ["judgements?", "judgment"],
  ["aluminium", "aluminum"],
  ["enrol(?:s|ment|ments)?", "enroll"],
  ["practis(?:e|es|ed|ing)", "practice"],
  ["(?:skil|wil)ful(?:ly)?", "skillful, willful"],
  ["fulfil(?:s|ment)?", "fulfill"],
  ["artefacts?", "artifact"],
  ["sceptic(?:s|al|ism)?", "skeptic"],
  ["manoeuvr(?:e|es|ed|ing)", "maneuver"],
  ["cheques?", "check"],
  ["tyres?", "tire"],
  ["whilst", "while"],
].map(([source, american]) => ({ pattern: new RegExp(`\\b${source}\\b`, "gi"), american }));

// \b treats underscores and digits as word characters, so split identifiers into words first.
function splitIdentifiers(text) {
  return text
    .replace(/[_\d]+/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2");
}

function removeExceptionWords(text, exceptions) {
  return exceptions
    .filter((exception) => exception.word)
    .reduce((remaining, exception) => remaining.replaceAll(exception.word, " "), text);
}

export function findBritish(text, exceptions = []) {
  const prepared = splitIdentifiers(removeExceptionWords(text, exceptions));
  return britishSpellings.flatMap(({ pattern, american }) =>
    [...prepared.matchAll(pattern)].map((match) => ({ word: match[0], american })),
  );
}

export function findFailures(texts, exceptions = []) {
  return texts.flatMap(({ where, text }) =>
    findBritish(text, exceptions).map(({ word, american }) => `${where}: '${word}' is British; write ${american}`),
  );
}

function collectStrings(value, path, into) {
  if (typeof value === "string") {
    into.push({ where: path, text: value });
    return into;
  }
  if (!value || typeof value !== "object") return into;
  for (const [key, child] of Object.entries(value)) {
    // A "$description" says what a file is for; it is never shown to a viewer.
    if (key.startsWith("$")) continue;
    collectStrings(child, `${path}.${key}`, into);
  }
  return into;
}

function viewerWordTexts() {
  return readdirSync(join(root, "design/words"))
    .filter((name) => name.endsWith(".en.json"))
    .flatMap((name) => collectStrings(readJson(`design/words/${name}`), `design/words/${name}`, []));
}

export function isExceptedPath(path, exceptions) {
  return exceptions.some((exception) => exception.path && path.startsWith(exception.path));
}

function sweptFileTexts(sweptPaths, exceptions) {
  if (sweptPaths.length === 0) return [];
  const files = execFileSync("git", ["ls-files", "-z", "--", ...sweptPaths], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter((path) => path && !isExceptedPath(path, exceptions));
  return files.flatMap((path) => {
    const content = readFileSync(join(root, path), "utf8");
    if (content.includes("\0")) return [];
    return content.split("\n").map((text, index) => ({ where: `${path}:${index + 1}`, text }));
  });
}

function main() {
  const { sweptPaths, exceptions } = readJson("tools/spelling.json");
  const texts = [...viewerWordTexts(), ...sweptFileTexts(sweptPaths, exceptions)];
  const failures = findFailures(texts, exceptions);
  if (failures.length === 0) return;
  for (const failure of failures) console.error(failure);
  console.error("Write American English, spelled as Merriam-Webster gives first, or add an exception with its reason to tools/spelling.json.");
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
