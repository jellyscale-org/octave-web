import type { Version } from "../contract/models.ts";
import type { CannotPlayHere } from "../data/playability.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";

// Why a version can't play here. A reason without words of its own is left unsaid, under the general heading.
export function cantPlayWhy(reason: string | undefined): string | undefined {
  return reason === "device-cannot-play" ? words["title.cantConvert"]() : undefined;
}

// More's Version rows. One that can't play here stays, with its reason, and can't be chosen.
export function versionRows(
  ready: readonly Version[],
  names: readonly string[],
  inUse: Version | undefined,
  cannot: CannotPlayHere,
): Choice[] {
  return ready.map((version, index) => {
    const row = { id: version.id, label: names[index] ?? "" };
    const reason = cannot.get(version.id);
    if (reason === undefined) return { ...row, selected: version === inUse };
    const alert = [words["title.cantPlayRow"](), cantPlayWhy(reason)].filter(Boolean).join(" ");
    return { ...row, disabled: true, alert };
  });
}

// The name Version gives the version Play takes, said on Play's line while the first listed can't play.
export function leadingName(
  ready: readonly Version[],
  names: readonly string[],
  inUse: Version | undefined,
  cannot: CannotPlayHere,
): string | undefined {
  if (!inUse || !ready[0] || !cannot.has(ready[0].id)) return undefined;
  return names[ready.indexOf(inUse)];
}
