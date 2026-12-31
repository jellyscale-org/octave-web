// One Play under the viewer's Picture limit: the cap, the rendition of its size where the film is larger, the smaller
// pictures where the server can't make that one, and the one repeat where the answer's picture came back larger.
import type { Playback } from "../contract/answers.ts";
import type { PlayRequest } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { askOrder, ceilingOf, effectiveLimit, isAbove, refusalAfterAll, type PictureAsk, type PictureLimit, type PlayFacts } from "../data/pictureLimit.ts";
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

function factsFor(saved: PictureLimit, request: PlayRequest, target: PlaybackTarget, facts: LimitFacts, larger?: Playback): PlayFacts {
  const byHand = target.versionPicked ? target.versionId : undefined;
  const picked = holding(target, request.audioTrackId ?? request.subtitleTrackId) ?? larger?.versionId ?? byHand;
  // A version that came back too large is that large, whatever the title said of it.
  const versions = (target.versions ?? []).map((version) =>
    version.id === larger?.versionId ? { ...version, picture: larger.how.picture } : version);
  return { ...facts, limit: saved, versions, picked, asked: request.versionId };
}

function planned(request: PlayRequest, limit: PictureLimit, { versionId, renditionId }: PictureAsk): PlayRequest {
  return {
    ...request,
    maxBitrate: ceilingOf(limit),
    ...(versionId === undefined ? {} : { versionId }),
    ...(renditionId === undefined ? {} : { renditionId }),
  };
}

// The refusals that say this picture can't be made, where a smaller one may.
const cannotMake: ReadonlySet<string> = new Set(["machines-too-slow", "machines-busy", "data-cap-not-met", "rendition-unavailable"]);

interface Answer {
  readonly ask: PictureAsk;
  readonly answer: CatalogResult<Playback>;
}

// Asks for each picture in turn, once, until one is answered otherwise. None answers so: the reasons say why.
async function firstMade(
  asks: readonly PictureAsk[],
  send: (ask: PictureAsk) => Promise<CatalogResult<Playback>>,
  reasons: string[],
  signal: AbortSignal,
): Promise<Answer | undefined> {
  for (const ask of asks) {
    if (signal.aborted) return { ask, answer: { kind: "failed" } };
    const answer = await send(ask);
    if (answer.kind !== "refused" || !cannotMake.has(answer.reason)) return { ask, answer };
    reasons.push(answer.reason);
  }
  return undefined;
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
  const overLimit = { answer: cannotMeet, unmet };
  const planFacts = factsFor(limit, request, target, facts);
  const send = (ask: PictureAsk) => server.start(planned(request, limit, ask));
  const reasons: string[] = [];
  let made = await firstMade(askOrder(planFacts), send, reasons, signal);
  if (made?.answer.kind === "ok" && isAbove(made.answer.value.how.picture, limit)) {
    await end(made.answer.value.id);
    // A rendition was already named: asking again could only repeat it.
    if (made.ask.renditionId !== undefined) return overLimit;
    const again = askOrder(factsFor(limit, request, target, facts, made.answer.value)).filter((ask) => ask.renditionId !== undefined);
    if (again.length === 0) return overLimit;
    made = await firstMade(again, send, reasons, signal);
    if (made?.answer.kind === "ok" && isAbove(made.answer.value.how.picture, limit)) {
      await end(made.answer.value.id);
      return overLimit;
    }
  }
  if (made) return { answer: made.answer, limited: { limit } };
  const reason = refusalAfterAll(planFacts, reasons);
  if (reason === "data-cap-not-met") return overLimit;
  return { answer: { kind: "refused", reason, action: reason === "machines-busy" ? "retry" : "choose-another" } };
}
