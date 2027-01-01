import assert from "node:assert/strict";
import { test } from "node:test";
import { menuBox, menuCap, menuGap, rowScroll, scrollEdges, type MenuPoint } from "./menuPlacement.ts";

const view = { width: 1440, height: 1000, headerBottom: 72 };

// A button 44 tall with its top at the given place, 200 from the window's left; the gap is the caller's.
function button(top: number, left = 200): MenuPoint {
  return { x: left, y: top + 44 + menuGap, flipY: top - menuGap };
}

const tall = { width: 260, height: 1200 };
const short = { width: 260, height: 150 };

test("a menu that fits below its button opens there, 8 below it, at its full height", () => {
  const box = menuBox(button(300), short, view);
  assert.deepEqual(box, { x: 200, y: 352, maxHeight: menuCap });
});

test("a long menu is capped at 360 tall and scrolls, never the window's height", () => {
  const box = menuBox(button(300), tall, view);
  assert.equal(box.y, 352);
  assert.equal(box.maxHeight, menuCap);
});

test("with five rows' room below, a long menu still opens below, capped by that room", () => {
  // The button's foot at 744 and the gap leave 1000 - 8 - 752 = 240 below; above has more, but five rows fit.
  const box = menuBox(button(700), tall, view);
  assert.equal(box.y, 752);
  assert.equal(box.maxHeight, 240);
});

test("with less than five rows' room below, a long menu opens above where there is more room", () => {
  // 1000 - 8 - 762 = 230 below, short of five rows; above, from 80 to 702, is more, so it opens there at 360.
  const box = menuBox(button(710), tall, view);
  assert.equal(box.maxHeight, menuCap);
  assert.equal(box.y + menuCap, 702);
});

test("with too little room below, it opens above, 8 over the button, and stays clear of the header", () => {
  const box = menuBox(button(850), tall, view);
  // Above: from 72 + 8 to 850 - 8 is 762, capped at 360, ending 8 over the button.
  assert.equal(box.maxHeight, menuCap);
  assert.equal(box.y + menuCap, 842);
});

test("opening above, a menu between the header and its button takes only the room there", () => {
  const box = menuBox(button(300), tall, { ...view, height: 420 });
  // Below: 420 - 8 - 352 is 60. Above: 292 - 80 is 212, more, so above, from 80 down to 292.
  assert.equal(box.maxHeight, 212);
  assert.equal(box.y, 80);
  assert.ok(box.y >= view.headerBottom + 8);
});

test("a short menu above ends 8 over its button, at its own height", () => {
  const box = menuBox(button(900), short, view);
  assert.equal(box.y, 892 - short.height);
  assert.equal(box.y + short.height + menuGap, 900);
});

test("when below has as much room as above, it opens below", () => {
  const box = menuBox({ x: 200, y: 500, flipY: 488 }, tall, { width: 1440, height: 908, headerBottom: 72 });
  // Below: 908 - 8 - 500 = 400 fits the cap, so below.
  assert.equal(box.y, 500);
});

test("with no header showing, the window's top margin is the ceiling", () => {
  const box = menuBox(button(300), tall, { ...view, height: 420, headerBottom: -60 });
  assert.equal(box.y, 8);
  assert.equal(box.maxHeight, 284);
});

test("a menu never leaves the window sideways, keeping 8 clear of each edge", () => {
  assert.equal(menuBox(button(300, 1300), short, view).x, 1440 - 8 - short.width);
  assert.equal(menuBox(button(300, 2), short, view).x, 8);
});

test("a menu opened from a button inside the header still keeps 8 clear of the header's foot", () => {
  // The account button ends at 54 inside a header ending at 64: 8 under the button is 62, so the header wins at 72.
  const header = { ...view, headerBottom: 64 };
  const box = menuBox({ x: 1382, y: 62, flipY: 2, alignRight: true }, short, header);
  assert.equal(box.y, 72);
  assert.equal(box.x, 1382 - short.width);
  // The room below is measured from there.
  assert.equal(menuBox({ x: 1382, y: 62, flipY: 2, alignRight: true }, tall, { ...header, height: 300 }).maxHeight, 300 - 8 - 72);
});

test("a menu ending at its button's right edge lines up with it", () => {
  const box = menuBox({ x: 1400, y: 60, flipY: 4, alignRight: true }, short, { ...view, headerBottom: 0 });
  assert.equal(box.x, 1400 - short.width);
});

// A list from 100 to 400 on the screen, and a row 44 tall at the given place.
const list = { top: 100, bottom: 400 };
const row = (top: number) => ({ top, bottom: top + 44 });

test("on opening, the chosen row is scrolled to the list's middle", () => {
  // The row's middle at 922 comes to the list's middle at 250.
  assert.equal(rowScroll(list, row(900), 29, true), 672);
});

test("on opening, a chosen row that shows whole from the list's top leaves the list there", () => {
  // Its foot at 371 is the last that stands clear of the fade 29 deep at the list's foot.
  assert.equal(rowScroll(list, row(120), 29, true), 0);
  assert.equal(rowScroll(list, row(327), 29, true), 0);
  assert.equal(rowScroll(list, row(328), 29, true), 100);
});

test("moving focus scrolls only as far as shows the row whole, clear of the fade below or above", () => {
  // Below the foot: its foot 29 above the list's.
  assert.equal(rowScroll(list, row(380), 29, false), 53);
  // Above the top: its top 29 below the list's.
  assert.equal(rowScroll(list, row(90), 29, false), -39);
  // Already clear of both edges: no scroll.
  assert.equal(rowScroll(list, row(200), 29, false), 0);
});

test("in a list barely taller than a row, the row is shown whole even where the fades can't be cleared", () => {
  const tight = { top: 100, bottom: 160 };
  // 16 to spare: the row keeps 8 from each edge, not 29.
  assert.equal(rowScroll(tight, row(150), 29, false), 42);
});

test("a list scrolls, with rows hidden past an edge only where it has scrolled from that edge", () => {
  assert.deepEqual(scrollEdges({ scrollTop: 0, scrollHeight: 300, clientHeight: 300 }), { scrolls: false, above: false, below: false });
  assert.deepEqual(scrollEdges({ scrollTop: 0, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: false, below: true });
  assert.deepEqual(scrollEdges({ scrollTop: 300, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: true, below: true });
  assert.deepEqual(scrollEdges({ scrollTop: 599.5, scrollHeight: 900, clientHeight: 300 }), { scrolls: true, above: true, below: false });
});

test("the space after a list's last row is no hidden row", () => {
  const fits = { scrollTop: 0, scrollHeight: 320, clientHeight: 300 };
  assert.deepEqual(scrollEdges(fits, 24), { scrolls: true, above: false, below: false });
  assert.deepEqual(scrollEdges({ ...fits, scrollHeight: 340 }, 24), { scrolls: true, above: false, below: true });
});

test("a tall menu passes the cap where the room above its button allows, and no further", () => {
  const long = { width: 260, height: 480 };
  const fits = menuBox({ ...button(850), tall: true }, long, view);
  assert.deepEqual([fits.maxHeight >= 480, fits.y + 480], [true, 842]);
  // Above: from 80 to 402.
  const short = menuBox({ ...button(410), tall: true }, long, { ...view, height: 500 });
  assert.equal(short.maxHeight, 322);
});
