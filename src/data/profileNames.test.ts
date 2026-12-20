import assert from "node:assert/strict";
import { test } from "node:test";
import { nameProblem } from "./profileNames.ts";

test("each refused name says its own sentence, and anything else the general one", () => {
  assert.equal(nameProblem("name-not-valid", "", "General."), "Enter a name.");
  assert.equal(nameProblem("name-taken", " Leo ", "General."), "Someone here is already called Leo.");
  assert.equal(nameProblem("too-many-people", "Leo", "General."), "This account has as many profiles as it can.");
  assert.equal(nameProblem("not-allowed", "Leo", "General."), "General.");
  assert.equal(nameProblem(null, "Leo", "General."), "General.");
});
