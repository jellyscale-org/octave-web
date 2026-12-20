import assert from "node:assert/strict";
import { test } from "node:test";
import { callServer } from "../signIn/client.ts";
import { forecastsStop } from "./endsSoon.ts";

const origin = "https://octave.example";

let answerHeaders: Record<string, string> = {};

Object.assign(globalThis, { window: { location: { origin } } });

// The one client asks the network for its answers; here the answer is the report's 204 with the headers a test needs.
Object.assign(globalThis, {
  fetch: (): Promise<Response> => Promise.resolve(new Response(null, { status: 204, headers: answerHeaders })),
});

// What the app learns from a report's 204 that carries these headers.
async function forecastWith(headers: Record<string, string>): Promise<boolean> {
  answerHeaders = headers;
  const answer = await callServer("reportPlayback", { playbackId: "playback", body: { positionMs: 1_000, paused: false } });
  assert.equal(answer.kind, "ok");
  return forecastsStop(answer.kind === "ok" ? answer.endsSoon : undefined);
}

test("a report answered with the conversion-stopped forecast says the film may stop soon", async () => {
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped" }), true);
});

test("a report answered with no forecast, or one the app does not know or cannot read, says nothing", async () => {
  assert.equal(await forecastWith({}), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "a-reason-from-a-newer-server" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "Conversion-Stopped" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped, conversion-stopped" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped;" }), false);
});
