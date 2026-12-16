import { decodeDeviceList } from "../contract/answers.ts";
import type { SignedInDevice } from "../contract/models.ts";
import { untrusted } from "./untrusted.ts";
import { words } from "../words.ts";

// The device list's own decoding, dates and labels. The id names one path segment on the server, so only a UUID
// row is kept; a malformed answer gives no rows at all.
export function decodeDevices(body: unknown): readonly SignedInDevice[] | null {
  try {
    return decodeDeviceList(body).devices;
  } catch {
    return null;
  }
}

const rfc3339 = /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/;
const dayFormat = new Intl.DateTimeFormat(undefined, { month: "long", day: "numeric" });

// A valid RFC 3339 timestamp as milliseconds, or null for anything else. Date.parse accepts strings RFC 3339 does
// not, and rolls impossible dates over, so the fields are checked here before the instant is worked out.
export function rfc3339Instant(value: string): number | null {
  const parts = rfc3339.exec(value);
  if (!parts) return null;
  const year = Number(parts[1]);
  const month = Number(parts[2]);
  const day = Number(parts[3]);
  const hour = Number(parts[4]);
  const minute = Number(parts[5]);
  const second = Number(parts[6]);
  if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59 || second > 59) return null;
  if (parts[8] === undefined) {
    const offsetHour = Number(parts[10]);
    const offsetMinute = Number(parts[11]);
    if (offsetHour > 23 || offsetMinute > 59) return null;
  }
  const fraction = parts[7] ?? "";
  const millisecond = Number(`${fraction}000`.slice(0, 3));
  const date = new Date(0);
  date.setUTCFullYear(year, month - 1, day);
  date.setUTCHours(hour, minute, second, millisecond);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  const offset = parts[8] !== undefined ? 0 : (parts[9] === "-" ? -1 : 1) * (Number(parts[10]) * 60 + Number(parts[11]));
  const instant = date.getTime() - offset * 60_000;
  return Number.isFinite(instant) ? instant : null;
}

function localDay(date: Date): string {
  return `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;
}

export function deviceDate(value: string): string {
  const instant = rfc3339Instant(value);
  return instant === null ? words["settings.unknown"]() : dayFormat.format(new Date(instant));
}

export function lastUsedText(device: SignedInDevice, now = Date.now()): string {
  if (device.current) return words["devices.lastUsed"]({ when: words["devices.now"]() });
  const instant = rfc3339Instant(device.lastUsedAt);
  if (instant === null) return words["devices.lastUsed"]({ when: words["settings.unknown"]() });
  const when = localDay(new Date(instant)) === localDay(new Date(now)) ? words["devices.today"]() : dayFormat.format(new Date(instant));
  return words["devices.lastUsed"]({ when });
}

export function deviceDatesLine(device: SignedInDevice, now = Date.now()): string {
  const signedIn = words["devices.signedIn"]({ date: deviceDate(device.signedInAt) });
  return words["format.factPair"]({ first: signedIn, rest: lastUsedText(device, now) });
}

// This browser's own device comes first, as the design does; the rest keep the server's order.
export function orderedDevices(devices: readonly SignedInDevice[]): readonly SignedInDevice[] {
  return [...devices.filter((device) => device.current), ...devices.filter((device) => !device.current)];
}

// A device's name, or its app when no readable name is given, cleaned and isolated as untrusted text.
export function deviceName(device: SignedInDevice): string | undefined {
  return untrusted(device.name) ?? untrusted(device.app);
}

export function deviceSignOutName(device: SignedInDevice): string {
  const name = deviceName(device);
  return name === undefined ? words["action.signOut"]() : words["devices.signOutName"]({ name });
}
