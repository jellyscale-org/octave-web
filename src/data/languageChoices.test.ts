import assert from "node:assert/strict";
import test from "node:test";
import { languageChoices, startLanguage } from "./languageChoices.ts";

test("the interface language comes first, then every language A to Z, none by its code", () => {
  const labels = languageChoices([], "fr-CA").map((choice) => choice.label);
  assert.equal(labels[0], "French");
  const rest = labels.slice(1);
  assert.deepEqual(rest, [...rest].sort((first, second) => first.localeCompare(second, "en")));
  assert.ok(languageChoices([], "en-US").every((choice) => choice.label !== choice.code));
});

test("a kept language the list lacks is offered, told from its plain language", () => {
  const choices = languageChoices(["por-BR", "xyz-none", null], "en-US");
  const labels = choices.filter((choice) => choice.code.startsWith("por")).map((choice) => choice.label);
  assert.deepEqual(labels, ["Brazilian Portuguese", "Portuguese"]);
  assert.ok(choices.some((choice) => choice.code === "xyz-none"));
});

test("subtitles start on the interface language's track code, or English where the list has none", () => {
  assert.equal(startLanguage("fr-CA"), "fra");
  assert.equal(startLanguage("zh-TW"), "zho");
  assert.equal(startLanguage("tlh"), "eng");
  assert.equal(startLanguage(undefined), "eng");
});
