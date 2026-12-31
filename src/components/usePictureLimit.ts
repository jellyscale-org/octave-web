// The Picture limit's choices and the one in use, for Settings and How it plays.
import { useEffect, useState } from "react";
import { effectiveLimit, offeredLimits, type PictureLimit } from "../data/pictureLimit.ts";
import { minimumCap } from "../data/playability.ts";
import { useViewer } from "../data/viewer.tsx";
import { useSession } from "../signIn/session.ts";
import { words } from "../words.ts";
import type { Choice } from "./ChoiceMenu.tsx";

const none = "none";

// The speed, in megabits a second, at which each size's ceiling still gets through.
const speeds: Record<PictureLimit, number> = { 1080: 16, 720: 7, 540: 4, 360: 2, 240: 1 };

function upTo(limit: PictureLimit): string {
  return words["limit.upTo"]({ size: words["limit.size"]({ lines: String(limit) }) });
}

function useMinimumCap(wanted: boolean): number | undefined {
  const signedIn = useSession().status === "signed-in";
  const [minimum, setMinimum] = useState<number>();
  useEffect(() => {
    if (!signedIn || !wanted) return;
    const controller = new AbortController();
    void minimumCap(controller.signal).then((found) => {
      if (!controller.signal.aborted) setMinimum(found);
    });
    return () => controller.abort();
  }, [signedIn, wanted]);
  return minimum;
}

// What leads Play's line on a title page while a limit is set.
export function useLimitLead(): string | undefined {
  const saved = useViewer().preferences.pictureLimit;
  const limit = effectiveLimit(saved ?? null, useMinimumCap(saved !== undefined));
  return limit === null ? undefined : upTo(limit);
}

export function usePictureLimit() {
  const viewer = useViewer();
  const minimum = useMinimumCap(true);
  const limit = effectiveLimit(viewer.preferences.pictureLimit ?? null, minimum);
  const choices: Choice[] = [
    { id: none, label: words["limit.best"](), detail: words["limit.none"](), selected: limit === null },
    ...offeredLimits(minimum).map((offered) => ({
      id: String(offered),
      label: upTo(offered),
      detail: words["limit.speed"]({ speed: String(speeds[offered]) }),
      selected: offered === limit,
    })),
  ];
  return {
    current: limit === null ? words["limit.best"]() : upTo(limit),
    choices,
    // Says whether the choice was kept.
    pick: (id: string) => viewer.setPreference("pictureLimit", offeredLimits(minimum).find((offered) => String(offered) === id)),
  };
}
