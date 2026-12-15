import { useEffect, useLayoutEffect, useState } from "react";
import { nameBin, type HueBin } from "../data/ambientHue.ts";
import type { DisplayTitle } from "../data/display.ts";
import { keptColor } from "../data/keptColors.ts";
import { currentPoster } from "../data/posters.ts";
import { awaitColor } from "./pictureColor.ts";

const roles = ["ground", "raised", "control", "wash", "secondary"] as const;

// A screen's subject needs only its name and picture to take its color.
type ColorTitle = Pick<DisplayTitle, "name" | "art">;

// The picture a title's color comes from: its poster, or with none its wide picture.
function colorPicture(title: ColorTitle): string | undefined {
  return currentPoster(title.art?.poster) ?? title.art?.wide;
}

// A title with no picture at all takes its color from its name, known at once.
function knownColor(title: ColorTitle): HueBin | undefined {
  const link = colorPicture(title);
  if (link === undefined) return nameBin(title.name);
  return keptColor(window.location.origin, link);
}

// The screen around a title takes its color once: as it opens when the color is known, else when its picture has
// loaded, and never again while it is open. Screens with no title stay neutral. A screen that holds only the
// title's name and picture (the player) takes its color the same way, and loads the picture itself when no
// drawn copy has noted its color yet, so a cold opening is never left neutral.
export function useTitleColor(title: ColorTitle, loadPicture = false): void {
  const [opened] = useState(() => knownColor(title));
  const [arrived, setArrived] = useState<HueBin>();
  const link = colorPicture(title);

  useEffect(() => {
    if (opened !== undefined || link === undefined) return undefined;
    let done = false;
    // Where the page draws the picture itself, it notes the color then and a second load would decode the same
    // file twice; where it draws none (the player), the loader loads it on a cache miss.
    const stop = awaitColor(link, (bin) => {
      if (done) return;
      done = true;
      setArrived(bin);
    }, loadPicture);
    return stop;
  }, [opened, link, loadPicture]);

  const bin = opened ?? arrived;
  useLayoutEffect(() => {
    if (bin === undefined || bin === "neutral") return undefined;
    const root = document.documentElement;
    for (const role of roles) root.style.setProperty(`--color-${role}`, `var(--ref-color-ambient-${bin}-${role})`);
    root.dataset.titleColor = String(bin);
    // Only a color that arrives after the screen opened crossfades in.
    if (opened === undefined) root.dataset.colorArrived = "";
    return () => {
      for (const role of roles) root.style.removeProperty(`--color-${role}`);
      delete root.dataset.titleColor;
      delete root.dataset.colorArrived;
    };
  }, [bin, opened]);
}

// Gives the screen its title's color. Key it by the title, so another title opens as another screen's subject.
export function TitleColor({ title, loadPicture }: { title: ColorTitle; loadPicture?: boolean }): null {
  useTitleColor(title, loadPicture);
  return null;
}
