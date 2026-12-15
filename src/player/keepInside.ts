// The least room a tooltip or the pointed time keeps from the window's edge.
const edge = 8;

// How far to move a box sideways so it sits wholly inside a window this wide.
export function shiftInside(left: number, right: number, windowWidth: number): number {
  if (left < edge) return edge - left;
  if (right > windowWidth - edge) return windowWidth - edge - right;
  return 0;
}

// Measures the box where it would sit unmoved, then moves it inside the window through --shift.
export function keepInside(element: HTMLElement | null) {
  if (!element) return;
  element.style.setProperty("--shift", "0px");
  const box = element.getBoundingClientRect();
  element.style.setProperty("--shift", `${shiftInside(box.left, box.right, document.documentElement.clientWidth)}px`);
}
