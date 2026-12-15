import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { readJson, root } from "./token-source.mjs";

// Spacing properties, physical and logical, with the scroll forms and the legacy grid-gap names; or a custom property named for room.
const declaration = /(?:^|[;{}\s])((?:scroll-)?(?:margin|padding)(?:-[a-z]+)*|(?:grid-)?(?:row-|column-)?gap|inset(?:-[a-z]+)*|--[\w-]*(?:space|gap|inset|pad|margin)[\w-]*)\s*:\s*([^;{}]+)/gi;
const literal = /(-?\d*\.?\d+)([a-z%]*)/gi;
const pixelsPerRem = 16;

function blankComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

// The system's own spacing steps, as the desktop form factor sets them: the first block of tokens.css that names them.
export function readSteps(tokensCss) {
  const steps = [...tokensCss.matchAll(/--sys-space-(xs|s|m|l|xl|2xl):\s*(\d+)px/g)].map((match) => ({ name: match[1], pixels: Number(match[2]) }));
  return steps.filter((step, index) => steps.findIndex((other) => other.name === step.name) === index);
}

export function nearestStep(pixels, steps) {
  const size = Math.abs(pixels);
  return steps.reduce((best, step) => (Math.abs(step.pixels - size) < Math.abs(best.pixels - size) ? step : best));
}

// A length is room: only 0, a unitless multiplier, a line's own height (lh), the middle (50%) and the far side (100%) of the box a thing hangs from are not.
function isAllowedLiteral(amount, unit) {
  if (Number(amount) === 0 || unit === "") return true;
  if (unit === "lh") return true;
  return unit === "%" && (Number(amount) === 50 || Number(amount) === 100);
}

// A custom property is only a name for room, so only a raw px or rem length in it is a gap in disguise; its reader is checked where it is used.
function isRawLength(amount, unit) {
  return Number(amount) !== 0 && (unit === "px" || unit === "rem");
}

function offendingLiterals(property, value) {
  const withoutNames = value.replace(/var\(\s*--[\w-]+/gi, "(");
  const isAllowed = property.startsWith("--") ? (amount, unit) => !isRawLength(amount, unit) : isAllowedLiteral;
  return [...withoutNames.matchAll(literal)]
    .map((match) => ({ text: match[0], amount: match[1], unit: match[2].toLowerCase() }))
    .filter(({ amount, unit }) => !isAllowed(amount, unit));
}

function toPixels(amount, unit) {
  if (unit === "px") return Number(amount);
  if (unit === "rem") return Number(amount) * pixelsPerRem;
  return undefined;
}

function describeOffender({ text, amount, unit }, steps) {
  const pixels = toPixels(amount, unit);
  if (pixels === undefined) return `'${text}' is not a spacing step`;
  const step = nearestStep(pixels, steps);
  const sign = pixels < 0 ? "-" : "";
  return `'${text}' is not a spacing step; the nearest is ${sign}${step.name} (${sign}${step.pixels}px)`;
}

function isExcepted(path, property, value, exceptions) {
  return exceptions.some(
    (exception) =>
      path.startsWith(exception.path) &&
      (exception.property === undefined || exception.property === property) &&
      (exception.value === undefined || exception.value === value),
  );
}

// Each spacing declaration outside comments: its lowercase property, its value with whitespace collapsed and its line.
function readDeclarations(text) {
  const css = blankComments(text);
  return [...css.matchAll(declaration)].map((match) => ({
    property: match[1].toLowerCase(),
    value: match[2].replace(/\s+/g, " ").trim(),
    line: css.slice(0, match.index + match[0].indexOf(match[1])).split("\n").length,
  }));
}

export function findFailures(files, steps, exceptions = []) {
  return files.flatMap(({ path, text }) =>
    readDeclarations(text).flatMap(({ property, value, line }) => {
      const offenders = offendingLiterals(property, value);
      if (offenders.length === 0 || isExcepted(path, property, value, exceptions)) return [];
      return [`${path}:${line}: ${property}: ${value}; ${describeOffender(offenders[0], steps)}`];
    }),
  );
}

// An exception that names a declaration no longer in its file is dead weight: fail so the list stays true.
export function findStaleExceptions(files, exceptions) {
  return exceptions
    .filter((exception) => exception.value !== undefined)
    .filter((exception) => {
      const file = files.find(({ path }) => path === exception.path);
      if (!file) return true;
      return !readDeclarations(file.text).some(
        ({ property, value }) => value === exception.value && (exception.property === undefined || exception.property === property),
      );
    })
    .map((exception) => `tools/spacing.json: '${exception.property ?? "any property"}: ${exception.value}' no longer appears in ${exception.path}; remove its exception`);
}

function webStyleFiles() {
  return execFileSync("git", ["ls-files", "-z", "--", "*.css"], { cwd: root, encoding: "utf8" })
    .split("\0")
    .filter(Boolean)
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
}

function main() {
  const { exceptions } = readJson("tools/spacing.json");
  const steps = readSteps(readFileSync(join(root, "src/tokens.css"), "utf8"));
  const files = webStyleFiles();
  const failures = [...findFailures(files, steps, exceptions), ...findStaleExceptions(files, exceptions)];
  if (failures.length === 0) return;
  for (const failure of failures) console.error(failure);
  console.error("Use a sys.space step, or add an exception with its reason to tools/spacing.json.");
  process.exit(1);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
