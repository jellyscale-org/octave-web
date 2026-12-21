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
  ]), ["English · Signs & foreign", "English · Deaf & hard of hearing"]);
  assert.deepEqual(trackLabels([{ language: "zho-Hant" }, { language: "zho-Hans" }]), [
    "Traditional Chinese", "Simplified Chinese",
  ]);
  assert.deepEqual(trackLabels([{ language: "zho-Hant", forced: true }, { language: "zho-Hans" }]), [
    "Traditional Chinese · Signs & foreign", "Simplified Chinese",
  ]);
});

test("every applicable mark shows, while one mark or none keeps its label", () => {
  assert.deepEqual(trackLabels([
    { language: "eng" },
    { language: "eng", forced: true },
    { language: "eng", forDeaf: true },
    { language: "eng", forced: true, forDeaf: true },
  ]), [
    "English",
    "English · Signs & foreign",
    "English · Deaf & hard of hearing",
    "English · Signs & foreign, deaf & hard of hearing",
  ]);
  assert.deepEqual(trackLabels([
    { language: "eng", audioDescription: true },
    { language: "eng", audioDescription: true, forDeaf: true },
  ]), [
    "English · Audio description",
    "English · Audio description, deaf & hard of hearing",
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
  ], "en-US"), [
    { id: "eng-2", label: "English" },
    { id: "eng-1", label: "English (2)" },
    { id: "fre", label: "French" },
    { id: "spa", label: "Spanish" },
  ]);

  assert.deepEqual(sortedChoices([
    { id: "portugal", marks: { language: "por-PT" } },
    { id: "brazil", marks: { language: "por-BR" } },
  ], "en-US"), [
    { id: "brazil", label: "Brazilian Portuguese" },
    { id: "portugal", label: "European Portuguese" },
  ]);
});

test("an English interface puts English subtitle choices first and keeps the rest in order", () => {
  const choices = [
    { id: "albanian", marks: { language: "sqi" } },
    { id: "arabic", marks: { language: "ara" } },
    { id: "english-2", marks: { language: "eng" } },
    { id: "french", marks: { language: "fre" } },
    { id: "english-1", marks: { language: "eng" } },
  ];
  assert.deepEqual(sortedChoices(choices, "en-US"), [
    { id: "english-2", label: "English" },
    { id: "english-1", label: "English (2)" },
    { id: "albanian", label: "Albanian" },
    { id: "arabic", label: "Arabic" },
    { id: "french", label: "French" },
  ]);
});

test("matching variants keep their order, and an unknown interface or no match keeps today's order", () => {
  const variants = [
    { id: "portugal", marks: { language: "por-PT" } },
    { id: "brazil", marks: { language: "por-BR" } },
  ];
  assert.deepEqual(sortedChoices(variants, "pt-BR"), [
    { id: "brazil", label: "Brazilian Portuguese" },
    { id: "portugal", label: "European Portuguese" },
  ]);

  const choices = [
    { id: "albanian", marks: { language: "sqi" } },
    { id: "arabic", marks: { language: "ara" } },
    { id: "english", marks: { language: "eng" } },
    { id: "french", marks: { language: "fre" } },
  ];
  const today = [
    { id: "albanian", label: "Albanian" },
    { id: "arabic", label: "Arabic" },
    { id: "english", label: "English" },
    { id: "french", label: "French" },
  ];
  assert.deepEqual(sortedChoices(choices, "jpn"), today);
  assert.deepEqual(sortedChoices(choices, "und"), today);
  assert.deepEqual(sortedChoices(choices, "??"), today);
});

test("every subtitle purpose follows one middle dot in the design's order, and the list order never follows the words", () => {
  assert.deepEqual(trackLabels([{ language: "eng", forced: true, audioDescription: true, forDeaf: true }]), [
    "English · Signs & foreign, audio description, deaf & hard of hearing",
  ]);
  const choices = [
    { id: "both", marks: { language: "eng", forced: true, forDeaf: true } },
    { id: "deaf", marks: { language: "eng", forDeaf: true } },
    { id: "french", marks: { language: "fra" } },
    { id: "forced", marks: { language: "eng", forced: true } },
    { id: "plain", marks: { language: "eng" } },
  ];
  assert.deepEqual(sortedChoices(choices, "en-US").map((choice) => choice.id), ["plain", "forced", "deaf", "both", "french"]);
});
