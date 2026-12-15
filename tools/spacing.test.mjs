import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { findFailures, findStaleExceptions, readSteps } from "./spacing.mjs";
import { root } from "./token-source.mjs";

const steps = readSteps(readFileSync(join(root, "src/tokens.css"), "utf8"));

const check = (css, withExceptions = []) => findFailures([{ path: "src/sample.css", text: css }], steps, withExceptions);

test("a raw gap fails with its file, line, value and nearest step", () => {
  const failures = check(".row {\n  color: red;\n  gap: 10px;\n}");
  assert.equal(failures.length, 1);
  assert.match(failures[0], /^src\/sample\.css:3: gap: 10px;/);
  assert.match(failures[0], /nearest is s \(8px\)/);
});

test("every spacing property and its logical forms are checked", () => {
  const properties = ["margin", "margin-inline-start", "padding-block", "row-gap", "column-gap", "inset", "inset-inline-end", "scroll-padding-inline"];
  for (const property of properties) {
    assert.equal(check(`.box { ${property}: 12px; }`).length, 1, property);
  }
});

test("a rem length and a negated step name their nearest step", () => {
  assert.match(check(".box { padding: 1.5rem; }")[0], /nearest is l \(24px\)/);
  assert.match(check(".box { margin-inline-start: -5px; }")[0], /nearest is -xs \(-4px\)/);
});

test("steps, zero, auto, safe areas, hairlines and sizes pass", () => {
  const css = `
    .box {
      margin: 0 auto;
      padding: var(--sys-space-m) var(--page-inset);
      gap: calc(var(--sys-space-s) * -1);
      inset-block-start: calc(100% + var(--sys-space-xs));
      padding-block-end: max(var(--sys-space-m), env(safe-area-inset-bottom));
      margin-block-start: calc((1lh - var(--sys-size-icon)) / 2);
      inset-block: min(0px, calc((100% - var(--sys-size-target-min) * 2) / 2));
      margin-inline: calc(var(--ref-border-hairline) * -1);
    }`;
  assert.deepEqual(check(css), []);
});

test("a raw length hidden inside calc or a fallback still fails", () => {
  assert.equal(check(".box { padding: calc(var(--sys-space-m) + 3px); }").length, 1);
  assert.equal(check(".box { margin: var(--gap, 6px); }").length, 1);
});

test("comments, custom properties not named for room and other properties are not spacing", () => {
  const css = "/* gap: 10px; */ .box { --column-width: 10px; width: 10px; border-width: 3px; }";
  assert.deepEqual(check(css), []);
});

test("an exception passes only the value it names, and a stale one fails", () => {
  const excepted = [{ path: "src/sample.css", property: "padding", value: "2px", reason: "drawn shape" }];
  assert.deepEqual(check(".box { padding: 2px; }", excepted), []);
  assert.equal(check(".box { padding: 3px; }", excepted).length, 1);
  assert.equal(check(".box { margin: 2px; }", excepted).length, 1);
  assert.equal(findStaleExceptions([{ path: "src/sample.css", text: ".box { padding: var(--sys-space-s); }" }], excepted).length, 1);
});

test("a property or unit written in capitals is still checked", () => {
  assert.equal(check(".box { GAP: 10PX; }").length, 1);
  assert.equal(check(".box { Margin-Inline: 1.5REM; }").length, 1);
  assert.match(check(".box { GAP: 10PX; }")[0], /nearest is s \(8px\)/);
});

test("the legacy grid gap names are checked", () => {
  for (const property of ["grid-gap", "grid-row-gap", "grid-column-gap"]) {
    assert.equal(check(`.box { ${property}: 12px; }`).length, 1, property);
    assert.deepEqual(check(`.box { ${property}: var(--sys-space-m); }`), [], property);
  }
});

test("a custom property named for room can't hold a raw length", () => {
  for (const name of ["--foo-gap", "--page-inset", "--card-pad", "--row-margin", "--Stage-Space"]) {
    assert.equal(check(`.box { ${name}: 12px; }`).length, 1, name);
    assert.equal(check(`.box { ${name}: 1.5rem; }`).length, 1, name);
    assert.deepEqual(check(`.box { ${name}: var(--sys-space-m); }`), [], name);
  }
  assert.deepEqual(check(".box { --foo-gap: 0; --edge: 12px; --width-pad: 3.75vw; }"), []);
});

test("an exception covers a custom property too", () => {
  const excepted = [{ path: "src/sample.css", property: "--foo-gap", value: "12px", reason: "sized" }];
  assert.deepEqual(check(".box { --foo-gap: 12px; }", excepted), []);
});

test("an exception goes stale when its property is gone or its match is only in a comment", () => {
  const excepted = [{ path: "src/sample.css", property: "padding", value: "2px", reason: "drawn shape" }];
  const stale = (text) => findStaleExceptions([{ path: "src/sample.css", text }], excepted).length;
  assert.equal(stale(".box { padding: 2px; }"), 0);
  assert.equal(stale(".box { margin: 2px; }"), 1);
  assert.equal(stale("/* padding: 2px; */ .box { padding: var(--sys-space-s); }"), 1);
});
