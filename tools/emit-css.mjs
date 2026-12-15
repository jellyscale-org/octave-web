import { channels } from "./contrast.mjs";
import { resolveFor } from "./token-source.mjs";

const header = "/* Generated from design/tokens/ by tools/generate.mjs. Do not edit. */\n";

function kebab(value) {
  return value.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
}

function cssName(path) {
  return `--${path.split(".").map(kebab).join("-")}`;
}

function isColor(value) {
  return value && typeof value === "object" && typeof value.hex === "string";
}

function isDimension(value) {
  return value && typeof value === "object" && typeof value.value === "number" && typeof value.unit === "string";
}

function fontName(name) {
  const generic = ["serif", "sans-serif", "monospace", "cursive", "fantasy"];
  if (generic.includes(name) || !name.includes(" ")) return name;
  return `"${name}"`;
}

// The metric-matched local face is used while a bundled face swaps in, on the web only.
const fallbackFaces = {
  Geist: "Geist Fallback",
  "Geist Serif": "Geist Serif Fallback",
};

function fontStack(names) {
  const [first, ...rest] = names;
  return fallbackFaces[first] ? [first, fallbackFaces[first], ...rest] : names;
}

function cssColor(value) {
  if ((value.alpha ?? 1) >= 1) return value.hex.toLowerCase();
  const [red, green, blue] = channels(value.hex);
  return `rgba(${red}, ${green}, ${blue}, ${value.alpha})`;
}

function emitValue(name, value, lines) {
  if (isColor(value)) {
    lines.push([name, cssColor(value)]);
    return;
  }
  // Type sizes follow the browser's text size setting: rem against its 16 px default.
  if (isDimension(value) && value.unit === "px" && name.endsWith("-font-size")) {
    lines.push([name, `${value.value / 16}rem`]);
    return;
  }
  if (isDimension(value)) {
    lines.push([name, `${value.value}${value.unit}`]);
    return;
  }
  if (Array.isArray(value)) {
    const isBezier = value.every((item) => typeof item === "number");
    lines.push([name, isBezier ? `cubic-bezier(${value.join(", ")})` : fontStack(value).map(fontName).join(", ")]);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      emitValue(`${name}-${kebab(key)}`, child, lines);
    }
    return;
  }
  lines.push([name, String(value)]);
}

function declarations(tokens) {
  const lines = [];
  const sorted = [...tokens].sort(([first], [second]) => first.localeCompare(second));
  for (const [path, value] of sorted) {
    emitValue(cssName(path), value, lines);
  }
  return lines.map(([name, value]) => `  ${name}: ${value};`).join("\n");
}

function config(contrast, motion) {
  return { formFactor: "desktop", contrast, motion };
}

function motionOnly(tokens) {
  return new Map([...tokens].filter(([path]) => path.startsWith("sys.motion.")));
}

function spaceOnly(tokens) {
  return new Map([...tokens].filter(([path]) => path.startsWith("sys.space.")));
}

function spaceFor(formFactor) {
  return declarations(spaceOnly(resolveFor({ formFactor, contrast: "standard", motion: "full" })));
}

function breakpoint(tokens, path) {
  const { value, unit } = tokens.get(path);
  return `${value}${unit}`;
}

// The window's width picks only the spacing steps; type and sizes keep the desktop form factor.
function spaceByWidth(tokens) {
  const roomy = breakpoint(tokens, "ref.breakpoint.width.page-roomy-min");
  const narrow = breakpoint(tokens, "ref.breakpoint.width.content-narrow-max");
  return [
    `@media not all and (min-width: ${roomy}) {\n:root {\n${spaceFor("tablet")}\n}\n}\n`,
    `@media (max-width: ${narrow}) {\n:root {\n${spaceFor("phone")}\n}\n}\n`,
  ];
}

// The compact stage takes the tablet form factor's stage sizes, in the window whose own stage fills its height.
function compactStage(tokens) {
  const tablet = resolveFor({ formFactor: "tablet", contrast: "standard", motion: "full" });
  const sizes = new Map([
    ["sys.size.stage-words", tablet.get("sys.size.stage-words")],
    ["sys.size.stage-words-min", tablet.get("sys.size.stage-words-min")],
  ]);
  const least = breakpoint(tokens, "ref.breakpoint.width.lead-stacked-max");
  const most = breakpoint(tokens, "ref.breakpoint.width.title-stacked-max");
  return `@media (min-width: calc(${least} + 1px)) and (max-width: ${most}) and (min-aspect-ratio: 1/1) {\n:root {\n${declarations(sizes)}\n}\n}\n`;
}

export function renderCss() {
  const standard = resolveFor(config("standard", "full"));
  const more = resolveFor(config("more", "full"));
  const reduced = resolveFor(config("standard", "reduced"));
  const parts = [
    header,
    `:root {\n${declarations(standard)}\n}\n`,
    `@media (prefers-contrast: more) {\n:root {\n${declarations(more)}\n}\n}\n`,
    `@media (prefers-reduced-motion: reduce) {\n:root {\n${declarations(motionOnly(reduced))}\n}\n}\n`,
    // Last, so the contrast block's desktop steps never win over the window's.
    ...spaceByWidth(standard),
    compactStage(standard),
  ];
  return `${parts.join("\n")}`;
}
