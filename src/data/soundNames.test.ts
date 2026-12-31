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
