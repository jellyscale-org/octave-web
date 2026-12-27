import { useContext, useLayoutEffect, useRef, type ReactNode } from "react";
import type { DisplayTitle } from "../data/display.ts";
import { notePosterColor } from "./pictureColor.ts";
import { Picture } from "./Picture.tsx";
import { PrintedTitle } from "./PrintedTitle.tsx";
import { StagePresenceContext } from "./Shell.tsx";
import { usePictureSource } from "./usePictureSource.ts";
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

// What fills the stage, from the pictures the server lists, never from what loads, so nothing moves as they arrive.
function stageForm(title: DisplayTitle): StageForm {
  if (title.art?.wide || title.art?.lettered) return "wide";
  if (title.art?.poster) return "poster";
  return "plain";
}

interface StageProps {
  title: DisplayTitle;
  // The compact stage fills the window under the top bar, its words at most 36 rem wide.
  compact?: boolean;
  children: ReactNode;
}

// The stage a title's page and Home's lead share, edge to edge under the top bar: the title's wide picture behind the
// words, else its poster whole against the trailing edge, else its type card; the words at the foot on the leading side.
export function Stage({ title, compact = false, children }: StageProps) {
  useStagePresent(title.kind);
  const form = stageForm(title);
  const lettered = title.art?.lettered;
  const wide = title.art?.wide ?? lettered;
  const wideSource = usePictureSource(title.id, wide);
  const showing = wideSource.source.status === "showing" ? wideSource.source : undefined;
  const picture = useRef<HTMLImageElement>(null);
  const { lettering, onLoaded } = useLettering(lettered, wideSource.source, picture);
  const { stage, body, scrim } = useStage(form, picture, wide, lettering === "failed");
  usePosterFit(stage, useSideways() && form === "poster", title.name);
  return (
    <div className={`title-card title-card--${form}${compact ? " title-card--compact" : ""}`} data-lettering={lettering} ref={stage}>
      {form === "poster" ? (
        // The place, not the poster, sets the layout, so the poster arriving moves nothing.
        <div className="title-card__poster" aria-hidden="true"><Picture title={title} shape="poster" priority /></div>
      ) : (
        <div className="title-card__art" aria-hidden="true">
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
              // A stale wide link can resolve to a poster; show that whole instead of cropping it.
              style={showing.address === wide ? undefined : { objectFit: "contain" }}
              onError={wideSource.onError}
              onLoad={(event) => {
                notePosterColor(showing.address, event.currentTarget);
                onLoaded(showing.address);
              }}
            />
          )}
          {form === "plain" && <Picture title={title} shape="wide" wordless />}
        </div>
      )}
      <div className="title-card__scrim" ref={scrim} aria-hidden="true" />
      <div className="title-card__body" ref={body}>
        {children}
      </div>
    </div>
  );
}

// The stacked form, for a window under 600 px wide or taller than wide: the picture edge to edge under the top bar,
// in a place the window's size sets, then the words beginning on its faded foot.
export function StackedStage({ title, children }: { title: DisplayTitle; children: ReactNode }) {
  useStagePresent(title.kind);
  const form = stageForm(title);
  if (title.art?.lettered) return <LetteredStack title={title} address={title.art.lettered}>{children}</LetteredStack>;
  return (
    <div className={`stacked stacked--${form}`}>
      <div className="stacked__place" aria-hidden="true">
        {form === "poster"
          ? <Picture title={title} shape="poster" priority />
          : <Picture title={title} shape="wide" priority wordless />}
        <div className="stacked__fade" />
      </div>
      <div className="stacked__words">{children}</div>
    </div>
  );
}

// The stacked form over a picture that shows the title: the title is printed at the picture's foot, over the words,
// only while that picture isn't there.
function LetteredStack({ title, address, children }: { title: DisplayTitle; address: string; children: ReactNode }) {
  const { source, onError } = usePictureSource(title.id, address);
  const picture = useRef<HTMLImageElement>(null);
  const { lettering, onLoaded } = useLettering(address, source, picture);
  return (
    <div className="stacked stacked--wide" data-lettering={lettering}>
      <div className="stacked__place" aria-hidden="true">
        <span className="picture picture--wide">
          {source.status === "showing" && (
            <img
              key={source.address}
              className="picture__image"
              ref={picture}
              src={source.address}
              alt=""
              width={1280}
              height={720}
              decoding="async"
              fetchPriority="high"
              onError={onError}
              onLoad={(event) => {
                notePosterColor(source.address, event.currentTarget);
                onLoaded(source.address);
              }}
            />
          )}
        </span>
        <div className="stacked__fade" />
      </div>
      <PrintedTitle title={title} />
      <div className="stacked__words">{children}</div>
    </div>
  );
}
