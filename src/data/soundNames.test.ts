import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import { soundNames } from "./soundNames.ts";

const commentary = (title?: string, fields: Partial<Track> = {}) => ({
  id: title ?? "untitled", kind: "audio", codec: "ac3", channels: 2, language: "eng", default: false, forced: false,
  hearingImpaired: false, commentary: true, audioDescription: false, text: false, image: false, beside: false, title, ...fields,
}) as Track;

const rows = (...tracks: Track[]) => soundNames(tracks).map(({ label, detail }) => [label.replace(/[\u2068\u2069]/g, ""), detail]);
const lines = (...tracks: Track[]) => rows(...tracks).map(([line]) => line);
const stereo = "English stereo, Dolby Digital";

test("a commentary is named by the file's words, with the sound and no purpose beneath", () => {
  assert.deepEqual(rows(commentary("Commentary by Mira Holt / Jon Vale"), commentary("The sound team")), [
    ["Commentary by Mira Holt / Jon Vale", stereo],
    ["Commentary: The sound team", stereo],
  ]);
  assert.deepEqual(rows(commentary("Commentary with Mira Holt", { hearingImpaired: true })), [
    ["Commentary with Mira Holt", `${stereo}, for hard of hearing`],
  ]);
});

test("parts of a title that only describe the sound are left out, and every other part stays", () => {
  assert.deepEqual(lines(
    commentary("English / Commentary by Mira Holt / AC3 2.0 / 48 kHz / 192 kbps / DN -31 dB"),
    commentary("Commentary by Jon Vale / Dolby Digital Stereo / the French cut"),
  ), ["Commentary by Mira Holt", "Commentary by Jon Vale / the French cut"]);
});

test("a title that names nobody reads as its place among the version's commentaries", () => {
  const film = commentary("Feature mix", { id: "film", commentary: false });
  assert.deepEqual(lines(commentary("Commentary by Mira Holt"), film, commentary("Commentary track 2 / AC3 2.0"), commentary()).filter((_, index) => index !== 1), [
    "Commentary by Mira Holt", "Commentary 2", "Commentary 3",
  ]);
  assert.deepEqual(lines(film, commentary("Audio Commentary")), ["English stereo, Dolby Digital", "Commentary"]);
});

test("rows are numbered only where both lines read the same", () => {
  assert.deepEqual(lines(
    commentary("Commentary by Mira Holt"),
    commentary("Commentary by Mira Holt", { codec: "dts" }),
    commentary("Commentary by Mira Holt / AC3"),
  ), ["Commentary by Mira Holt", "Commentary by Mira Holt", "Commentary by Mira Holt (2)"]);
});

test("another sound is named by the table alone, never by the file's title", () => {
  const sound = commentary("A very long note the file carries", { commentary: false });
  assert.deepEqual(rows(sound, { ...sound, id: "second" }), [[stereo, undefined], [`${stereo} (2)`, undefined]]);
});

test("a sound detail leaves a commentary's name, however the file writes it", () => {
  const speaker = "Commentary with Mira Holt";
  for (const details of [
    "Dolby Digital Audio / 2.0 / 48 kHz / 192 kbps / DN -31dB",
    "DTS-HD Master Audio / 2.0 / 48 kHz / 1509 kbps / 24-bit (DTS Core: 2.0 / 48 kHz / 768 kbps / 24-bit)",
    "DTS Audio / LPCM Audio / Stereo Audio / MPEG Audio / MP2 / AAC LC",
    "DD2.0 / DDP5.1 / AAC2.0 / 1,509 kbps / Dual Mono / 2-channel",
    "ENG / (eng) / Catalan / Cantonese / Mandarin / Tamil / Persian / English (US)",
  ]) assert.deepEqual(lines(commentary(`${speaker} / ${details}`)), [speaker], details);
  assert.deepEqual(lines(commentary(`${speaker} (DTS-HD MA / 24-bit)`)), [speaker]);
  for (const title of ["Commentary (eng)", "Commentary AAC LC 2.0", "2-channel commentary"]) {
    assert.deepEqual(lines(commentary(title), commentary())[0], "Commentary 1", title);
  }
});

test("a part that may name a person or a subject stays", () => {
  for (const title of [
    "Commentary by Mira French / the French cut",
    "Commentary by Mira Holt / Ben",
    "Commentary by Mira Holt / 1998",
    "Commentary by Mira Holt (JK) / Part (2)",
    "Commentary by Mira Holt (restored / 2.0 print)",
  ]) assert.deepEqual(lines(commentary(title)), [title]);
});

test("names that show the same words are numbered", () => {
  assert.deepEqual(lines(commentary("Same words"), commentary("Commentary: Same words", { id: "second" })), [
    "Commentary: Same words", "Commentary: Same words (2)",
  ]);
});
