const windowMargin = 8;

export interface MenuPoint {
  x: number;
  y: number;
  // Where the menu ends when there is no room below: above the pointer, or above the focused item.
  flipY: number;
  // x is the menu's right edge, for a menu that ends at its trigger's right edge.
  alignRight?: boolean;
  // The menu ends at y, over its trigger: its control sits at the foot of its column.
  above?: boolean;
}

// Above the element, beginning at its leading edge.
export function pointAbove(element: Element | null): MenuPoint {
  const box = element?.getBoundingClientRect();
  return { x: box?.left ?? 0, y: box?.top ?? 0, flipY: box?.top ?? 0, above: true };
}

function fit(start: number, flippedEnd: number, size: number, room: number): number {
  if (start + size <= room - windowMargin) return Math.max(windowMargin, start);
  const flipped = flippedEnd - size;
  return Math.max(windowMargin, Math.min(flipped, room - windowMargin - size));
}

export function placeMenu(menu: HTMLElement, point: MenuPoint): void {
  // Measured from the corner: near an edge the browser would squeeze the menu and report that width.
  menu.style.setProperty("--menu-x", "0px");
  menu.style.setProperty("--menu-y", "0px");
  const { offsetWidth, offsetHeight } = menu;
  const { clientWidth, clientHeight } = document.documentElement;
  const startX = point.alignRight ? point.x - offsetWidth : point.x;
  menu.style.setProperty("--menu-x", `${fit(startX, startX, offsetWidth, clientWidth)}px`);
  const startY = point.above ? point.y - offsetHeight : point.y;
  menu.style.setProperty("--menu-y", `${fit(startY, point.flipY, offsetHeight, clientHeight)}px`);
}
