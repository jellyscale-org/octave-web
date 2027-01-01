import { useLayoutEffect, type RefObject } from "react";
import { heldWidth, neededWidth, noteHeld, noteSizedFailed, sizedAddress, widthFor } from "../data/pictureSize.ts";

function measure(picture: HTMLImageElement, box: Element): number {
  const ratio = Number(picture.getAttribute("width")) / Number(picture.getAttribute("height"));
  const cover = getComputedStyle(picture).objectFit === "cover";
  return widthFor(neededWidth({ width: box.clientWidth, height: box.clientHeight }, ratio, cover, window.devicePixelRatio));
}

// Gives an image element its picture, sized to its parent's box. A copy already loaded shows first, then a sharper one
// takes its place, never the reverse. The address is set on the element, so effects that read the picture find it there
// in the same commit. `drawn` changes whenever the element is drawn anew.
export function useSizedPicture(link: string | undefined, drawn: string | undefined, image: RefObject<HTMLImageElement | null>) {
  useLayoutEffect(() => {
    const picture = image.current;
    const box = picture?.parentElement;
    if (link === undefined || !picture || !box) return undefined;
    let wanted = 0;
    let width = 0;
    const show = (next: number) => {
      width = next;
      const address = sizedAddress(link, width);
      // The same address set again would load again.
      if (picture.getAttribute("src") !== address) picture.src = address;
    };
    const fit = () => {
      wanted = Math.max(wanted, measure(picture, box));
      if (width === 0) show(heldWidth(link) ?? wanted);
      // One still loading is sharpened once it has come.
      else if (picture.complete && wanted > width) show(wanted);
    };
    const loaded = () => {
      noteHeld(link, width);
      if (wanted > width) show(wanted);
    };
    picture.addEventListener("load", loaded);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => {
      observer.disconnect();
      picture.removeEventListener("load", loaded);
    };
  }, [link, drawn, image]);

  // True when a sized copy failed and the original is being tried in its place.
  const fallBack = () => {
    const picture = image.current;
    const failed = picture?.getAttribute("src");
    if (link === undefined || !picture || !failed || !noteSizedFailed(link, failed)) return false;
    picture.src = link;
    return true;
  };

  return { fallBack };
}
