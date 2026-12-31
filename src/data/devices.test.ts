import assert from "node:assert/strict";
import { test } from "node:test";
import type { SignedInDevice } from "../contract/answers.ts";
import { decodeDevices, deviceDatesLine, deviceDate, deviceName, deviceSignOutName, lastUsedText, orderedDevices, rfc3339Instant } from "./devices.ts";

const one = "5eb97db7-0e14-4f7e-a883-38f7173f875f";
const two = "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12";

function device(overrides: Partial<SignedInDevice> = {}): SignedInDevice {
  return {
    id: one, app: "web", name: "Chrome on macOS", current: false,
    signedInAt: "2026-12-09T12:00:00Z", lastUsedAt: "2026-12-16T12:00:00Z", ...overrides,
  };
}

test("a device list keeps UUID rows and drops device objects without a UUID id", () => {
  const rows = [
    device(),
    { ...device({ id: "not-a-uuid" }) },
    { ...device({ app: "android-tv" }), id: undefined },
    device({ id: two, name: null }),
    device({ id: one.toUpperCase(), name: "Duplicate by case" }),
  ];
  assert.deepEqual(decodeDevices({ devices: rows })?.map((row) => row.id), [one, two]);
  assert.deepEqual(decodeDevices({ devices: [device(), device()] })?.map((row) => row.id), [one]);
  assert.deepEqual(decodeDevices({ devices: [device(), device({ id: one.toUpperCase() })] })?.map((row) => row.id), [one]);
});

test("a device list row that is not an object is a load error", () => {
  assert.equal(decodeDevices({ devices: ["not an object", 123, null] }), null);
  assert.equal(decodeDevices({ devices: [device(), "not an object"] }), null);
});

test("a malformed or wrong-shape device list gives no rows", () => {
  assert.equal(decodeDevices(undefined), null);
  assert.equal(decodeDevices([]), null);
  assert.equal(decodeDevices({ devices: "no" }), null);
  assert.equal(decodeDevices({ devices: [{ ...device(), name: 7 }] }), null);
  assert.equal(decodeDevices("{"), null);
});

test("only valid RFC 3339 timestamps are read", () => {
  assert.equal(rfc3339Instant("2026-12-09T12:00:00Z"), Date.UTC(2026, 11, 9, 12));
  assert.equal(rfc3339Instant("2026-12-09T12:00:00.123+02:30"), Date.UTC(2026, 11, 9, 9, 30, 0, 123));
  assert.equal(rfc3339Instant("2026-02-30T12:00:00Z"), null);
  assert.equal(rfc3339Instant("2026-12-09 12:00:00"), null);
  assert.equal(rfc3339Instant("2026-12-09"), null);
  assert.equal(rfc3339Instant("not a date"), null);
});

test("dates are formatted locally and invalid dates say Unknown", () => {
  const day = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(2026, 11, 9, 12));
  assert.equal(deviceDate(new Date(2026, 11, 9, 12).toISOString()), day);
  assert.equal(deviceDate("2026-02-30T12:00:00Z"), "Unknown");
  const now = new Date(2026, 11, 16, 12).getTime();
  const today = device({ lastUsedAt: new Date(2026, 11, 16, 1).toISOString() });
  assert.equal(lastUsedText(today, now), "Last used today");
  const old = device({ lastUsedAt: new Date(2026, 10, 30, 12).toISOString() });
  const oldDay = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" }).format(new Date(2026, 10, 30, 12));
  assert.equal(lastUsedText(old, now), `Last used ${oldDay}`);
  const current = device({ current: true, lastUsedAt: "bad" });
  assert.equal(lastUsedText(current, now), "Last used now");
  assert.equal(deviceDatesLine(current, now), `Signed in ${day} · Last used now`);
});

test("device names and app fallbacks are cleaned and isolated untrusted text", () => {
  const hostile = device({ name: "  Chrome\u202E\u0007 <img src=x>  " });
  assert.equal(deviceName(hostile), "\u2068Chrome <img src=x>\u2069");
  assert.equal(deviceSignOutName(hostile), "Sign out \u2068Chrome <img src=x>\u2069");
  const unnamed = device({ name: null, app: "Firefox on Android" });
  assert.equal(deviceName(unnamed), "\u2068Firefox on Android\u2069");
  assert.equal(deviceName(device({ name: "\u0007", app: "\u0000" })), undefined);
});

test("the current device comes first and the rest keep the server's order", () => {
  const rows = [device({ id: two }), device({ current: true })];
  assert.deepEqual(orderedDevices(rows).map((row) => row.id), [one, two]);
});
