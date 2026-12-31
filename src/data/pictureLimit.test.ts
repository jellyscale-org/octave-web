import assert from "node:assert/strict";
import { test } from "node:test";
import type { PlayableHere, Rendition, Version } from "../contract/models.ts";
import { widthWithoutLimit } from "../player/limitedPlay.ts";
import { askOrder, ceilingOf, effectiveLimit, offeredLimits, planPlay, refusalAfterAll, type PlayFacts } from "./pictureLimit.ts";

function version(id: string, width: number, height: number, hdr = "sdr"): Version {
  return { id, state: "ready", picture: { codec: "hevc", width, height, hdr }, chapters: null, lengthMs: null, tracks: null };
}

function reencoded(width: number, height: number, shown = "sdr"): Rendition {
  const picture = { codec: "h264", sent: "re-encoded", width, height, hdr: "hdr10", shown, rangePreservation: "range-conversion" };
  return { id: `${width}x${height}-${shown}`, delivery: "hls", picture };
}

function playable(...renditions: Rendition[]): PlayableHere {
  return { playable: true, renditions };
}

const film = version("film", 3840, 2160);

function plan(facts: Partial<PlayFacts>) {
  return planPlay({ limit: 720, versions: [film], playability: new Map(), showsHdr: false, ...facts });
}

test("each size asks for the contract's ceiling, so its own re-encode fits", () => {
  assert.deepEqual([1080, 720, 540, 360, 240].map((limit) => ceilingOf(limit as 1080)), [15_792_000, 7_152_000, 4_128_000, 1_968_000, 1_006_800]);
});

test("a choice under the server's minimum is never offered, and a saved one becomes the smallest offered", () => {
  assert.deepEqual(offeredLimits(undefined), [1080, 720, 540, 360, 240]);
  assert.deepEqual(offeredLimits(1_006_800), [1080, 720, 540, 360, 240]);
  assert.deepEqual(offeredLimits(2_000_000), [1080, 720, 540]);
  assert.equal(effectiveLimit(240, 2_000_000), 540);
  assert.equal(effectiveLimit(720, 2_000_000), 720);
  assert.equal(effectiveLimit(null, 2_000_000), null);
});

test("a film within the limit is sent under the cap with no rendition", () => {
  assert.deepEqual(plan({ versions: [version("film", 1280, 536)] }), { kind: "send", maxBitrate: 7_152_000, versionId: undefined });
});

test("a larger film names the rendition of the limit's size, whatever its shape", () => {
  for (const [width, height] of [[1280, 720], [960, 720], [1280, 534]] as const) {
    const playability = new Map([["film", playable(reencoded(1920, 1080), reencoded(width, height), reencoded(960, 402))]]);
    assert.deepEqual(plan({ playability }), { kind: "send", maxBitrate: 7_152_000, versionId: "film", renditionId: `${width}x${height}-sdr` });
  }
});

test("the HDR rendition only where the display shows HDR", () => {
  const playability = new Map([["film", playable(reencoded(1280, 720, "hdr10"), reencoded(1280, 720))]]);
  assert.equal((plan({ playability, showsHdr: true }) as { renditionId: string }).renditionId, "1280x720-hdr10");
  assert.equal((plan({ playability }) as { renditionId: string }).renditionId, "1280x720-sdr");
});

test("a larger film with no rendition of the size can't meet the limit", () => {
  const sent: Rendition = { ...reencoded(1280, 720), picture: { ...reencoded(1280, 720).picture, sent: "as-it-is" } };
  const strange: Rendition = { ...reencoded(1280, 720), delivery: "carrier-pigeon" };
  const playability = new Map([["film", playable(sent, strange, reencoded(960, 540))]]);
  assert.deepEqual(plan({ playability }), { kind: "cannot-meet" });
  assert.deepEqual(plan({}), { kind: "cannot-meet" });
});

test("with several versions and none picked by hand, one within the limit is named", () => {
  const versions = [film, version("small", 854, 480), version("middle", 1280, 720), version("middle-hdr", 1280, 720, "hdr10")];
  assert.equal((plan({ versions }) as { versionId: string }).versionId, "middle");
  assert.equal((plan({ versions, showsHdr: true }) as { versionId: string }).versionId, "middle-hdr");
  // One that can't play here is not named.
  const playability = new Map([["middle", { playable: false }]]);
  assert.equal((plan({ versions, playability }) as { versionId: string }).versionId, "middle-hdr");
});

test("a version picked by hand is never replaced", () => {
  const versions = [film, version("small", 854, 480)];
  const playability = new Map([["film", playable(reencoded(1280, 720))]]);
  assert.deepEqual(plan({ versions, playability, picked: "film" }), { kind: "send", maxBitrate: 7_152_000, versionId: "film", renditionId: "1280x720-sdr" });
  assert.deepEqual(plan({ versions, picked: "film" }), { kind: "cannot-meet" });
});

test("when no version is within the limit, the one asked for is converted first", () => {
  const versions = [film, version("other", 1920, 1080)];
  const playability = new Map([["film", playable(reencoded(1280, 720))], ["other", playable(reencoded(1280, 720))]]);
  assert.equal((plan({ versions, playability }) as { versionId: string }).versionId, "film");
  assert.equal((plan({ versions, playability, asked: "other" }) as { versionId: string }).versionId, "other");
});

test("the request never goes under the server's minimum", () => {
  const sent = plan({ limit: 240, minimum: 1_100_000, versions: [version("film", 320, 240)] });
  assert.deepEqual(sent, { kind: "send", maxBitrate: 1_968_000, versionId: undefined });
});

const asItIs: Rendition = { id: "own", delivery: "file", picture: { ...reencoded(3840, 2160, "hdr10").picture, sent: "as-it-is" } };

function order(facts: Partial<PlayFacts>) {
  return askOrder({ limit: 720, versions: [film], playability: new Map(), showsHdr: true, ...facts }).map((ask) => ask.renditionId ?? ask.versionId);
}

test("a refused picture is followed by the same size in SDR, then each smaller SDR size, largest first", () => {
  const listed = playable(
    reencoded(640, 360), reencoded(1920, 1080), reencoded(1280, 720), reencoded(1280, 720, "hdr10"),
    reencoded(960, 540, "hdr10"), reencoded(960, 540), reencoded(426, 240),
  );
  assert.deepEqual(order({ playability: new Map([["film", listed]]) }), ["1280x720-hdr10", "1280x720-sdr", "960x540-sdr", "640x360-sdr", "426x240-sdr"]);
  assert.deepEqual(order({ playability: new Map([["film", listed]]), showsHdr: false }), ["1280x720-sdr", "960x540-sdr", "640x360-sdr", "426x240-sdr"]);
});

test("with no rendition of the limit's size, the smaller sizes are still asked for", () => {
  const playability = new Map([["film", playable(reencoded(960, 540), reencoded(1920, 1080))]]);
  assert.deepEqual(order({ playability }), ["960x540-sdr"]);
});

test("a film within the limit is followed by smaller sizes, and by its own size in SDR where it was HDR", () => {
  const listed = playable(reencoded(1280, 720), reencoded(960, 540));
  assert.deepEqual(order({ versions: [version("film", 1280, 720)], playability: new Map([["film", listed]]) }), [undefined, "960x540-sdr"]);
  const hdr = order({ versions: [version("film", 1280, 720, "hdr10")], playability: new Map([["film", listed]]) });
  assert.deepEqual(hdr, [undefined, "1280x720-sdr", "960x540-sdr"]);
});

test("another version is stepped down to only where none was picked by hand", () => {
  const versions = [version("hdr", 1280, 720, "hdr10"), version("sdr", 1280, 720)];
  assert.deepEqual(order({ versions }), ["hdr", "sdr"]);
  assert.deepEqual(order({ versions, picked: "hdr" }), ["hdr"]);
});

test("at each size every version that has it is asked, before any smaller size", () => {
  const playability = new Map([
    ["film", playable(reencoded(1280, 720), reencoded(960, 540))],
    ["other", playable({ ...reencoded(1280, 720), id: "other-720" })],
  ]);
  const versions = [film, version("other", 1920, 1080)];
  assert.deepEqual(order({ versions, playability }), ["1280x720-sdr", "other-720", "960x540-sdr"]);
});

test("every version within the limit is asked, whatever its size, and one needing no converting first", () => {
  const versions = [version("converted", 1280, 720), version("small", 640, 360, "hdr10"), version("plays", 1280, 720)];
  const playability = new Map([["converted", playable(reencoded(960, 540))], ["plays", playable(asItIs)]]);
  assert.deepEqual(order({ versions, playability, showsHdr: false }), ["plays", "converted", "960x540-sdr", "small"]);
});

test("when no picture can be made: the limit's own where the film plays unconverted, else busy if ever busy, else too slow", () => {
  const facts = { limit: 720 as const, versions: [film], showsHdr: true };
  const unconverted = new Map([["film", playable(asItIs, reencoded(1280, 720))]]);
  const converted = new Map([["film", playable(reencoded(1280, 720))]]);
  assert.equal(refusalAfterAll({ ...facts, playability: unconverted }, ["machines-busy"]), "data-cap-not-met");
  assert.equal(refusalAfterAll({ ...facts, playability: converted }, ["machines-busy", "machines-too-slow"]), "machines-busy");
  assert.equal(refusalAfterAll({ ...facts, playability: converted }, ["rendition-unavailable"]), "machines-too-slow");
  assert.equal(refusalAfterAll({ ...facts, playability: new Map() }, []), "machines-too-slow");
});

test("what plays without the limit is named only where just one size could", () => {
  const sent = (width: number): Rendition => ({ ...asItIs, picture: { ...asItIs.picture, width } });
  const versions = [film, version("hd", 1920, 1080)];
  const playability = new Map([["film", playable(sent(3840))], ["hd", playable(sent(1920))]]);
  assert.equal(widthWithoutLimit({ versions, playability }), undefined);
  assert.equal(widthWithoutLimit({ versions, playability, asked: "hd" }), 1920);
  // A version this device can't play isn't what would play.
  assert.equal(widthWithoutLimit({ versions, playability: new Map([["film", { playable: false }], ["hd", playable(sent(1920))]]) }), 1920);
  // Converted without the limit too: its size isn't known.
  assert.equal(widthWithoutLimit({ versions: [film], playability: new Map([["film", playable(reencoded(1280, 720))]]) }), undefined);
});

function onlyOwn(width: number, height: number): PlayableHere {
  const rendition = reencoded(width, height);
  return playable({ ...rendition, id: "own", picture: { ...rendition.picture, sent: "as-it-is" } });
}

function askedInOrder(versions: Version[], playability: PlayFacts["playability"], limit: 1080 | 720 = 1080) {
  return askOrder({ limit, versions, playability, showsHdr: false }).map(({ versionId, renditionId }) => [versionId, renditionId]);
}

test("a version below HD never goes before an HD one that can be converted within the limit", () => {
  const small = version("small", 854, 480);
  const hd = version("hd", 1920, 1080);
  assert.deepEqual(askedInOrder([hd, small], new Map([["small", onlyOwn(854, 480)]])), [["hd", undefined], ["small", undefined]]);
  // A PAL picture is below HD too, though it is taller than the 540p box.
  const pal = version("pal", 720, 576);
  assert.deepEqual(askedInOrder([hd, pal], new Map([["pal", onlyOwn(720, 576)]])), [["hd", undefined], ["pal", undefined]]);
  // A larger version converted to HD goes before it as well.
  const toHd = new Map([["film", playable(reencoded(1920, 1080), reencoded(1280, 720))], ["small", onlyOwn(854, 480)]]);
  assert.deepEqual(askedInOrder([film, small], toHd), [["film", "1920x1080-sdr"], ["film", "1280x720-sdr"], ["small", undefined]]);
  assert.deepEqual(askedInOrder([film, pal], new Map([["film", playable(reencoded(1280, 720))], ["pal", onlyOwn(720, 576)]])), [["film", "1280x720-sdr"], ["pal", undefined]]);
});

test("an unconverted version of 720p or more goes before one that needs converting", () => {
  const versions = [version("hd", 1920, 1080), version("middle", 1280, 720), version("spare", 1280, 720)];
  const playability = new Map([["middle", onlyOwn(1280, 720)], ["spare", onlyOwn(1280, 720)]]);
  assert.deepEqual(askedInOrder(versions, playability), [["middle", undefined], ["spare", undefined], ["hd", undefined]]);
});
