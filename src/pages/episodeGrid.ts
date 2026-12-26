// How the arrows, Home and End move among a season's episodes.
export const gridKeys = new Set(["ArrowRight", "ArrowLeft", "ArrowDown", "ArrowUp", "Home", "End"]);

// The card a key moves to: the next or previous, the one a row below or above as the grid is drawn, or either end,
// passing over cards that don't play. None where the key leads past the grid's edge.
export function cardAfter(key: string, index: number, reachable: readonly number[], columns: number): number | undefined {
  if (key === "Home") return reachable[0];
  if (key === "End") return reachable.at(-1);
  const steps: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: columns, ArrowUp: -columns };
  const step = steps[key] ?? 0;
  if (step > 0) return reachable.find((at) => at >= index + step);
  return reachable.findLast((at) => at <= index + step);
}

// How many cards the grid draws across, as laid out.
export function columnsOf(list: HTMLElement | null): number {
  const template = list ? getComputedStyle(list).gridTemplateColumns : "none";
  // A list of rows is one across.
  if (template === "none") return 1;
  return template.split(" ").filter(Boolean).length;
}
