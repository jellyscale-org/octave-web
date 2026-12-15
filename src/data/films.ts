import type { PlayerSource } from "../player/engine.ts";
import type { DisplayTitle } from "./display.ts";

// Vite replaces this at build time, so a release build has no source until playback reaches the server.
const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

// The test films `e2e/films/make.ts` writes; a sample build serves them from its own folder.
// Films play the original file; shows play the converted stream.
export function sampleSource(kind: DisplayTitle["kind"]): PlayerSource | undefined {
  if (!useSample) return undefined;
  const films = new URL("films/", document.baseURI);
  if (kind === "film") {
    return {
      link: new URL("file/film.webm", films).href,
      kind: "file",
      asItIs: true,
      subtitles: ["en", "fr"].map((language) => ({ language, link: new URL(`file/${language}.vtt`, films).href })),
    };
  }
  return { link: new URL("hls/master.m3u8", films).href, kind: "stream", asItIs: false, subtitles: [] };
}
