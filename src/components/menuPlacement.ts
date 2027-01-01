// Kept clear of the window's edges and of the header's foot.
const windowMargin = 8;
// A menu stands this far from the button that opened it.
export const menuGap = 8;
// The tallest a menu grows: about eight rows; more scroll inside it.
export const menuCap = 360;
// Room for five rows below the button, with the menu's padding and Off's hairline, is enough to open there, even when
// the menu is taller.
const leastBelow = 240;

export interface MenuPoint {
  // Where the menu starts: a pointer, or under its button, past the gap.
  x: number;
  y: number;
  // Where the menu ends when it opens above: the pointer, or over its button, past the gap.
  flipY: number;
  // x is the menu's right edge, for a menu that ends at its trigger's right edge.
  alignRight?: boolean;
  // May grow past the usual cap, as far as the room on its side.
  tall?: boolean;
}

export interface MenuView {
  width: number;
  height: number;
  // The visible header's foot, 0 where none shows above the trigger.
  headerBottom: number;
}

export interface MenuBox {
  x: number;
  y: number;
  maxHeight: number;
}

// Under the button where the menu fits there, or where five rows do; else on the side with more room, and never over
// the button. Its height is capped by the room on that side, so its rows scroll inside it and the page never does. It
// stays 8 clear of the visible header even when opened from inside it, as the account menu is.
export function menuBox(point: MenuPoint, size: { width: number; height: number }, view: MenuView): MenuBox {
  const ceiling = Math.max(0, view.headerBottom) + windowMargin;
  const top = Math.max(point.y, ceiling);
  const below = view.height - windowMargin - top;
  const above = point.flipY - ceiling;
  const cap = point.tall ? Infinity : menuCap;
  const wanted = Math.min(size.height, cap);
  const downward = below >= wanted || below >= leastBelow || below >= above;
  const maxHeight = Math.max(0, Math.min(cap, downward ? below : above));
  const y = downward ? top : point.flipY - Math.min(wanted, maxHeight);
  const start = point.alignRight ? point.x - size.width : point.x;
  const x = Math.max(windowMargin, Math.min(start, view.width - windowMargin - size.width));
  return { x, y, maxHeight };
}

// Under a button, its left edge level with the button's, or its right edge where it ends at the button's right.
export function pointAround(element: Element | null, alignRight = false): MenuPoint {
  const box = element?.getBoundingClientRect();
  const x = alignRight ? box?.right : box?.left;
  return { x: x ?? 0, y: (box?.bottom ?? 0) + menuGap, flipY: (box?.top ?? 0) - menuGap, alignRight };
}

// The header's foot, which is above the window where the header has scrolled away.
function headerBottom(): number {
  return document.querySelector(".header")?.getBoundingClientRect().bottom ?? 0;
}

export interface ScrollEdges {
  scrolls: boolean;
  above: boolean;
  below: boolean;
}

// Whether a list scrolls, and whether rows are hidden past its top or its foot; neither a pixel's rounding nor the space
// after the last row is a row.
export function scrollEdges({ scrollTop, scrollHeight, clientHeight }: { scrollTop: number; scrollHeight: number; clientHeight: number }, footSpace = 0): ScrollEdges {
  return { scrolls: scrollHeight - clientHeight > 1, above: scrollTop > 1, below: scrollHeight - clientHeight - scrollTop - footSpace > 1 };
}

// A sheet's rows run to its foot, with the space there after the last of them.
function spaceAfterRows(list: HTMLElement): number {
  return list.closest(".menu-sheet") ? parseFloat(getComputedStyle(list).paddingBottom) : 0;
}

function menuList(menu: HTMLElement): HTMLElement | null {
  return menu.querySelector<HTMLElement>(".menu__list:not(.menu__list--pinned)");
}

// Marks the menu where its list scrolls and where rows are hidden past an edge, which fades there (menu.css).
export function markEdges(menu: HTMLElement, list = menuList(menu)): void {
  const edges = list ? scrollEdges(list, spaceAfterRows(list)) : { scrolls: false, above: false, below: false };
  menu.toggleAttribute("data-scrolls", edges.scrolls);
  menu.toggleAttribute("data-more-above", edges.above);
  menu.toggleAttribute("data-more-below", edges.below);
}

export interface Span {
  top: number;
  bottom: number;
}

// How far a list scrolls to show a row whole, kept this far from its edges where it has the room. On opening, a list
// stays at its top where the row shows whole from there; else the row stands in the middle.
export function rowScroll(room: Span, place: Span, edge: number, centered: boolean): number {
  const slack = (room.bottom - room.top) - (place.bottom - place.top);
  if (centered) return place.bottom + edge <= room.bottom ? 0 : place.top - room.top - slack / 2;
  const clear = Math.min(edge, Math.max(0, slack / 2));
  if (place.top - clear < room.top) return Math.floor(place.top - clear - room.top);
  if (place.bottom + clear > room.bottom) return Math.ceil(place.bottom + clear - room.bottom);
  return 0;
}

// Shortens a sheet whose list goes on past its foot until two thirds of the last row in view shows, so that the row is
// plainly cut and more can be seen to follow. It takes less than one row.
export function endInsideRow(menu: HTMLElement, list = menuList(menu), rows: ArrayLike<Element> = list?.children ?? []): void {
  const sheet = menu.closest<HTMLElement>(".sheet-dialog");
  if (!sheet || !list) return;
  sheet.style.removeProperty("--sheet-trim");
  const foot = list.getBoundingClientRect().bottom;
  const cuts = Array.from(rows, (item) => item.getBoundingClientRect()).map((row) => ({ at: row.top + (row.height * 2) / 3, bottom: row.bottom }));
  const cut = cuts.findLast((row) => row.at <= foot);
  if (!cut || (cuts.at(-1)?.bottom ?? 0) <= foot) return;
  sheet.style.setProperty("--sheet-trim", `${foot - cut.at}px`);
}

// Scrolls the menu's list, and nothing around it, so the row shows whole, ring and all, clear of the fades at its
// edges; or, on opening, from the list's top where the row fits in view from there, else with the row in the middle.
export function showRow(menu: HTMLElement, row: Element | null, centered = false): void {
  const list = menuList(menu);
  if (!list || !row || !menu.contains(row)) return;
  if (list.contains(row)) scrollList(menu, list, row, centered);
  // In a window too short for the least its list shows, the sheet or the menu scrolls as well.
  row.scrollIntoView({ block: "nearest" });
}

function scrollList(menu: HTMLElement, list: HTMLElement, row: Element, centered: boolean): void {
  // The same panel may have been scrolled before, as More's is when its versions open.
  if (centered) list.scrollTop = 0;
  const fade = parseFloat(getComputedStyle(menu).getPropertyValue("--menu-fade")) || 0;
  const style = getComputedStyle(row);
  const ring = (parseFloat(style.outlineWidth) || 0) + (parseFloat(style.outlineOffset) || 0);
  const by = rowScroll(list.getBoundingClientRect(), row.getBoundingClientRect(), fade + ring, centered);
  if (by !== 0) list.scrollBy({ top: by });
}

// Lifts the menu into the top layer, above the header and every stage, then places it from its point.
export function placeMenu(menu: HTMLElement, point: MenuPoint): void {
  if (menu.popover && !menu.matches(":popover-open")) menu.showPopover();
  // Placed again, the list keeps where it was scrolled to, which measuring it at full height would move.
  const list = menuList(menu);
  const scrolled = list?.scrollTop ?? 0;
  // Measured from the corner, at its full height: near an edge the browser would squeeze the menu and report that.
  menu.style.setProperty("--menu-x", "0px");
  menu.style.setProperty("--menu-y", "0px");
  if (point.tall) menu.style.setProperty("--menu-max", "none");
  else menu.style.removeProperty("--menu-max");
  const view = { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight, headerBottom: headerBottom() };
  const box = menuBox(point, { width: menu.offsetWidth, height: menu.offsetHeight }, view);
  menu.style.setProperty("--menu-x", `${box.x}px`);
  menu.style.setProperty("--menu-y", `${box.y}px`);
  menu.style.setProperty("--menu-max", `${box.maxHeight}px`);
  if (list) list.scrollTop = scrolled;
  markEdges(menu);
}

// Keeps an open menu by its button, checked once a frame: a resize, a scroll, or the page laying itself out again
// afterward, as a title's stage does across 600 px some frames after the resize, can each move it. Placed again only
// on its first frame and when the button, the window or the header moved, with the focused row still in view.
// Returns what stops it.
export function followAnchor(menu: HTMLElement, point: () => MenuPoint): () => void {
  let placed = "";
  let frame = requestAnimationFrame(function check() {
    const at = point();
    const now = [at.x, at.y, at.flipY, document.documentElement.clientWidth, document.documentElement.clientHeight, headerBottom()].join();
    if (now !== placed) {
      placeMenu(menu, at);
      showRow(menu, document.activeElement);
    }
    placed = now;
    frame = requestAnimationFrame(check);
  });
  return () => cancelAnimationFrame(frame);
}
