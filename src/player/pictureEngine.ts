import { words } from "../words.ts";
import { noTracks, pictureRowId, type Engine, type EngineListener, type PictureSubtitle, type Tracks } from "./engine.ts";
import { languageName } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { drawPictures, type PictureDrawing } from "./pictureOverlay.ts";
import { openPictureTrack, type Lateness } from "./pictureTrack.ts";

function rowOf(pictures: PictureSubtitle) {
  return {
    id: pictureRowId,
    label: pictures.label ?? languageName(pictures.language || undefined),
    language: pictures.language || undefined,
    outside: true,
    description: words["tracks.subtitlesAsPictures"](),
  };
}

// The film's engine with the picked subtitle of pictures beside its own: one more row among the subtitles, drawn while
// it is chosen. One that fails goes off, the film plays on, and choosing its row tries again. A film may come to have
// pictures, or lose them, as it plays.
export async function withPictures(
  video: HTMLVideoElement,
  scope: MediaScope,
  first: PictureSubtitle | undefined,
  listener: EngineListener,
  start: (listener: EngineListener) => Promise<Engine>,
): Promise<Engine> {
  let pictures = first;
  let row = first && rowOf(first);
  let film: Tracks = noTracks;
  let drawing: PictureDrawing | undefined;
  let notLoaded: Tracks["notLoaded"];
  let late: Lateness | undefined;
  let readyId: string | undefined;

  const report = () =>
    listener.tracks({
      ...film,
      subtitles: row ? [...film.subtitles, row] : film.subtitles,
      subtitleId: drawing ? pictureRowId : film.subtitleId,
      readySubtitleId: drawing ? readyId : film.readySubtitleId,
      notLoaded: notLoaded ?? film.notLoaded,
      late: late ? { id: pictureRowId, slow: late === "slow" } : film.late,
    });

  const hide = () => {
    drawing?.remove();
    drawing = undefined;
    late = undefined;
    readyId = undefined;
  };

  const lose = (why: "unavailable" | "failed") => {
    hide();
    notLoaded = row && { kind: "subtitles", choice: row.label, unavailable: why === "unavailable" };
    report();
  };

  const wait = (how: Lateness | undefined) => {
    late = how;
    report();
  };

  const arrived = () => {
    readyId = pictureRowId;
    report();
  };

  const show = () => {
    if (!pictures) return;
    if (pictures.link === undefined) return lose("failed");
    drawing = drawPictures(video, openPictureTrack(scope, pictures.link, { failed: lose, late: wait, arrived }));
  };

  const engine = await start({
    failed: listener.failed,
    tracks: (tracks) => {
      film = tracks;
      report();
    },
  });
  show();
  report();

  return {
    ...engine,
    chooseSubtitles: (id) => {
      hide();
      notLoaded = undefined;
      engine.chooseSubtitles(id === pictureRowId ? undefined : id);
      if (id === pictureRowId) show();
      report();
    },
    carryOn: (moved) => {
      hide();
      notLoaded = undefined;
      pictures = moved.pictures;
      row = pictures && rowOf(pictures);
      // The stream's own subtitle would otherwise show under them.
      if (pictures) engine.chooseSubtitles(undefined);
      engine.carryOn(moved);
      show();
      report();
    },
    destroy: () => {
      hide();
      engine.destroy();
    },
  };
}
