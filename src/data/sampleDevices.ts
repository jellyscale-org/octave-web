import type { SignedInDevice } from "../contract/answers.ts";

// The sample build's invented devices, matching the reference Settings screen. Never shipped in a release build.
const day = 24 * 60 * 60_000;

export function sampleDevices(now = Date.now()): readonly SignedInDevice[] {
  const at = (time: number) => new Date(time).toISOString();
  return [
    {
      id: "5eb97db7-0e14-4f7e-a883-38f7173f875f", app: "web", name: "Chrome on macOS",
      signedInAt: at(now - 12 * day), lastUsedAt: at(now), current: true,
    },
    {
      id: "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12", app: "android-tv", name: "SHIELD Android TV",
      signedInAt: at(now - 18 * day), lastUsedAt: at(now), current: false,
    },
    {
      id: "3b0f6a7e-2d44-4a55-8c0a-1a5f0e9b7c21", app: "android-tv", name: "Living room TV",
      signedInAt: at(now - 25 * day), lastUsedAt: at(now - 16 * day), current: false,
    },
  ];
}
