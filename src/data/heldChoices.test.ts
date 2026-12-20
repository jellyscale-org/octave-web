import assert from "node:assert/strict";
import { test } from "node:test";
import { defaultBrowseChoices } from "./preferences.ts";
import { withChoice } from "./heldChoices.ts";

test("a choice remembered for the profile showing joins its choices", () => {
  const held = { profile: "robin", choices: { ...defaultBrowseChoices } };
  assert.equal(withChoice(held, "robin", "filmsSort", "newest").choices.filmsSort, "newest");
});

test("a choice remembered late, after another profile began showing, never joins that profile's choices", () => {
  const held = { profile: "sam", choices: { ...defaultBrowseChoices } };
  const next = withChoice(held, "robin", "filmsSort", "newest");
  assert.equal(next.profile, "sam");
  assert.equal(next.choices.filmsSort, "titleAsc");
});
