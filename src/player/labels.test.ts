import assert from "node:assert/strict";
import { test } from "node:test";
import { composeLabels, languageName, languageNames, numberLabels, sortByLabel, sortedChoices, trackLabels } from "./labels.ts";

test("a region or script names a track only where another track of that language differs", () => {
  assert.equal(languageName("por-BR"), "Portuguese");
  assert.deepEqual(languageNames(["por-BR"]), ["Portuguese"]);
  assert.deepEqual(languageNames(["sk-SK"]), ["Slovak"]);
  assert.deepEqual(languageNames(["por-BR", "por-PT"]), ["Brazilian Portuguese", "European Portuguese"]);
  assert.deepEqual(languageNames(["zho-Hant", "zho-Hans"]), ["Traditional Chinese", "Simplified Chinese"]);
  assert.deepEqual(languageNames(["por-BR", "por-BR"]), ["Portuguese", "Portuguese"]);
});

test("an unknown or missing code keeps its name and never crashes", () => {
  assert.deepEqual(languageNames([null, "und", "not-a-code"]), [
    "Undetermined language", "Undetermined language", "Undetermined language",
  ]);
});

test("a mark stays after the language, including where a script tells tracks apart", () => {
  assert.deepEqual(trackLabels([
    { language: "eng", forced: true },
    { language: "eng", forDeaf: true },
  ]), ["English (signs and foreign words only)", "English, for deaf and hard of hearing"]);
  assert.deepEqual(trackLabels([{ language: "zho-Hant" }, { language: "zho-Hans" }]), [
    "Traditional Chinese", "Simplified Chinese",
  ]);
  assert.deepEqual(trackLabels([{ language: "zho-Hant", forced: true }, { language: "zho-Hans" }]), [
    "Traditional Chinese (signs and foreign words only)", "Simplified Chinese",
  ]);
});

test("alike tracks in the player keep one name each", () => {
  assert.deepEqual(trackLabels([{ language: "eng" }, { language: "eng" }]), ["English", "English (2)"]);
});

test("a file's subtitles sort by the composed name, not the plain language", () => {
  const names = composeLabels([{ language: "por-PT" }, { language: "por-BR" }]);
  const entries = names.map((name) => ({ name }));
  const ordered = sortByLabel(entries, (entry) => entry.name);
  assert.deepEqual(numberLabels(ordered.map((entry) => entry.name)), [
    "Brazilian Portuguese", "European Portuguese",
  ]);
});

test("subtitle choices sort by the name shown, with the id still naming the track to play", () => {
  assert.deepEqual(sortedChoices([
    { id: "spa", marks: { language: "spa" } },
    { id: "eng-2", marks: { language: "eng" } },
    { id: "fre", marks: { language: "fre" } },
    { id: "eng-1", marks: { language: "eng" } },
  ]), [
    { id: "eng-2", label: "English" },
    { id: "eng-1", label: "English (2)" },
    { id: "fre", label: "French" },
    { id: "spa", label: "Spanish" },
  ]);

  assert.deepEqual(sortedChoices([
    { id: "portugal", marks: { language: "por-PT" } },
    { id: "brazil", marks: { language: "por-BR" } },
  ]), [
    { id: "brazil", label: "Brazilian Portuguese" },
    { id: "portugal", label: "European Portuguese" },
  ]);
});
