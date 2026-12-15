import assert from "node:assert/strict";
import { test } from "node:test";
import type { Answer } from "./client.ts";
import { signOutOutcome } from "./signOutOutcome.ts";

const refusal = (status: number): Answer => ({
  kind: "refused",
  status,
  refusal: { service: "jellyscale", reason: "not-signed-in", action: "sign-in" },
});

test("a 204 is the only answer that signs this browser out", () => {
  assert.deepEqual(signOutOutcome({ kind: "ok", status: 204, body: undefined }, true), { kind: "signed-out" });
  assert.deepEqual(signOutOutcome({ kind: "ok", status: 202, body: "" }, true), { kind: "failed", problem: "failed" });
  assert.deepEqual(signOutOutcome({ kind: "ok", status: 200, body: undefined }, true), { kind: "failed", problem: "failed" });
});

test("a 401 means the sign-in had already ended, whatever its body", () => {
  assert.deepEqual(signOutOutcome(refusal(401), true), { kind: "ended" });
  assert.deepEqual(signOutOutcome({ kind: "foreign", status: 401 }, true), { kind: "ended" });
});

test("a 503 says the server is busy, and any other refusal is the general failure", () => {
  assert.deepEqual(signOutOutcome(refusal(503), true), { kind: "failed", problem: "busy" });
  assert.deepEqual(signOutOutcome({ kind: "foreign", status: 503 }, true), { kind: "failed", problem: "busy" });
  assert.deepEqual(signOutOutcome({ kind: "foreign", status: 500 }, true), { kind: "failed", problem: "failed" });
});

test("no answer says the device is offline when it is, and otherwise that the server didn't answer", () => {
  assert.deepEqual(signOutOutcome({ kind: "no-answer" }, true), { kind: "failed", problem: "no-answer" });
  assert.deepEqual(signOutOutcome({ kind: "no-answer" }, false), { kind: "failed", problem: "offline" });
});
