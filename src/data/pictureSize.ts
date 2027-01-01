// The size a server's picture is asked for at. A slot's own `srcset` would let the browser pick a copy narrower than
// the screen's pixels, which looks soft on a dense one, so the width is chosen here.

// The widths the server offers (getPicture); anything wider is the stored original.
const offered = [300, 600, 1920];
const original = Infinity;

export function widthFor(need: number): number {
  return offered.find((width) => width >= need) ?? original;
}

// How many of the screen's pixels a picture of this shape (width over height) is drawn across: one cropped to cover its
// box reaches past the box's shorter side, one shown whole stays inside it.
export function neededWidth(box: { width: number; height: number }, ratio: number, cover: boolean, density: number): number {
  const drawn = cover ? Math.max(box.width, box.height * ratio) : Math.min(box.width, box.height * ratio);
  return drawn * density;
}

// Links whose sized copy failed: every slot asks for their original from then on.
const unsized = new Set<string>();

// The sample's pictures are part of the app and come in one size.
const sizeable = (link: string) => link.includes("/api/stream/") && !unsized.has(link);

export function sizedAddress(link: string, width: number): string {
  return width !== original && sizeable(link) ? `${link}?w=${width}` : link;
}

// Whether the address that failed was a sized one, so the original is still to try.
export function noteSizedFailed(link: string, failed: string): boolean {
  if (failed === link) return false;
  unsized.add(link);
  return true;
}

// The widest copy of each picture loaded so far, which the browser has at hand.
const held = new Map<string, number>();

export function heldWidth(link: string): number | undefined {
  return held.get(link);
}

export function noteHeld(link: string, width: number): void {
  held.set(link, Math.max(width, held.get(link) ?? 0));
}
