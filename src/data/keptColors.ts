import type { HueBin } from "./ambientHue.ts";

// Each poster's color, kept so it is worked out once: by the signed-in server's origin and the poster's link
// together, since two servers can give the same link. The links show which titles were browsed here, so they are
// cleared whenever who is watching may have changed, in every tab, and never hold more than a fixed number.
export const keptAtMost = 2_000;

const storageKey = "octave.web.colours";
// A link is a path on its server; anything longer isn't one Octave made.
const longestKey = 4_096;

export interface StorageArea {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ColorStore {
  kept(server: string, link: string): HueBin | undefined;
  keep(server: string, link: string, bin: HueBin): void;
  clear(): void;
  // Writes what is waiting now, as the page goes away.
  flush(): void;
}

function keyOf(server: string, link: string): string {
  return `${server} ${link}`;
}

function isBin(value: unknown): value is HueBin {
  return value === "neutral" || (Number.isInteger(value) && typeof value === "number" && value >= 0 && value < 24);
}

// Stored entries, oldest first. Anything not a key and a bin is dropped.
function parse(text: string | null): Array<[string, HueBin]> {
  if (text === null) return [];
  try {
    const parsed: unknown = JSON.parse(text);
    if (!Array.isArray(parsed)) return [];
    const entries = parsed.filter((entry): entry is [string, HueBin] =>
      Array.isArray(entry) && typeof entry[0] === "string" && entry[0].length <= longestKey && isBin(entry[1]));
    return entries.slice(-keptAtMost);
  } catch {
    return [];
  }
}

function read(storage: StorageArea | null): string | null {
  try {
    return storage?.getItem(storageKey) ?? null;
  } catch {
    return null;
  }
}

function attempt(write: () => void): void {
  try {
    write();
  } catch {
    // Storage that can't be written keeps colors for this page only.
  }
}

// One page's store over the origin's own storage, least recently used first out.
export function colorStore(storage: StorageArea | null, schedule: (write: () => void) => void): ColorStore {
  let held: Map<string, HueBin> | null = null;
  // Whether colors kept since the last write still wait for one. A clear drops the wait, so a write already
  // scheduled finds nothing to bring back.
  let waiting = false;

  function entries(): Map<string, HueBin> {
    held ??= new Map(parse(read(storage)));
    return held;
  }

  function flush() {
    if (!waiting || !held || !storage) return;
    waiting = false;
    const current = held;
    attempt(() => storage.setItem(storageKey, JSON.stringify([...current])));
  }

  // Each poster loads in its own task: one write after a whole screen of them.
  function save() {
    if (waiting || !storage) return;
    waiting = true;
    schedule(flush);
  }

  return {
    kept(server, link) {
      const key = keyOf(server, link);
      const current = entries();
      const bin = current.get(key);
      if (bin === undefined) return undefined;
      // Most recently used goes last.
      current.delete(key);
      current.set(key, bin);
      return bin;
    },
    keep(server, link, bin) {
      const key = keyOf(server, link);
      if (key.length > longestKey) return;
      const current = entries();
      current.delete(key);
      current.set(key, bin);
      for (const oldest of current.keys()) {
        if (current.size <= keptAtMost) break;
        current.delete(oldest);
      }
      save();
    },
    clear() {
      held = new Map();
      waiting = false;
      attempt(() => storage?.removeItem(storageKey));
    },
    flush,
  };
}

function originStorage(): StorageArea | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

const writeAfter = 2_000;
const store = colorStore(originStorage(), (write) => setTimeout(write, writeAfter));

export function keptColor(server: string, link: string): HueBin | undefined {
  return store.kept(server, link);
}

export function keepColor(server: string, link: string, bin: HueBin): void {
  store.keep(server, link, bin);
}

// In this page and its storage; other tabs hear the storage go and forget theirs.
export function clearKeptColors(): void {
  store.clear();
}

// Another tab cleared them: forget this tab's, and clear again in case this tab wrote its old ones before it heard.
if (typeof window !== "undefined") {
  window.addEventListener("pagehide", () => store.flush());
  window.addEventListener("storage", (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    if (event.newValue !== null && event.key !== null) return;
    store.clear();
  });
}
