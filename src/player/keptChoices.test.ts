import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track } from "../contract/models.ts";
import type { KeptPicks } from "../data/keptPicks.ts";
import { traitsOf } from "../data/trackTraits.ts";
import { keptChoices } from "./keptChoices.ts";
import type { PlaybackServer, PlaybackTarget } from "./playbackSessionTypes.ts";

const episode = (name: string, ...titles: (string | undefined)[]) => ({
  versionId: name,
  tracks: titles.map((title, index) => ({
    id: `${name}.${index}`, kind: "audio", codec: "ac3", channels: 2, language: "eng", default: false, forced: false,
    hearingImpaired: false, commentary: true, audioDescription: false, text: false, image: false, beside: false, title,
  }) as Track),
});

// What the next episode plays after the viewer picks one of this episode's commentaries.
async function carried(picked: number, first: (string | undefined)[], next: (string | undefined)[]) {
  let kept: KeptPicks = {};
  const server = {
    keptPicks: async () => kept,
    keepPick: async (_titleId: string, _kind: string, track: Track, among?: readonly Track[]) => {
      kept = { audio: { trackId: track.id, like: traitsOf(track, among) } };
      return true;
    },
  } as unknown as PlaybackServer;
  const choices = (name: string, titles: (string | undefined)[]) =>
    keptChoices({ titleId: "show", audioOf: [episode(name, ...titles)] } as unknown as PlaybackTarget, server, new AbortController().signal, () => {});
  await choices("one", first).keep("audio", `one.${picked}`);
  return (await choices("two", next).find("two")).audio;
}

test("a commentary picked in one episode carries to the next by its words", async () => {
  assert.equal(await carried(0, ["Mira Holt", "Jon Vale"], ["Jon Vale", "Mira Holt"]), "two.1");
  assert.equal(await carried(1, [undefined, undefined], [undefined, undefined]), "two.1");
  assert.equal(await carried(1, ["Mira Holt", "Mira Holt / AC3"], ["Jon Vale", "Mira Holt"]), "two.1");
});
