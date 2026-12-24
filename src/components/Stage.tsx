import { useContext, useLayoutEffect, type ReactNode } from "react";
import type { DisplayTitle } from "../data/display.ts";
import { notePosterColor } from "./pictureColor.ts";
import { Picture } from "./Picture.tsx";
import { StagePresenceContext } from "./Shell.tsx";
import { usePictureSource } from "./usePictureSource.ts";
import { usePosterFit } from "./usePosterFit.ts";
import { useSideways } from "./useSideways.ts";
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
  if (title.art?.wide) return "wide";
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
  const { stage, body, scrim, picture } = useStage(form);
  usePosterFit(stage, useSideways() && form === "poster", title.name);
  const wide = title.art?.wide;
  const wideSource = usePictureSource(title.id, wide);
  const showing = wideSource.source.status === "showing" ? wideSource.source : undefined;
  return (
    <div className={`title-card title-card--${form}${compact ? " title-card--compact" : ""}`} ref={stage}>
      {form === "poster" ? (
        // The place, not the poster, sets the layout, so the poster arriving moves nothing.
        <div className="title-card__poster" aria-hidden="true"><Picture title={title} shape="poster" priority /></div>
      ) : (
        <div className="title-card__art" aria-hidden="true">
          {showing && (
            <img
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
              onLoad={(event) => notePosterColor(showing.address, event.currentTarget)}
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
