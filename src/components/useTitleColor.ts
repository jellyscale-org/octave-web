import { useEffect, useLayoutEffect, useState } from "react";
import { nameBin, type HueBin } from "../data/ambientHue.ts";
import type { DisplayTitle } from "../data/display.ts";
import { notePicture } from "../data/failedPictures.ts";
import { keptColor } from "../data/keptColors.ts";
import { currentPoster } from "../data/posters.ts";
import { awaitColor, loadColor } from "./pictureColor.ts";
import { usePictureFailed } from "./usePictureSource.ts";

const roles = ["ground", "raised", "control", "wash", "secondary"] as const;

// A screen's subject needs only its name and picture to take its color.
type ColorTitle = Pick<DisplayTitle, "name" | "art">;

// The picture a title's color comes from: its poster, or with none its wide picture.
function colorPicture(title: ColorTitle): { given: string | undefined; link: string | undefined } {
  const { poster, wide } = title.art ?? {};
  const given = poster ?? wide;
  return { given, link: currentPoster(given, poster === undefined ? "wide" : "poster") };
}

// A title with no picture at all takes its color from its name, known at once.
function knownColor(title: ColorTitle): HueBin | undefined {
  const { link } = colorPicture(title);
  if (link === undefined) return nameBin(title.name);
  return keptColor(window.location.origin, link);
}

// The screen around a title takes its color as it opens when the color is known, else when its picture has loaded or
// failed. Screens with no title stay neutral. A screen that doesn't draw that picture (the player, a title's page whose
// wide picture stands in the poster's place) has it loaded here when no drawn copy has noted its color yet, so a cold
// opening is never left neutral.
export function useTitleColor(title: ColorTitle, loadPicture = false): void {
  const [opened] = useState(() => knownColor(title));
  const [arrived, setArrived] = useState<HueBin>();
  const { given, link } = colorPicture(title);
  // One whose picture failed takes its name's color, until the picture comes after all.
  if (usePictureFailed(given) && opened === undefined && arrived === undefined) setArrived(nameBin(title.name));

  useEffect(() => {
    if (opened !== undefined || link === undefined) return undefined;
    let done = false;
    // Where the page draws the picture itself, it notes the color then, and a second load would decode the same file
    // twice.
    const stop = awaitColor(link, (bin) => {
      if (done) return;
      done = true;
      setArrived(bin);
    });
    if (loadPicture && !done) void loadColor(link).then((came) => notePicture(given, !came));
    return stop;
  }, [opened, given, link, loadPicture]);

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
