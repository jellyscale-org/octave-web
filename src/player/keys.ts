export type PlayerAction =
  | "playPause"
  | "back"
  | "forward"
  | "volumeUp"
  | "volumeDown"
  | "mute"
  | "fullScreen"
  | "subtitles"
  | "shortcuts"
  | "nextEpisode"
  | "hideBand";

// Arrows, Space and Escape always work; keys that type a character obey the single-key setting.
const alwaysOn: Record<string, PlayerAction> = {
  " ": "playPause",
  ArrowLeft: "back",
  ArrowRight: "forward",
  ArrowUp: "volumeUp",
  ArrowDown: "volumeDown",
  Escape: "hideBand",
};

const singleKeys: Record<string, PlayerAction> = {
  k: "playPause",
  j: "back",
  l: "forward",
  m: "mute",
  f: "fullScreen",
  c: "subtitles",
  "?": "shortcuts",
};

interface KeyPress {
  readonly key: string;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly altKey: boolean;
  readonly shiftKey: boolean;
  readonly target: EventTarget | null;
}

function ownsKey(target: EventTarget | null, key: string): boolean {
  if (!(target instanceof HTMLElement)) return false;
  // Space on a slider plays or pauses: a slider has no use for it.
  if (key === " " || key === "Enter") return target.matches("button, a, select, input:not([type=range]), textarea");
  // Down on a button that opens a menu opens it.
  if (key === "ArrowDown" && target.matches("[aria-haspopup]")) return true;
  if (key.startsWith("Arrow")) return target.closest("[data-own-arrows]") !== null;
  return target.matches("input:not([type=range]), select, textarea");
}

export function actionFor(press: KeyPress, singleKeysOn: boolean): PlayerAction | undefined {
  if (press.ctrlKey || press.metaKey || press.altKey) return undefined;
  if (ownsKey(press.target, press.key)) return undefined;
  const always = alwaysOn[press.key];
  if (always) return always;
  if (!singleKeysOn) return undefined;
  // Shift with a letter is another shortcut (Shift+N is Next episode), never the letter's own.
  if (press.shiftKey && press.key.toLowerCase() === "n") return "nextEpisode";
  if (press.shiftKey && /^[a-z]$/i.test(press.key)) return undefined;
  return singleKeys[press.key.toLowerCase()];
}
