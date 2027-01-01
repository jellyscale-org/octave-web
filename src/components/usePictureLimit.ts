// The Picture limit's choices and the one in use, for Settings and How it plays.
import { pictureLimits, type PictureLimit } from "../data/pictureLimit.ts";
import { useViewer } from "../data/viewer.tsx";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";

const none = "none";

function upTo(limit: PictureLimit): string {
  return words["limit.upTo"]({ size: words["limit.size"]({ lines: String(limit) }) });
}

// What leads Play's line on a title page while a limit is set.
export function useLimitLead(): string | undefined {
  const limit = useViewer().preferences.pictureLimit;
  return limit === undefined ? undefined : upTo(limit);
}

export function usePictureLimit() {
  const viewer = useViewer();
  const limit = viewer.preferences.pictureLimit;
  const choices: Choice[] = [
    { id: none, label: words["limit.best"](), selected: limit === undefined },
    ...pictureLimits.map((offered) => ({ id: String(offered), label: upTo(offered), selected: offered === limit })),
  ];
  return {
    current: limit === undefined ? words["limit.best"]() : upTo(limit),
    choices,
    // Says whether the choice was kept.
    pick: (id: string) => viewer.setPreference("pictureLimit", pictureLimits.find((offered) => String(offered) === id)),
  };
}
