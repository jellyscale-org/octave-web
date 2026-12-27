import { brighter, type Rgb } from "./contrast.ts";

// One word, edge or focus ring that must stay legible over the picture, where it lies in the window.
export interface Mark {
  box: { left: number; top: number; right: number; bottom: number };
  color: Rgb;
  ratio: number;
  fill?: { color: Rgb; share: number };
}

type Rgba = readonly [number, number, number, number];

const focusable = "a[href], button, input, select, textarea, [tabindex]";
// Room round a word's box for anti-aliasing.
const wordRoom = 2;

let probe: CanvasRenderingContext2D | null | undefined;
const resolved = new Map<string, Rgba>();

// Any CSS color as red, green, blue (0 to 255) and alpha (0 to 1), resolved by drawing it.
export function rgba(color: string): Rgba {
  const kept = resolved.get(color);
  if (kept) return kept;
  probe ??= document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  if (!probe) return [0, 0, 0, 0];
  probe.clearRect(0, 0, 1, 1);
  probe.fillStyle = "transparent";
  probe.fillStyle = color;
  probe.fillRect(0, 0, 1, 1);
  const [red = 0, green = 0, blue = 0, alpha = 0] = probe.getImageData(0, 0, 1, 1).data;
  const found: Rgba = [red, green, blue, alpha / 255];
  resolved.set(color, found);
  return found;
}

function rgb(color: string): Rgb {
  const [red, green, blue] = rgba(color);
  return [red, green, blue];
}

function token(name: string): string {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

function tokenPixels(name: string): number {
  return Number.parseFloat(token(name)) || 0;
}

function brightestTone(roles: readonly string[]): Rgb {
  const bins = [...Array.from({ length: 24 }, (_, bin) => String(bin)), "neutral"];
  return bins
    .flatMap((bin) => roles.map((role) => `--ref-color-ambient-${bin}-${role}`))
    .map((name) => rgb(token(name)))
    .reduce(brighter, [0, 0, 0]);
}

// The brightest any title's tones can be, at every step of its color arriving, each channel at its brightest over
// every ambient row: the scrim's ground, the page behind the picture's faded foot, ground or wash, and a control's
// fill, control or raised.
export function toneBounds(): { scrim: Rgb; backdrop: Rgb; control: Rgb } {
  return { scrim: brightestTone(["ground"]), backdrop: brightestTone(["ground", "wash"]), control: brightestTone(["control", "raised"]) };
}

// The see-through fill nearest behind `start`, up to `root`; "opaque" when a solid one hides the picture.
function fillBehind(start: Element | null, root: Element): Mark["fill"] | "opaque" {
  for (let node = start; node; node = node.parentElement) {
    const [red, green, blue, alpha] = rgba(getComputedStyle(node).backgroundColor);
    if (alpha >= 1) return "opaque";
    if (alpha > 0) return { color: [red, green, blue], share: alpha };
    if (node === root) return undefined;
  }
  return undefined;
}

function grown(rect: DOMRect, room: number): Mark["box"] {
  return { left: rect.left - room, top: rect.top - room, right: rect.right + room, bottom: rect.bottom + room };
}

function hasWords(element: Element): boolean {
  return [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && (node.textContent ?? "").trim() !== "");
}

function wordMarks(element: Element, style: CSSStyleDeclaration, root: Element): Mark[] {
  // A drawn glyph (the wordmark, an icon) is its own background, seen through its mask: held to the words' ratio.
  const glyph = style.maskImage !== "none" && rgba(style.backgroundColor)[3] >= 1;
  if (!glyph && !hasWords(element)) return [];
  const fill = fillBehind(glyph ? element.parentElement : element, root);
  if (fill === "opaque") return [];
  const color = rgb(glyph ? style.backgroundColor : style.color);
  return [{ box: grown(element.getBoundingClientRect(), wordRoom), color, ratio: 4.5, fill }];
}

// A strong line drawn round a control or field is meant to be seen, so it keeps 3:1; fainter and see-through lines,
// and a border the color of its own fill, are not edges. Nor is a line inside a control, as round its tooltip, which
// reads on its own ground. This doesn't ask whether the tooltip shows: nothing is measured again when it does.
function edgeMarks(element: Element, style: CSSStyleDeclaration, root: Element, edges: readonly string[]): Mark[] {
  if (element.parentElement?.closest("a[href], button")) return [];
  if (style.borderTopStyle === "none" || Number.parseFloat(style.borderTopWidth) === 0) return [];
  if (!edges.includes(style.borderTopColor) || style.borderTopColor === style.backgroundColor) return [];
  const fill = fillBehind(element.parentElement, root);
  if (fill === "opaque") return [];
  return [{ box: grown(element.getBoundingClientRect(), 0), color: rgb(style.borderTopColor), ratio: 3, fill }];
}

// A focus ring lies outside its control; a field's is drawn round the box that holds it.
function ringMarks(element: Element, root: Element, ring: Rgb, reach: number): Mark[] {
  if (!element.matches(focusable)) return [];
  const ringed = element.matches("input") && element.parentElement ? element.parentElement : element;
  const fill = fillBehind(ringed.parentElement, root);
  if (fill === "opaque") return [];
  return [{ box: grown(ringed.getBoundingClientRect(), reach), color: ring, ratio: 3, fill }];
}

// Words kept for a screen reader, and a title whose place is held while the picture shows it: neither is seen.
const unseen = ".visually-hidden, [data-lettering]:not([data-lettering='failed']) .title-card__printed";

function shown(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  return rect.width > 2 && rect.height > 2 && !element.closest(unseen);
}

// Every word, strong edge and focus ring in `root` that the picture could lie behind.
export function marksIn(root: Element): Mark[] {
  const ring = rgb(token("--sys-color-focus-ring"));
  const reach = tokenPixels("--sys-focus-ring-width") + tokenPixels("--sys-focus-ring-offset");
  const edges = ["--sys-color-line-strong", "--comp-field-rule", "--comp-button-secondary-border-rest"]
    .map((name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim())
    .map((color) => {
      const [red, green, blue] = rgba(color);
      return `rgb(${red}, ${green}, ${blue})`;
    });
  return [root, ...root.querySelectorAll("*")].filter(shown).flatMap((element) => {
    const style = getComputedStyle(element);
    return [...wordMarks(element, style, root), ...edgeMarks(element, style, root, edges), ...ringMarks(element, root, ring, reach)];
  });
}
