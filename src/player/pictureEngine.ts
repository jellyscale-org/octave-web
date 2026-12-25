import { words } from "../words.ts";
import { noTracks, pictureRowId, type Engine, type EngineListener, type PictureSubtitle, type Tracks } from "./engine.ts";
import { languageName } from "./labels.ts";
import type { MediaScope } from "./linkGuard.ts";
import { drawPictures, type PictureDrawing } from "./pictureOverlay.ts";
import { openPictureTrack, type Lateness } from "./pictureTrack.ts";

// The film's engine with the picked subtitle of pictures beside its own: one more row among the subtitles, drawn while
// it is chosen. One that fails goes off, the film plays on, and choosing its row tries again.
export async function withPictures(
  video: HTMLVideoElement,
  scope: MediaScope,
  pictures: PictureSubtitle,
  listener: EngineListener,
  start: (listener: EngineListener) => Promise<Engine>,
): Promise<Engine> {
  const row = {
    id: pictureRowId,
    label: pictures.label ?? languageName(pictures.language || undefined),
    language: pictures.language || undefined,
    outside: true,
    description: words["tracks.subtitlesAsPictures"](),
  };
  let film: Tracks = noTracks;
  let drawing: PictureDrawing | undefined;
  let notLoaded: Tracks["notLoaded"];
  let late: Lateness | undefined;

  const report = () =>
    listener.tracks({
      ...film,
      subtitles: [...film.subtitles, row],
      subtitleId: drawing ? row.id : film.subtitleId,
      notLoaded: notLoaded ?? film.notLoaded,
      late: late && { id: row.id, slow: late === "slow" },
    });

  const hide = () => {
    drawing?.remove();
    drawing = undefined;
    late = undefined;
  };

  const lose = (why: "unavailable" | "failed") => {
    hide();
    notLoaded = { kind: "subtitles", choice: row.label, unavailable: why === "unavailable" };
    report();
  };

  const wait = (how: Lateness | undefined) => {
    late = how;
    report();
  };

  const show = () => {
    if (pictures.link === undefined) return lose("failed");
    drawing = drawPictures(video, openPictureTrack(scope, pictures.link, { failed: lose, late: wait }));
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
      engine.chooseSubtitles(id === row.id ? undefined : id);
      if (id === row.id) show();
      report();
    },
    destroy: () => {
      hide();
      engine.destroy();
    },
  };
}
