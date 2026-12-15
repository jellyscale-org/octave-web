import { checkColorPairs, relativeLuminance } from "./contrast.mjs";
import { isInGamut, linearToHex, oklchToLinear, redShare } from "./oklch.mjs";
import { readJson, readPairs, resolveFor } from "./token-source.mjs";

export const ambientPath = "design/tokens/primitive/ambient.tokens.json";

const binCount = 24;
const redLimit = 0.75;
const saturatedRed = 0.8;
const flashLimit = 0.1;

// Each solid role stands in for a neutral tone: never lighter than it, at its own chroma.
const solidRoles = [
  { role: "ground", neutral: "900", chroma: 25 },
  { role: "raised", neutral: "850", chroma: 30 },
  { role: "control", neutral: "800", chroma: 35 },
  { role: "wash", neutral: "850", chroma: 50 },
];

const seeThroughRoles = [
  { role: "stage", from: "ground", alpha: 0.94 },
  { role: "scrim", from: "ground", alpha: 0.72 },
  { role: "band", from: "ground", alpha: 0.94 },
  // The web player's panel stays at 63% until rendering shows its words' halo fills every letter's counters.
  { role: "panel", from: "ground", alpha: 0.63 },
  { role: "edge", from: "ground", alpha: 0.9 },
  { role: "sheet", from: "raised", alpha: 0.97 },
];

// The system roles each ambient role replaces wherever a title is the screen's subject.
const systemRoles = {
  secondary: ["sys.color.text.secondary"],
  ground: ["sys.color.ground"],
  raised: ["sys.color.surface.raised", "sys.color.surface.placeholder"],
  control: ["sys.color.surface.control", "sys.color.surface.highlight"],
  stage: ["sys.color.stage.scrim"],
  scrim: ["sys.color.scrim"],
  band: ["sys.color.player.band"],
  panel: ["sys.color.player.panel"],
  edge: ["sys.color.player.edge"],
  sheet: ["sys.color.player.sheet"],
};

// Secondary text on a title's ground: a light gray tinted with its hue, as the foundations draw it (#c9d2dd on blue).
const secondaryTone = { lightness: 0.86, chroma: 0.018 };

const typeCardTones = [
  { role: "tint", lightness: 0.3, chroma: 0.045 },
  { role: "initial", lightness: 0.4, chroma: 0.05 },
];

const formFactors = ["phone", "tablet", "tv", "desktop"];

export function binHue(bin) {
  return 15 * bin + 7.5;
}

function fits(hex, luminanceLimit) {
  return relativeLuminance(hex) <= luminanceLimit && redShare(hex) < redLimit;
}

// The lightest tone at this chroma that is inside sRGB and fits, or nothing.
function lightestFit(chroma, hue, luminanceLimit) {
  for (let milli = 1000; milli >= 0; milli -= 1) {
    const components = [milli / 1000, chroma, hue];
    const linear = oklchToLinear(components);
    if (!isInGamut(linear)) continue;
    const hex = linearToHex(linear);
    if (fits(hex, luminanceLimit)) return { components, hex };
  }
  return null;
}

function solidTone(hue, startChroma, luminanceLimit) {
  for (let chroma = startChroma; chroma >= 0; chroma -= 5) {
    const tone = lightestFit(chroma / 1000, hue, luminanceLimit);
    if (tone) return tone;
  }
  throw new Error(`No ambient tone fits at hue ${hue}`);
}

function neutralTones() {
  const { neutral, warm } = readJson("design/tokens/primitive/color.tokens.json").ref.color;
  const tones = Object.fromEntries(Object.entries(neutral).filter(([key]) => !key.startsWith("$")).map(([key, token]) => [key, token.$value]));
  // With no hue, secondary text is the system's own.
  return { ...tones, secondary: warm["300"].$value };
}

function secondaryAt(hue) {
  const components = [secondaryTone.lightness, secondaryTone.chroma, hue];
  const linear = oklchToLinear(components);
  if (!isInGamut(linear)) throw new Error(`Secondary text at hue ${hue} is outside sRGB`);
  return { components, hex: linearToHex(linear) };
}

function withSeeThrough(solid) {
  const seeThrough = seeThroughRoles.map(({ role, from, alpha }) => [role, { ...solid[from], alpha }]);
  return { ...solid, ...Object.fromEntries(seeThrough) };
}

function hueRow(bin, neutral) {
  const hue = binHue(bin);
  const solid = solidRoles.map(({ role, neutral: key, chroma }) => {
    const limit = relativeLuminance(neutral[key].hex);
    return [role, solidTone(hue, chroma, limit)];
  });
  return { name: String(bin), tones: { ...withSeeThrough(Object.fromEntries(solid)), secondary: secondaryAt(hue) } };
}

function neutralRow(neutral) {
  const solid = { ground: neutral["900"], raised: neutral["850"], control: neutral["800"], wash: neutral["900"] };
  return { name: "neutral", tones: { ...withSeeThrough(solid), secondary: neutral.secondary } };
}

function typeCard(bin) {
  const hue = binHue(bin);
  const tones = typeCardTones.map(({ role, lightness, chroma }) => {
    const components = [lightness, chroma, hue];
    const linear = oklchToLinear(components);
    if (!isInGamut(linear)) throw new Error(`The type card's ${role} at hue ${hue} is outside sRGB`);
    return [role, { components, hex: linearToHex(linear) }];
  });
  return { name: String(bin), tones: Object.fromEntries(tones) };
}

export function buildAmbientTable() {
  const neutral = neutralTones();
  const bins = Array.from({ length: binCount }, (_, bin) => bin);
  return {
    rows: [...bins.map((bin) => hueRow(bin, neutral)), neutralRow(neutral)],
    typeCards: bins.map(typeCard),
  };
}

function tokenValue({ components, hex, alpha }) {
  const value = { colorSpace: "oklch", components: components.map((number) => Number(number.toFixed(3))), hex };
  return alpha === undefined ? value : { ...value, alpha };
}

function tokenGroup(row) {
  return Object.fromEntries(Object.entries(row.tones).map(([role, tone]) => [role, { $value: tokenValue(tone) }]));
}

export function renderAmbientTokens(table = buildAmbientTable()) {
  const document = {
    ref: {
      color: {
        $type: "color",
        $description:
          "Generated from ref.color.neutral by tools/generate.mjs. Do not edit. A title's color: one row per hue bin of 15°, and the neutral row.",
        ambient: Object.fromEntries(table.rows.map((row) => [row.name, tokenGroup(row)])),
        "type-card": Object.fromEntries(table.typeCards.map((card) => [card.name, tokenGroup(card)])),
      },
    },
  };
  return { path: ambientPath, content: `${JSON.stringify(document, null, 2)}\n` };
}

function overrideMap(tones, roles) {
  const entries = Object.entries(roles).flatMap(([role, paths]) => paths.map((path) => [path, { $value: tones[role] }]));
  return new Map(entries);
}

function contrastFailures(label, overrides, pairs) {
  const configs = formFactors.map((formFactor) => ({
    label: `${formFactor}, ${label}`,
    formFactor,
    tokens: resolveFor({ formFactor, contrast: "standard", motion: "full", overrides }),
  }));
  return checkColorPairs(pairs, configs);
}

function rowContrastFailures(row, pairs) {
  const asRow = overrideMap(row.tones, systemRoles);
  // The wash is the ground at the top of a title's screen, so everything on the ground must also hold on it.
  const asWash = overrideMap({ ...row.tones, ground: row.tones.wash }, systemRoles);
  return [
    ...contrastFailures(`ambient ${row.name}`, asRow, pairs),
    ...contrastFailures(`ambient ${row.name} wash`, asWash, pairs),
  ];
}

function typeCardContrastFailures(card, pairs) {
  const roles = { tint: ["sys.color.type-card.tint"], initial: ["sys.color.type-card.initial"] };
  const onTypeCard = { ...pairs, pairs: pairs.pairs.filter((pair) => pair.background.startsWith("sys.color.type-card.")) };
  return contrastFailures(`type card ${card.name}`, overrideMap(card.tones, roles), onTypeCard);
}

function solidTones(table) {
  const rowTones = table.rows.flatMap((row) => solidRoles.map(({ role }) => [`ambient ${row.name} ${role}`, row.tones[role]]));
  const cardTones = table.typeCards.flatMap((card) => typeCardTones.map(({ role }) => [`type card ${card.name} ${role}`, card.tones[role]]));
  return [...rowTones, ...cardTones];
}

function redFailures(table) {
  return solidTones(table)
    .filter(([, tone]) => redShare(tone.hex) >= saturatedRed)
    .map(([label, tone]) => `red: ${label} ${tone.hex} has a red share of ${redShare(tone.hex).toFixed(3)}, at or over ${saturatedRed}`);
}

function seenOver(tone, backdrop) {
  if (tone.alpha === undefined) return relativeLuminance(tone.hex);
  const own = relativeLuminance(tone.hex);
  const behind = relativeLuminance(backdrop);
  // Mixing in linear light: a fair bound for how bright a see-through tone looks.
  return own * tone.alpha + behind * (1 - tone.alpha);
}

function flashFailures(table) {
  const roles = [...solidRoles, ...seeThroughRoles].map(({ role }) => role);
  return roles.flatMap((role) =>
    ["#000000", "#ffffff"].flatMap((backdrop) => {
      const luminances = table.rows.map((row) => seenOver(row.tones[role], backdrop));
      const spread = Math.max(...luminances) - Math.min(...luminances);
      if (spread < flashLimit) return [];
      return [`flash: ambient ${role} over ${backdrop} differs by ${spread.toFixed(3)} in relative luminance, at or over ${flashLimit}`];
    }),
  );
}

export function findAmbientFailures(table = buildAmbientTable(), pairs = readPairs()) {
  return [
    ...redFailures(table),
    ...flashFailures(table),
    ...table.rows.flatMap((row) => rowContrastFailures(row, pairs)),
    ...table.typeCards.flatMap((card) => typeCardContrastFailures(card, pairs)),
  ];
}
