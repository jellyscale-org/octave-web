import { expect, type Locator, type Page } from "@playwright/test";

// Whether the browser may open its own menu for the link: a long touch or the mouse's other button asks for it.
export function opensBrowserMenu(link: Locator): Promise<boolean> {
  return link.evaluate((element) => element.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
}

// Past the moment a held finger brings the name.
export const pastLongPress = 700;

interface Point { x: number; y: number }

export async function middleOf(link: Locator): Promise<Point> {
  const box = await link.boundingBox();
  if (!box) throw new Error("a link to hold is not drawn");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

export async function fingers(page: Page) {
  const session = await page.context().newCDPSession(page);
  const send = (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", points: Point[], firstId = 0) =>
    session.send("Input.dispatchTouchEvent", { type, touchPoints: points.map((point, index) => ({ ...point, id: firstId + index })) });
  return {
    down: (...points: Point[]) => send("touchStart", points),
    move: (...points: Point[]) => send("touchMove", points),
    lift: () => send("touchEnd", []),
    liftSecond: (point: Point) => send("touchEnd", [point], 1),
    cancel: () => send("touchCancel", []),
  };
}

// The browser sends its click just after the finger lifts.
export async function expectStillOn(page: Page, address: string) {
  await page.waitForTimeout(300);
  expect(page.url()).toBe(address);
}

export async function expectInsideWindow(page: Page, tip: Locator) {
  const box = await tip.evaluate((element) => {
    const range = document.createRange();
    range.selectNodeContents(element);
    const words = range.getBoundingClientRect();
    const frame = element.getBoundingClientRect();
    return { left: Math.min(words.left, frame.left), right: Math.max(words.right, frame.right), top: frame.top };
  });
  expect(box.left).toBeGreaterThanOrEqual(0);
  expect(box.right).toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
  expect(box.top).toBeGreaterThanOrEqual(0);
}

// Whether nothing on the page lies over the tip, from one side to the other. Presses go through a tip, so it takes them
// for as long as the question is asked.
export function uncovered(tip: Locator): Promise<boolean> {
  return tip.evaluate((element: HTMLElement) => {
    const { left, width, top, height } = element.getBoundingClientRect();
    element.style.pointerEvents = "auto";
    const hits = [0.1, 0.5, 0.9].map((part) => document.elementFromPoint(left + width * part, top + height / 2));
    element.style.removeProperty("pointer-events");
    return hits.every((hit) => hit === element);
  });
}
