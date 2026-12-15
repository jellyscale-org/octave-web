import { useLayoutEffect, useMemo, useState, type RefObject } from "react";

// Cards kept mounted before and after what is on screen.
const spareCards = 40;

// A title this close to its room is given two lines: the canvas and the page may round a width differently.
const widthTolerance = 1;

// What a row's captions keep room for, beyond one title line and the meta line.
export interface RowShape {
  twoLines: boolean;
  place: boolean;
}

// What a card's caption holds that changes its height.
export interface CardWords {
  name: string;
  place: boolean;
}

const usual: RowShape = { twoLines: false, place: false };

// Every shape a row can take, in the ruler's order.
export const rowShapes: readonly RowShape[] = [
  usual,
  { twoLines: true, place: false },
  { twoLines: false, place: true },
  { twoLines: true, place: true },
];

export type Segment = { kind: "row"; row: number; shape: RowShape } | { kind: "gap"; row: number; height: number };

interface Layout {
  columns: number;
  gap: number;
  // The height of a row of each shape, in rowShapes' order.
  heights: readonly number[];
  // A title's width, and the font it is set in.
  room: number;
  font: string;
  letterSpacing: string;
}

interface Range {
  first: number;
  last: number;
}

function shapeIndex(shape: RowShape): number {
  return (shape.twoLines ? 1 : 0) + (shape.place ? 2 : 0);
}

// The ruler is the grid's own rows, one of each shape, with one empty card each.
function measureLayout(grid: HTMLElement, ruler: HTMLElement): Layout | undefined {
  const rows = Array.from(ruler.children);
  const title = ruler.querySelector<HTMLElement>("[data-ruler-title]");
  const firstRow = rows[0];
  if (!title || !firstRow || rows.length !== rowShapes.length) return undefined;
  const style = getComputedStyle(title);
  return {
    columns: Math.max(1, getComputedStyle(firstRow).gridTemplateColumns.split(" ").filter(Boolean).length),
    gap: Number.parseFloat(getComputedStyle(grid).rowGap) || 0,
    heights: rows.map((row) => row.getBoundingClientRect().height),
    room: title.getBoundingClientRect().width,
    font: `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,
    letterSpacing: style.letterSpacing,
  };
}

// Rounding can move a measured length by a fraction of a pixel between two looks; that is not a new layout.
function nearly(one: number, other: number): boolean {
  return Math.abs(one - other) < 0.1;
}

function sameLayout(one: Layout, other: Layout): boolean {
  return (
    one.columns === other.columns &&
    nearly(one.gap, other.gap) &&
    nearly(one.room, other.room) &&
    one.font === other.font &&
    one.letterSpacing === other.letterSpacing &&
    one.heights.every((height, index) => nearly(height, other.heights[index] ?? 0))
  );
}

// Each title's width in the caption's font, kept until the font, the text size or a loaded font changes it.
const widths = { key: "", byName: new Map<string, number>() };
let canvas: CanvasRenderingContext2D | null | undefined;

function titleWidth(name: string, layout: Layout, fontsLoaded: number): number {
  const key = `${layout.font}|${layout.letterSpacing}|${fontsLoaded}`;
  if (widths.key !== key) {
    widths.key = key;
    widths.byName.clear();
  }
  const known = widths.byName.get(name);
  if (known !== undefined) return known;
  canvas ??= document.createElement("canvas").getContext("2d");
  if (!canvas) return Number.POSITIVE_INFINITY;
  canvas.font = layout.font;
  canvas.letterSpacing = layout.letterSpacing === "normal" ? "0px" : layout.letterSpacing;
  const width = canvas.measureText(name).width;
  widths.byName.set(name, width);
  return width;
}

function rowShape(cards: readonly CardWords[], layout: Layout, fontsLoaded: number): RowShape {
  return {
    twoLines: cards.some((card) => titleWidth(card.name, layout, fontsLoaded) > layout.room - widthTolerance),
    place: cards.some((card) => card.place),
  };
}

// The last row starting at or above this offset.
function rowAt(offsets: readonly number[], rowCount: number, offset: number): number {
  let low = 0;
  let high = Math.max(0, rowCount - 1);
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((offsets[middle] ?? 0) <= offset) low = middle;
    else high = middle - 1;
  }
  return low;
}

function visibleRange(offsets: readonly number[], rowCount: number, columns: number, gridTop: number): Range {
  const spare = Math.ceil(spareCards / columns);
  return {
    first: Math.max(0, rowAt(offsets, rowCount, -gridTop) - spare),
    // The row crossing the window's foot counts too, as it did when every row was one height.
    last: rowAt(offsets, rowCount, window.innerHeight - gridTop) + 1 + spare,
  };
}

// Counts fonts finished loading, from the first measure on: a title's width changes when its own font arrives.
function useFontsLoaded(): number {
  const [loaded, setLoaded] = useState(0);
  useLayoutEffect(() => {
    const count = () => setLoaded((value) => value + 1);
    document.fonts.addEventListener("loadingdone", count);
    return () => document.fonts.removeEventListener("loadingdone", count);
  }, []);
  return loaded;
}

// Mounts only the rows near the window, plus the row holding the grid's one Tab stop, so focus is never unmounted.
// Each row keeps room only for what its own captions hold, so rows differ in height. A row's shape comes from its
// titles and the ruler's measures, the same for a row drawn and for one out of sight, which a gap of the same height
// stands in for: drawing a row in or out never moves the page.
export function useRowWindow(
  grid: RefObject<HTMLElement | null>,
  ruler: RefObject<HTMLElement | null>,
  cards: readonly CardWords[],
  active: number,
) {
  const [layout, setLayout] = useState<Layout | undefined>(undefined);
  // Counts the layouts measured: a width, a text size or a font changes the rows' heights and places.
  const [layoutVersion, setLayoutVersion] = useState(0);
  const [range, setRange] = useState<Range>({ first: 0, last: 0 });
  const fontsLoaded = useFontsLoaded();

  const columns = layout?.columns ?? 1;
  const rowCount = Math.ceil(cards.length / columns);
  const lastRow = Math.max(0, rowCount - 1);
  const gap = layout?.gap ?? 0;

  const shapes = useMemo(() => {
    if (!layout) return [];
    return Array.from({ length: rowCount }, (_, row) => rowShape(cards.slice(row * columns, (row + 1) * columns), layout, fontsLoaded));
  }, [cards, layout, rowCount, columns, fontsLoaded]);

  // Where each row starts, from the grid's top; the last entry is past the end.
  const offsets = useMemo(() => {
    const starts = [0];
    for (const shape of shapes) starts.push((starts.at(-1) ?? 0) + (layout?.heights[shapeIndex(shape)] ?? 0) + gap);
    return starts;
  }, [shapes, layout, gap]);

  useLayoutEffect(() => {
    const element = grid.current;
    const rulerElement = ruler.current;
    if (!element || !rulerElement) return;
    const update = () => {
      const next = measureLayout(element, rulerElement);
      if (!next) return;
      if (!layout || !sameLayout(layout, next)) {
        setLayout(next);
        setLayoutVersion((version) => version + 1);
        return;
      }
      const nextRange = visibleRange(offsets, rowCount, next.columns, element.getBoundingClientRect().top);
      setRange((current) => (current.first === nextRange.first && current.last === nextRange.last ? current : nextRange));
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(element);
    for (const row of Array.from(rulerElement.children)) observer.observe(row);
    window.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  });

  const wanted = new Set<number>();
  for (let row = Math.min(range.first, lastRow); row <= Math.min(range.last, lastRow); row += 1) wanted.add(row);
  wanted.add(Math.floor(active / columns));

  const segments: Segment[] = [];
  let next = 0;
  const fill = (until: number) => {
    if (until > next) segments.push({ kind: "gap", row: next, height: (offsets[until] ?? 0) - (offsets[next] ?? 0) - gap });
  };
  for (const row of [...wanted].sort((one, other) => one - other)) {
    fill(row);
    segments.push({ kind: "row", row, shape: shapes[row] ?? usual });
    next = row + 1;
  }
  fill(rowCount);

  const lastMounted = Math.min(range.last, lastRow);
  return { columns, rowCount, segments, lastMounted, layoutVersion };
}
