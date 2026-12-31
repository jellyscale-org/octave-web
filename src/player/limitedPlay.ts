// One Play under the viewer's Picture limit: the cap, the rendition of its size where the film is larger, the smaller
// pictures where the server can't make that one, and the one repeat where the answer's picture came back larger.
import type { Playback } from "../contract/answers.ts";
import type { PlayRequest } from "../contract/models.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { askOrder, ceilingOf, effectiveLimit, isAbove, refusalAfterAll, type PictureAsk, type PictureLimit, type PlayFacts } from "../data/pictureLimit.ts";
import { sizeName } from "../data/titleDetails.ts";
import { tracksByVersion } from "./languageHints.ts";
import { sameSubtitle } from "./movedVersion.ts";
import type { LimitFacts, PlaybackServer, PlaybackTarget, UnmetLimit } from "./playbackSessionTypes.ts";

// The limit a playback was asked with.
export interface Limited {
  readonly limit: PictureLimit;
}

export interface WithinLimit {
  readonly answer: CatalogResult<Playback>;
  readonly limited?: Limited;
  readonly unmet?: UnmetLimit;
  // The versions asked for under the limit, where none could be converted fast enough.
  readonly tried?: readonly string[];
}

const cannotMeet: CatalogResult<Playback> = { kind: "refused", reason: "data-cap-not-met", action: "choose-another" };

// A named track is in one version only, so the Play naming it is for that version.
function holding(target: PlaybackTarget, trackId: string | undefined): string | undefined {
  if (trackId === undefined) return undefined;
  return target.versions?.find((version) => version.tracks?.some((track) => track.id === trackId))?.id;
}

// The tracks the viewer picked by hand in this visit. Any other the Play names came from what the profile saved or kept,
// and another version may play its own.
type ByHand = ReadonlySet<string | undefined>;

function factsFor(saved: PictureLimit, request: PlayRequest, target: PlaybackTarget, byHand: ByHand, facts: LimitFacts, larger?: Playback): PlayFacts {
  const held = [request.audioTrackId, request.subtitleTrackId].find((trackId) => byHand.has(trackId) && trackId !== undefined);
  const picked = holding(target, held) ?? (target.versionPicked ? target.versionId : undefined);
  // A version that came back too large is that large, whatever the title said of it.
  const versions = (target.versions ?? []).map((version) =>
    version.id === larger?.versionId ? { ...version, picture: larger.how.picture } : version);
  return { ...facts, limit: saved, versions, picked, asked: larger?.versionId ?? request.versionId };
}

const trackKinds = [["audioTrackId", "audio"], ["subtitleTrackId", "subtitle"]] as const;

// The Play for one picture. A saved or kept track goes as that version's own, or not at all where it has none.
function planned(request: PlayRequest, limit: PictureLimit, { versionId, renditionId }: PictureAsk, target: PlaybackTarget, byHand: ByHand) {
  const asked: PlayRequest = {
    ...request,
    maxBitrate: ceilingOf(limit),
    ...(versionId === undefined ? {} : { versionId }),
    ...(renditionId === undefined ? {} : { renditionId }),
  };
  let lacks = false;
  for (const [field, kind] of trackKinds) {
    const trackId = asked[field];
    if (trackId === undefined || byHand.has(trackId) || asked.versionId === undefined) continue;
    const own = sameSubtitle(tracksByVersion(target.versions ?? [], kind), trackId, asked.versionId);
    if (own === undefined) {
      delete asked[field];
      lacks ||= kind === "audio";
    } else asked[field] = own;
  }
  return { asked, lacks };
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
  superseded: () => boolean,
): Promise<Answer | undefined> {
  for (const ask of asks) {
    if (superseded()) return { ask, answer: { kind: "failed" } };
    const answer = await send(ask);
    if (answer.kind !== "refused" || !cannotMake.has(answer.reason)) return { ask, answer };
    reasons.push(answer.reason);
  }
  return undefined;
}

// The width the film would play at with no limit, where only one could: of the version the Play names, else of any
// playable one, each sent as it is.
export function widthWithoutLimit({ versions, playability, asked }: Pick<PlayFacts, "versions" | "playability" | "asked">): number | undefined {
  const candidates = versions.filter((version) => (asked === undefined ? playability.get(version.id)?.playable !== false : version.id === asked));
  const widths = candidates.map(({ id }) => playability.get(id)?.renditions?.find((rendition) => rendition.picture.sent === "as-it-is")?.picture.width);
  const sizes = new Set(widths.map((width) => (width === undefined ? undefined : sizeName(width))));
  return sizes.size === 1 ? widths[0] : undefined;
}

// The version chosen by hand is what the screen speaks of only where its picture really is larger than the limit.
function unmetLimit(limit: PictureLimit, target: PlaybackTarget, facts: PlayFacts, larger?: Playback): UnmetLimit {
  const byHand = target.versionPicked ? facts.versions.find((version) => version.id === target.versionId) : undefined;
  const picture = larger && larger.versionId === byHand?.id ? larger.how.picture : (byHand?.picture ?? null);
  const plays = widthWithoutLimit({ ...facts, asked: facts.picked ?? facts.asked });
  return { limit, picked: isAbove(picture, limit), ...(plays === undefined ? {} : { plays }) };
}

// superseded: a newer Play has taken this one's place, so nothing more is asked for it.
export async function startWithin(
  saved: PictureLimit,
  request: PlayRequest,
  target: PlaybackTarget,
  server: PlaybackServer,
  end: (playbackId: string) => Promise<void>,
  signal: AbortSignal,
  superseded: () => boolean,
  byHand: ByHand,
): Promise<WithinLimit> {
  const facts = await server.limitFacts(target.titleId, request.device, signal);
  if (!facts || superseded()) return { answer: { kind: "failed" } };
  const limit = effectiveLimit(saved, facts.minimum);
  if (limit === null) return { answer: await server.start(request) };
  const planFacts = factsFor(limit, request, target, byHand, facts);
  let larger: Playback | undefined;
  const overLimit = () => ({ answer: cannotMeet, unmet: unmetLimit(limit, target, planFacts, larger) });
  const sent: PlayRequest[] = [];
  const send = (ask: PictureAsk) => {
    const { asked } = planned(request, limit, ask, target, byHand);
    sent.push(asked);
    return server.start(asked);
  };
  // Versions with the saved or kept sound are asked before those without: hearing the film in that language matters more
  // than its picture's size.
  const inOrder = (asks: readonly PictureAsk[]) =>
    [...asks].sort((first, second) => Number(planned(request, limit, first, target, byHand).lacks) - Number(planned(request, limit, second, target, byHand).lacks));
  const reasons: string[] = [];
  let made = await firstMade(inOrder(askOrder(planFacts)), send, reasons, superseded);
  // A superseded answer goes back as it is, for the session to end.
  if (superseded()) return { answer: made?.answer ?? { kind: "failed" } };
  if (made?.answer.kind === "ok" && isAbove(made.answer.value.how.picture, limit)) {
    larger = made.answer.value;
    await end(larger.id);
    // A rendition was already named: asking again could only repeat it.
    if (made.ask.renditionId !== undefined) return overLimit();
    const { versionId: largerVersion } = larger;
    const again = inOrder(askOrder(factsFor(limit, request, target, byHand, facts, larger)))
      .filter((ask) => ask.renditionId !== undefined || (ask.versionId !== undefined && ask.versionId !== largerVersion))
      .filter((ask) => !sent.some((asked) => asked.versionId === ask.versionId && asked.renditionId === ask.renditionId));
    if (again.length === 0) return overLimit();
    made = await firstMade(again, send, reasons, superseded);
    if (superseded()) return { answer: made?.answer ?? { kind: "failed" } };
    if (made?.answer.kind === "ok" && isAbove(made.answer.value.how.picture, limit)) {
      await end(made.answer.value.id);
      return overLimit();
    }
  }
  if (made) return { answer: made.answer, limited: { limit } };
  const reason = refusalAfterAll(planFacts, reasons);
  if (reason === "data-cap-not-met") return overLimit();
  const tried = [...new Set(sent.flatMap((asked) => asked.versionId ?? []))];
  const action = reason === "machines-busy" ? "retry" : "choose-another";
  return { answer: { kind: "refused", reason, action }, tried };
}
