import assert from "node:assert/strict";
import { test } from "node:test";
import { callServer } from "../signIn/client.ts";
import { forecastsStop } from "./endsSoon.ts";

const origin = "https://octave.example";

let answerHeaders: Record<string, string> = {};
let answerStatus = 204;

Object.assign(globalThis, { window: { location: { origin } } });

// The one client asks the network for its answers; here the answer is the report's 204 with the headers a test needs.
Object.assign(globalThis, {
  fetch: (): Promise<Response> => Promise.resolve(new Response(null, { status: answerStatus, headers: answerHeaders })),
});

// What the app learns from a report answered with this status and these headers.
async function forecastWith(headers: Record<string, string>, status = 204): Promise<boolean> {
  answerHeaders = headers;
  answerStatus = status;
  const answer = await callServer("reportPlayback", { playbackId: "playback", body: { positionMs: 1_000, paused: false } });
  if (answer.kind !== "ok") return false;
  return forecastsStop(answer.endsSoon);
}

test("a report answered with the conversion-stopped forecast says the film may stop soon", async () => {
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped" }), true);
});

test("only a 204 carries the forecast: the same header on another answer says nothing", async () => {
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped" }, 200), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped" }, 202), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped" }, 204), true);
});

test("a header name is read in any letter case", async () => {
  assert.equal(await forecastWith({ "jellyscale-ends-soon": "conversion-stopped" }), true);
});

test("a report answered with no forecast, or one the app does not know or cannot read, says nothing", async () => {
  assert.equal(await forecastWith({}), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "a-reason-from-a-newer-server" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "Conversion-Stopped" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped, conversion-stopped" }), false);
  assert.equal(await forecastWith({ "Jellyscale-Ends-Soon": "conversion-stopped;" }), false);
});
