// One Play under the viewer's Picture limit: the cap, the rendition of its size where the film is larger, and the one
// repeat where the answer's picture came back larger all the same.
import type { Playback } from "../contract/answers.ts";
import type { PlayRequest } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { effectiveLimit, isAbove, planPlay, type PictureLimit, type PlayPlan } from "../data/pictureLimit.ts";
import type { LimitFacts, PlaybackServer, PlaybackTarget, UnmetLimit } from "./playbackSessionTypes.ts";

// The limit a playback was asked with.
export interface Limited {
  readonly limit: PictureLimit;
}

export interface WithinLimit {
  readonly answer: CatalogResult<Playback>;
  readonly limited?: Limited;
  readonly unmet?: UnmetLimit;
}

const cannotMeet: CatalogResult<Playback> = { kind: "refused", reason: "data-cap-not-met", action: "choose-another" };

// A named track is in one version only, so the Play naming it is for that version.
function holding(target: PlaybackTarget, trackId: string | undefined): string | undefined {
  if (trackId === undefined) return undefined;
  return target.versions?.find((version) => version.tracks?.some((track) => track.id === trackId))?.id;
}

function planFor(saved: PictureLimit, request: PlayRequest, target: PlaybackTarget, facts: LimitFacts, larger?: Playback): PlayPlan {
  const byHand = target.versionPicked ? target.versionId : undefined;
  const picked = holding(target, request.audioTrackId ?? request.subtitleTrackId) ?? larger?.versionId ?? byHand;
  // A version that came back too large is that large, whatever the title said of it.
  const versions = (target.versions ?? []).map((version) =>
    version.id === larger?.versionId ? { ...version, picture: larger.how.picture } : version);
  return planPlay({ ...facts, limit: saved, versions, picked, asked: request.versionId });
}

function planned(request: PlayRequest, plan: PlayPlan & { kind: "send" }): PlayRequest {
  const { versionId, maxBitrate, renditionId } = plan;
  return {
    ...request,
    ...(versionId === undefined ? {} : { versionId }),
    ...(maxBitrate === undefined ? {} : { maxBitrate }),
    ...(renditionId === undefined ? {} : { renditionId }),
  };
}

export async function startWithin(
  saved: PictureLimit,
  request: PlayRequest,
  target: PlaybackTarget,
  server: PlaybackServer,
  end: (playbackId: string) => Promise<void>,
  signal: AbortSignal,
): Promise<WithinLimit> {
  const facts = await server.limitFacts(target.titleId, request.device, signal);
  if (!facts || signal.aborted) return { answer: { kind: "failed" } };
  const limit = effectiveLimit(saved, facts.minimum);
  if (limit === null) return { answer: await server.start(request) };
  const unmet = { limit, picked: target.versionPicked === true };
  const refused = { answer: cannotMeet, unmet };
  let plan = planFor(limit, request, target, facts);
  if (plan.kind === "cannot-meet") return refused;
  let answer = await server.start(planned(request, plan));
  if (answer.kind === "ok" && isAbove(answer.value.how.picture, limit)) {
    await end(answer.value.id);
    // A rendition was already named: asking again could only repeat it.
    if (plan.renditionId !== undefined) return refused;
    plan = planFor(limit, request, target, facts, answer.value);
    if (plan.kind === "cannot-meet" || plan.renditionId === undefined) return refused;
    answer = await server.start(planned(request, plan));
    if (answer.kind === "ok" && isAbove(answer.value.how.picture, limit)) {
      await end(answer.value.id);
      return refused;
    }
  }
  if (answer.kind === "refused" && answer.reason === "rendition-unavailable" && plan.renditionId !== undefined) return refused;
  return { answer, limited: { limit }, ...(answer.kind === "refused" && answer.reason === "data-cap-not-met" ? { unmet } : {}) };
}
