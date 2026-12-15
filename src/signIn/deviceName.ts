import { words } from "../words.ts";

// How this browser appears in the account's device list, such as "Firefox on Android". Only the browser's
// family and system, never its version; nothing when either can't be told.

const browsers: readonly [RegExp, string][] = [
  [/Firefox\//, "Firefox"],
  [/Edg\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Chrome\//, "Chrome"],
  [/Safari\//, "Safari"],
];

const systems: readonly [RegExp, string][] = [
  [/Android/, "Android"],
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/CrOS/, "ChromeOS"],
  [/Windows/, "Windows"],
  [/Macintosh/, "macOS"],
  [/Linux/, "Linux"],
];

function first(table: readonly [RegExp, string][], agent: string): string | undefined {
  return table.find(([pattern]) => pattern.test(agent))?.[1];
}

export function deviceName(agent: string, touchPoints: number): string | undefined {
  const browser = first(browsers, agent);
  let system = first(systems, agent);
  // An iPad asks for desktop pages and calls itself a Mac.
  if (system === "macOS" && touchPoints > 1) system = "iPad";
  if (!browser || !system) return undefined;
  return words["devices.webName"]({ browser, system });
}
