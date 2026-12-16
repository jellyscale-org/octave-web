import { decodeDeviceList } from "../contract/answers.ts";
import type { SignedInDevice } from "../contract/models.ts";
import { callServer } from "./client.ts";
import { readKey, subscribeSignIn } from "./pageKey.ts";

// Session's side of the device list: it keeps the credential and gives the app an opaque token for the sign-in
// that fetched a list. A token only compares; it names nobody and reveals no key.

let tokenKey: string | null = null;
let token: object | null = null;

function accountForKey(key: string | null): object | null {
  if (key === null) {
    tokenKey = null;
    token = null;
    return null;
  }
  if (key !== tokenKey) {
    tokenKey = key;
    token = {};
  }
  return token;
}

export function deviceAccount(): object | null {
  return accountForKey(readKey());
}

export function subscribeDeviceAccount(listener: () => void): () => void {
  return subscribeSignIn(listener);
}

export type DeviceListFetch =
  | { kind: "ok"; account: object; devices: readonly SignedInDevice[] }
  | { kind: "failed"; account: object }
  | { kind: "ended" }
  | { kind: "stale" };

export async function fetchDeviceList(signal?: AbortSignal): Promise<DeviceListFetch> {
  const key = readKey();
  const account = accountForKey(key);
  if (key === null || account === null) return { kind: "stale" };
  const answer = await callServer("listDevices", { signal, boundKey: key });
  if (deviceAccount() !== account) return { kind: "stale" };
  if (answer.kind === "refused" && answer.refusal.reason === "not-signed-in") return { kind: "ended" };
  if (answer.kind !== "ok") return { kind: "failed", account };
  try {
    return { kind: "ok", account, devices: decodeDeviceList(answer.body).devices };
  } catch {
    return { kind: "failed", account };
  }
}

export type DeviceSignOutOutcome = "removed" | "refetched" | "failed" | "stale" | "ended" | "canceled";

export async function signOutDevice(account: object, deviceId: string, signal?: AbortSignal): Promise<DeviceSignOutOutcome> {
  const key = readKey();
  if (key === null || accountForKey(key) !== account) return "stale";
  const answer = await callServer("signOutDevice", { deviceId, signal, boundKey: key });
  if (signal?.aborted) return "canceled";
  if (deviceAccount() !== account) return "stale";
  if (answer.kind === "refused" && answer.refusal.reason === "not-signed-in") return "ended";
  if (answer.kind === "ok" && answer.status === 204) return "removed";
  if (answer.kind === "refused" && answer.refusal.reason === "device-not-found") return "refetched";
  return "failed";
}
