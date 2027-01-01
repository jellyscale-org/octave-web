import { useContext, useLayoutEffect, useRef, type ReactNode, type Ref } from "react";
import type { DisplayTitle } from "../data/display.ts";
import { notePosterColor } from "./pictureColor.ts";
import { Picture } from "./Picture.tsx";
import { StagePresenceContext } from "./Shell.tsx";
import { usePictureFailed, usePictureSource } from "./usePictureSource.ts";
import { usePosterFit } from "./usePosterFit.ts";
import { useSideways } from "./useSideways.ts";
import { useLettering } from "./stage/useLettering.ts";
import { useStage, type StageForm } from "./stage/useStage.ts";

// While a stage is mounted the shell's bar rides over it; without one the bar stays in flow.
export function useStagePresent(kind: "film" | "show" | null = null) {
  const presence = useContext(StagePresenceContext);
  useLayoutEffect(() => {
    presence?.setPresent(true);
    presence?.setKind(kind);
    return () => {
      presence?.setPresent(false);
      presence?.setKind(null);
    };
  }, [presence, kind]);
}

// What lays out the stage, from the pictures the server lists, never from what loads, so nothing moves as they arrive
// or fail.
function stageForm(title: DisplayTitle): StageForm {
  if (title.art?.wide || title.art?.lettered) return "wide";
  if (title.art?.poster) return "poster";
  return "plain";
}

interface StageProps {
  title: DisplayTitle;
  // The compact stage fills the window under the top bar, its words at most 36 rem wide.
  compact?: boolean;
  // The title is left to the picture, and printed only while that isn't there; `art` is the picture's place, which
  // decides it (useTitleInPicture.ts).
  inPicture: boolean;
  art: Ref<HTMLDivElement>;
  children: ReactNode;
}

// The stage a title's page and Home's lead share, edge to edge under the top bar: the title's wide picture behind the
// words, else its poster whole against the trailing edge, else its own ground alone; the words at the foot on the leading side.
export function Stage({ title, compact = false, inPicture, art, children }: StageProps) {
  useStagePresent(title.kind);
  const form = stageForm(title);
  const lettered = title.art?.lettered?.address;
  const wide = title.art?.wide ?? lettered;
  const picture = useRef<HTMLImageElement>(null);
  const wideSource = usePictureSource(title.id, wide, "wide", picture);
  const showing = wideSource.source.status === "showing" ? wideSource.source : undefined;
  const standIn = form === "wide" ? wideSource.standIn : undefined;
  const { lettering, onLoaded } = useLettering(inPicture ? lettered : undefined, wideSource.source, picture);
  const { stage, body, scrim } = useStage(form, picture, wide, `${lettering === "failed"} ${standIn}`);
  usePosterFit(stage, useSideways() && form === "poster", title.name);
  return (
    <div className={`title-card title-card--${form}${compact ? " title-card--compact" : ""}`} data-lettering={lettering} data-stand-in={standIn} ref={stage}>
      {/* The place, not the poster, sets the layout, so the poster arriving moves nothing. It stands in for a wide
          picture that failed in the same place, under the words, which keep theirs. */}
      {(form === "poster" || standIn) && (
        <div className="title-card__poster" aria-hidden="true"><Picture title={title} shape="poster" priority wordless /></div>
      )}
      {form !== "poster" && (
        <div className="title-card__art" aria-hidden="true" ref={art}>
          {showing && (
            <img
              // A new picture that shows its title never stands in the one before it.
              key={lettered && showing.address}
              className="title-card__picture"
              ref={picture}
              src={showing.address}
              alt=""
              width={1280}
              height={720}
              decoding="async"
              fetchPriority="high"
              onError={wideSource.onError}
              onLoad={(event) => {
                notePosterColor(showing.address, event.currentTarget);
                wideSource.onLoad();
                onLoaded(showing.address);
              }}
            />
          )}
          {form === "plain" && <Picture title={title} shape="wide" wordless />}
        </div>
      )}
      <div className="title-card__scrim" ref={scrim} aria-hidden="true" />
      <div className="title-card__body" ref={body}>
        {/* For the eye alone: the heading among the words, unseen, names the title to a screen reader throughout. */}
        {inPicture && <p className="title-card__name title-card__printed" aria-hidden="true">{title.name}</p>}
        {children}
      </div>
    </div>
  );
}

// The stacked form, for a window under 600 px wide or taller than wide: the picture edge to edge under the top bar,
// in a place the window's size sets, then the words beginning on its faded foot. Under 600 px the words stand wholly
// on the picture, so the title's ground lies behind them, as strong as they need and no stronger.
export function StackedStage({ title, children }: { title: DisplayTitle; children: ReactNode }) {
  useStagePresent(title.kind);
  const form = stageForm(title);
  const picture = useRef<HTMLImageElement>(null);
  // Over a picture that shows its title the ground stays full, so that title doesn't show through behind the words.
  const measured = form !== "plain" && !title.art?.lettered;
  const given = title.art?.wide ?? title.art?.poster;
  const { stage, body, scrim } = useStage(measured ? "wide" : "plain", picture, given, String(usePictureFailed(given)), 0);
  return (
    <div className={`stacked stacked--${form}`} ref={stage}>
      <div className="stacked__place" aria-hidden="true">
        {form === "poster"
          ? <Picture title={title} shape="poster" priority wordless ref={picture} />
          : <Picture title={title} shape="wide" priority wordless ref={picture} />}
        <div className="stacked__fade" />
      </div>
      {form !== "plain" && <div className="stacked__ground" ref={scrim} aria-hidden="true" />}
      <div className="stacked__words" ref={body}>{children}</div>
    </div>
  );
}
