import assert from "node:assert/strict";
import { test } from "node:test";
import type { Playback } from "../contract/answers.ts";
import type { TrackDelivery } from "../contract/models.ts";
import { sourceOf } from "./playbackAnswer.ts";

const origin = "https://films.example";
const start = { at: 0, paused: false };

function subtitle(trackId: string): TrackDelivery {
  return { trackId, delivery: "webvtt", fileOrder: null, reason: null, link: `/api/stream/v1/playbacks/${trackId}/subtitles/${trackId}.vtt` };
}

function playback(subtitles: readonly TrackDelivery[], selectedSubtitleTrackId?: string): Playback {
  return {
    id: "play", titleId: "film", versionId: "version", chosen: null, delivery: "file",
    link: "/api/stream/v1/playbacks/play/film.mp4", mimeType: "video/mp4",
    lengthMs: 5_712_000, fileStartMs: 0, startMs: 0,
    how: { as: "as-it-is", picture: { sent: "as-it-is", codec: "h264", width: 1920, height: 1080, hdr: "sdr", shown: "sdr" }, sound: { sent: "as-it-is" }, why: [] },
    audio: [], subtitles, reportEveryMs: 10_000, endsAfterSilenceMs: 120_000,
    ...(selectedSubtitleTrackId === undefined ? {} : { selectedSubtitleTrackId }),
  };
}

function shown(answer: Playback, kind: "file" | "stream"): string[] {
  return sourceOf(answer, kind, "https://films.example/film", start, origin).subtitles.map((entry) => entry.link);
}

for (const kind of ["file", "stream"] as const) {
  test(`a ${kind} answer with links on unselected subtitles and no selection shows none`, () => {
    assert.deepEqual(shown(playback([subtitle("english"), subtitle("french")]), kind), []);
  });

  test(`a ${kind} answer with a selection shows only the selected subtitle`, () => {
    const links = shown(playback([subtitle("english"), subtitle("french")], "french"), kind);
    assert.deepEqual(links, [`${origin}/api/stream/v1/playbacks/french/subtitles/french.vtt`]);
  });
}

test("a selected subtitle with no link, or one outside the stream's folders, stays as one that didn't load", () => {
  const noLink: TrackDelivery = { trackId: "french", delivery: "webvtt", fileOrder: null, reason: null };
  const elsewhere: TrackDelivery = { ...subtitle("french"), link: "https://elsewhere.example/api/stream/french.vtt" };
  for (const entry of [noLink, elsewhere]) {
    const [shownEntry] = sourceOf(playback([subtitle("english"), entry], "french"), "file", "https://films.example/film", start, origin).subtitles;
    assert.deepEqual(shownEntry?.fetched, { text: undefined });
    assert.equal(shownEntry?.selected, true);
  }
});
