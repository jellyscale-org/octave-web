import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import { traitsOf } from "../data/trackTraits.ts";
import { keptMatch } from "./keptMatch.ts";

const track = (id: string, kind: "audio" | "subtitle", language: string | null, extra: Partial<Track> = {}): Track =>
  ({ id, kind, codec: kind === "audio" ? "aac" : "subrip", language, default: false, forced: false, hearingImpaired: false, commentary: false, audioDescription: false, text: kind === "subtitle", image: false, beside: false, ...extra }) as Track;

const kept = (of: Track) => ({ trackId: of.id, like: traitsOf(of) });

test("the kept track itself is taken where a file lists it, with nothing remembered of it", () => {
  assert.equal(keptMatch({ trackId: "a" }, [[track("a", "audio", "eng")]]), "a");
  assert.equal(keptMatch({ trackId: "a" }, [[track("b", "audio", "eng")], [track("a", "audio", "eng")]]), "a");
});

test("among a language's commentaries the next file's one with the same first line is taken, else the first", () => {
  const file = (name: string) => [["Mira Holt"], ["Jon Vale"], [null]].map(([who], index) =>
    track(`${name}.${index}`, "audio", "eng", { commentary: true, title: who && `Commentary by ${who}` }));
  const one = file("one");
  const taken = (index: number, next: Track[]) => keptMatch({ trackId: `one.${index}`, like: traitsOf(one[index] as Track, one) }, [next]);
  assert.equal(taken(1, file("two")), "two.1");
  assert.equal(taken(2, file("two")), "two.2");
  assert.equal(taken(1, file("two").slice(2)), "two.2");
});

test("another file's track is found by language and kind, never by language alone", () => {
  const commentary = track("one.2", "audio", "eng", { commentary: true });
  const spoken = track("two.0", "audio", "eng");
  const next = [spoken, track("two.1", "audio", "eng", { commentary: true }), track("two.2", "audio", "fra", { commentary: true })];
  assert.equal(keptMatch(kept(commentary), [next]), "two.1");
  assert.equal(keptMatch(kept(commentary), [[spoken]]), undefined);

  const signs = track("one.3", "subtitle", "eng", { forced: true });
  const subtitles = [track("two.3", "subtitle", "eng"), track("two.4", "subtitle", "eng", { hearingImpaired: true }), track("two.5", "subtitle", "eng", { forced: true })];
  assert.equal(keptMatch(kept(signs), [subtitles]), "two.5");

  const described = track("one.4", "audio", "eng", { audioDescription: true });
  assert.equal(keptMatch(kept(described), [[track("two.0", "audio", "eng")]]), undefined);
});

test("among tracks of the same language and kind, the exact language comes before a shared one, then the film's own sound", () => {
  const european = track("one.0", "audio", "por-PT", { default: true });
  const brazilian = track("two.0", "audio", "por-BR", { default: true });
  const next = [brazilian, track("two.1", "audio", "por-PT"), track("two.2", "audio", "por-PT", { default: true })];
  assert.equal(keptMatch(kept(european), [next]), "two.2");
  assert.equal(keptMatch(kept(european), [[brazilian]]), "two.0");
});

test("a choice carries by language and kind where either file doesn't say which sound is the original", () => {
  const marked = track("one.0", "audio", "jpn", { original: true });
  const unmarked = track("one.1", "audio", "jpn");
  const english = track("two.0", "audio", "eng", { default: true });
  assert.equal(keptMatch(kept(marked), [[english, track("two.1", "audio", "jpn")]]), "two.1");
  assert.equal(keptMatch(kept(unmarked), [[english, track("two.1", "audio", "jpn", { original: true })]]), "two.1");
});

test("a kept choice never lands on a text copy or on a subtitle this browser can't show", () => {
  const copy = track("copy", "subtitle", "eng", { derivedFrom: "pictures" });
  const beside = track("beside", "subtitle", "eng", { beside: true, image: true, text: false });
  assert.equal(keptMatch({ trackId: "copy" }, [[copy]]), undefined);
  assert.equal(keptMatch({ trackId: "beside" }, [[beside]]), undefined);
  assert.equal(keptMatch(kept(track("one.3", "subtitle", "eng")), [[copy, beside]]), undefined);
});

test("a choice carried to another file takes a subtitle of text before one of pictures, and a hand pick stays as picked", () => {
  const drawn = track("two.0", "subtitle", "eng", { text: false, image: true });
  const written = track("two.1", "subtitle", "eng");
  const like = kept(track("one.0", "subtitle", "eng"));
  assert.equal(keptMatch(like, [[drawn, written]]), "two.1");
  assert.equal(keptMatch(like, [[drawn]]), "two.0");
  assert.equal(keptMatch({ trackId: "two.0" }, [[drawn, written]]), "two.0");
});

test("nothing is matched for a track of unknown language, or with nothing kept or remembered", () => {
  assert.equal(keptMatch(kept(track("one.0", "audio", null)), [[track("two.0", "audio", null)]]), undefined);
  assert.equal(keptMatch({ trackId: "one.0" }, [[track("two.0", "audio", "eng")]]), undefined);
  assert.equal(keptMatch(undefined, [[track("two.0", "audio", "eng")]]), undefined);
});
