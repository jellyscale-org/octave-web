import assert from "node:assert/strict";
import { test } from "node:test";
import type { Track, Version } from "../contract/models.ts";
import { choosablePick, subtitleNote } from "./subtitleRule.ts";

function subtitle(id: string, language: string, marks: Partial<Track> = {}): Track {
  return {
    id, kind: "subtitle", codec: "subrip", channels: null, language, title: null, default: false, forced: false,
    hearingImpaired: false, audioDescription: false, commentary: false, beside: false, image: false, text: true, ...marks,
  };
}

const pictures = { codec: "hdmv_pgs_subtitle", image: true, text: false };

test("text, beside the film too, and pictures inside it can be chosen; picture files beside it are not supported", () => {
  assert.equal(subtitleNote(subtitle("text", "eng")), undefined);
  assert.equal(subtitleNote(subtitle("pictures", "eng", pictures)), undefined);
  assert.equal(subtitleNote(subtitle("beside", "eng", { beside: true })), undefined);
  assert.equal(subtitleNote(subtitle("beside-pictures", "eng", { ...pictures, beside: true })), "Not supported");
  assert.equal(subtitleNote(subtitle("neither", "eng", { text: false })), "Not supported");
});

test("a kept pick of a track that can't be shown is dropped, and any other pick stands", () => {
  const version: Version = {
    id: "version", state: "ready", lengthMs: null, picture: null, chapters: null,
    tracks: [subtitle("text", "eng"), subtitle("beside", "fra", { ...pictures, beside: true }), subtitle("pictures", "deu", pictures)],
  };
  assert.equal(choosablePick([version], "beside"), undefined);
  assert.equal(choosablePick([version], "pictures"), "pictures");
  assert.equal(choosablePick([version], "text"), "text");
  assert.equal(choosablePick([version], "elsewhere"), "elsewhere");
  assert.equal(choosablePick([version], undefined), undefined);
});
