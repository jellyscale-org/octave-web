// A local stand-in for jellyscale's web sign-in, built from the pinned contract's operations, reasons and
// examples, serving the release build on the same origin as the server would. Tests steer it per browser
// with a `fake-outcome` cookie. It is a test tool only: no build ships it.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, join, normalize, posix } from "node:path";
import { fileURLToPath } from "node:url";
import { contentSecurityPolicy } from "../../security-policy.ts";
import { primaryLanguage } from "../../src/player/labels.ts";
import { genresOf, inGenre } from "./genres.ts";
import { keptAfter, matchOf, nothingKept, type KeptPicks } from "./kept.ts";
import { asMatched, endMatches, matchPosters, matchRoutes } from "./match.ts";
import { isSeparatePart, separateDeliveries, separatePlaylist } from "./separateAudio.ts";
import { watching } from "./watching.ts";
import { wishedSubtitle, type Wishes } from "./wishes.ts";

interface Reason {
  action: string;
  status: number;
}

interface Contract {
  paths: Record<string, Record<string, { operationId: string }>>;
  "x-reasons": Record<string, Reason>;
}

const contract: Contract = JSON.parse(readFileSync(fileURLToPath(new URL("../../spec/contract/contract.json", import.meta.url)), "utf8"));
const reasons = contract["x-reasons"];
const operationIds = Object.values(contract.paths).flatMap((methods) => Object.values(methods).map((operation) => operation.operationId));

const port = Number(process.argv[2] ?? 4177);
const origin = `http://127.0.0.1:${port}`;
const root = fileURLToPath(new URL("../../dist-release/", import.meta.url));

const pendingCookie = "jellyscale_web_sign_in";
const sessionCookie = "jellyscale";
const codeLife = 60_000;

interface Pending {
  challenge: string;
  state: string;
  returnTo: string;
  code: string | null;
  codeAt: number;
  used: boolean;
  // The TV's code a proof is for: from a trip to prove who the person is instead of signing in (approve), or from a
  // sign-in that proves it too (proveFor).
  approve: string | null;
  proof: string | null;
  proveFor: boolean;
  proofUsed: boolean;
}

const pendings = new Map<string, Pending>();
const sessions = new Map<string, string>();

interface FakeDevice {
  app: string;
  current: boolean;
  id: string;
  lastUsedAt: string;
  name: string | null;
  signedInAt: string;
}

const deviceLists = new Map<string, FakeDevice[]>();
const fakeDay = 24 * 60 * 60_000;
const fakedeviceIds = [
  "5eb97db7-0e14-4f7e-a883-38f7173f875f",
  "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12",
  "3b0f6a7e-2d44-4a55-8c0a-1a5f0e9b7c21",
];

// A session's own devices: this browser's current one first, then two other devices to sign out.
function devicesFor(session: string): FakeDevice[] {
  const kept = deviceLists.get(session);
  if (kept) return kept;
  const now = Date.now();
  const at = (time: number) => new Date(time).toISOString();
  const fresh: FakeDevice[] = [
    { id: randomUUID(), app: "web", name: "Chrome on macOS", signedInAt: at(now - 12 * fakeDay), lastUsedAt: at(now), current: true },
    { id: fakedeviceIds[1] ?? randomUUID(), app: "android-tv", name: "SHIELD Android TV", signedInAt: at(now - 18 * fakeDay), lastUsedAt: at(now), current: false },
    { id: fakedeviceIds[2] ?? randomUUID(), app: "android-tv", name: "Living room TV", signedInAt: at(now - 25 * fakeDay), lastUsedAt: at(now - 16 * fakeDay), current: false },
  ];
  deviceLists.set(session, fresh);
  return fresh;
}

// Each sign-in's account's profiles, oldest first, and which one this sign-in acts as. `fake-profiles` names them
// (names joined by commas, each escaped); without it the account has one profile with no name, as a provider that
// gives none leaves it. `fake-account-name` gives the account its own name.
interface FakeProfiles {
  profiles: { id: string; name: string }[];
  current: string;
}

const profileLists = new Map<string, FakeProfiles>();

function profilesFor(request: IncomingMessage, session: string): FakeProfiles {
  const kept = profileLists.get(session);
  if (kept) return kept;
  const named = cookies(request).get("fake-profiles");
  const names = named === undefined ? [""] : named.split(",").map((name) => decodeURIComponent(name));
  const profiles = names.map((name) => ({ id: randomUUID(), name }));
  const fresh = { profiles, current: profiles[0]?.id ?? "" };
  profileLists.set(session, fresh);
  return fresh;
}

// Whose place and history a request reads and writes: the profile its sign-in acts as.
function profileOf(request: IncomingMessage, session: string): string {
  return `${session}/${profilesFor(request, session).current}`;
}

function listedProfiles(request: IncomingMessage, session: string) {
  const { profiles, current } = profilesFor(request, session);
  return profiles.map((profile) => ({ ...profile, current: profile.id === current }));
}

// As the contract cleans every account text: control characters become spaces, invisible ones go, and the ends are
// trimmed; a long name is cut, not refused.
function cleanName(value: string): string {
  return value.replace(/\p{Cc}/gu, " ").replace(/[\p{Cf}]/gu, "").trim().slice(0, 128);
}

// `fake-add-profile`, `fake-rename-profile` and `fake-select-profile` refuse with that reason, or with `no-answer`
// answer as a gateway with no server behind it would. `fake-profile-limit` sets how many profiles an account may have.
function forcedRefusal(request: IncomingMessage, response: ServerResponse, cookie: string): boolean {
  const forced = cookies(request).get(cookie);
  if (forced === undefined) return false;
  if (forced === "no-answer") {
    response.writeHead(502, { "Content-Type": "text/plain" });
    response.end("Bad gateway");
    return true;
  }
  refuse(response, forced);
  return true;
}

function nameRefusal(request: IncomingMessage, session: string, name: string, renamed: string | null): string | null {
  if (name === "") return "name-not-valid";
  const others = profilesFor(request, session).profiles.filter((profile) => profile.id !== renamed);
  return others.some((profile) => profile.name.toLowerCase() === name.toLowerCase()) ? "name-taken" : null;
}

async function createProfileHandler(request: IncomingMessage, response: ServerResponse) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { name?: unknown } | null;
  if (!body || typeof body.name !== "string") return refuse(response, "invalid-request");
  if (forcedRefusal(request, response, "fake-add-profile")) return;
  const name = cleanName(body.name);
  const refused = nameRefusal(request, session, name, null);
  if (refused) return refuse(response, refused);
  const kept = profilesFor(request, session);
  if (kept.profiles.length >= cookieNumber(request, "fake-profile-limit", 5)) return refuse(response, "too-many-people");
  const profile = { id: randomUUID(), name };
  kept.profiles.push(profile);
  json(response, 201, { ...profile, current: false });
}

async function renameProfileHandler(request: IncomingMessage, response: ServerResponse, id: string) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { name?: unknown } | null;
  if (!body || typeof body.name !== "string") return refuse(response, "invalid-request");
  if (forcedRefusal(request, response, "fake-rename-profile")) return;
  const kept = profilesFor(request, session);
  const profile = kept.profiles.find((listed) => listed.id.toLowerCase() === id.toLowerCase());
  if (!profile) return refuse(response, "not-allowed");
  const name = cleanName(body.name);
  const refused = nameRefusal(request, session, name, profile.id);
  if (refused) return refuse(response, refused);
  profile.name = name;
  json(response, 200, { ...profile, current: profile.id === kept.current });
}

async function selectProfileHandler(request: IncomingMessage, response: ServerResponse) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { profileId?: unknown } | null;
  if (forcedRefusal(request, response, "fake-select-profile")) return;
  const kept = profilesFor(request, session);
  const profile = kept.profiles.find((listed) => typeof body?.profileId === "string" && listed.id.toLowerCase() === body.profileId.toLowerCase());
  if (!profile) return refuse(response, "invalid-request");
  kept.current = profile.id;
  response.writeHead(204, noStore);
  response.end();
}

async function profileRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  const route = `${request.method} ${address.pathname}`;
  if (route === "GET /api/v1/profiles") {
    const session = signedIn(request);
    if (!session) refuse(response, "not-signed-in");
    else json(response, 200, { profiles: listedProfiles(request, session) });
    return true;
  }
  if (route === "POST /api/v1/profiles") {
    await createProfileHandler(request, response);
    return true;
  }
  if (route === "PUT /api/v1/profiles/selected") {
    await selectProfileHandler(request, response);
    return true;
  }
  const renamed = /^\/api\/v1\/profiles\/([^/]+)\/name$/.exec(address.pathname);
  if (request.method !== "PUT" || !renamed?.[1]) return false;
  await renameProfileHandler(request, response, decodeURIComponent(renamed[1]));
  return true;
}

// What each profile of each session has kept as its languages; unset reads as the contract's default.
const languageLists = new Map<string, Record<string, unknown>>();
const audioModes = ["original", "preferred"];
const subtitleModes = ["off", "when-needed", "always"];

function languageText(value: unknown): boolean {
  return typeof value === "string" && value !== "";
}

// As the contract keeps them: `preferred` needs a language and `original` takes none; a subtitle language has to be
// present exactly when subtitles aren't off.
function languagesRefused(body: Record<string, unknown> | null): boolean {
  if (!body || !audioModes.includes(String(body.audioMode)) || !subtitleModes.includes(String(body.subtitleMode))) return true;
  const audioWithout = body.audioMode === "original" && languageText(body.preferredAudioLanguage);
  const audioMissing = body.audioMode === "preferred" && !languageText(body.preferredAudioLanguage);
  return audioWithout || audioMissing;
}

// `fake-languages-load` and `fake-languages-save` refuse with that reason, or with `no-answer` as a gateway would.
async function languageRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  if (address.pathname !== "/api/v1/preferences/languages") return false;
  const session = signedIn(request);
  if (!session) {
    refuse(response, "not-signed-in");
    return true;
  }
  const key = profileOf(request, session);
  if (request.method === "GET") {
    if (forcedRefusal(request, response, "fake-languages-load")) return true;
    json(response, 200, languageLists.get(key) ?? { audioMode: "original", preferredAudioLanguage: null, subtitleMode: "off", preferredSubtitleLanguage: null });
    return true;
  }
  if (request.method !== "PUT") return false;
  const body = await readBody(request) as Record<string, unknown> | null;
  if (forcedRefusal(request, response, "fake-languages-save")) return true;
  if (languagesRefused(body)) {
    refuse(response, "invalid-request");
    return true;
  }
  languageLists.set(key, body as Record<string, unknown>);
  json(response, 200, body);
  return true;
}

// What each profile of each session keeps as its audio and subtitle choice for a title.
const keptPicks = new Map<string, KeptPicks>();

// Every listed track, by the id a kept choice names it with.
function trackNamed(id: string | null): Shaped | undefined {
  if (id === null) return undefined;
  const versions = [...titleDetails.values()].flatMap((details) => list(details.versions) as Shaped[]);
  return versions.flatMap((version) => list(version.tracks) as Shaped[]).find((listed) => listed.id === id);
}

// The kept choice of the signed-in profile for one title: read it, or replace the whole of it, a kind left out with none.
async function trackPickRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  const titleId = /^\/api\/v1\/titles\/([^/]+)\/track-picks$/.exec(address.pathname)?.[1];
  if (titleId === undefined) return false;
  const session = signedIn(request);
  if (!session) {
    refuse(response, "not-signed-in");
    return true;
  }
  const title = decodeURIComponent(titleId);
  const key = `${profileOf(request, session)}|${title}`;
  const kept = keptPicks.get(key) ?? nothingKept;
  if (request.method === "GET") {
    json(response, 200, kept);
    return true;
  }
  if (request.method !== "PUT") return false;
  const body = await readBody(request) as Record<string, unknown> | null;
  const isFilm = titleDetails.get(title)?.kind === "film";
  const next = keptAfter(body, kept, (trackId) => isFilm && trackNamed(trackId)?.commentary === true);
  if (!next) {
    refuse(response, "invalid-request");
    return true;
  }
  keptPicks.set(key, next);
  json(response, 200, next);
  return true;
}

// The cookie fake-pictures names the best pair of each title that plays unconverted here, as "id:size:hdr" joined by
// "+"; every other title asked about plays only converted. Without the cookie, the answer leaves every title out.
async function unconvertedPictures(request: IncomingMessage, response: ServerResponse) {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { device?: unknown; titleIds?: unknown } | null;
  const ids = Array.isArray(body?.titleIds) ? body.titleIds as string[] : [];
  if (!body?.device || ids.length < 1 || ids.length > 50) return refuse(response, "invalid-request");
  const named = cookies(request).get("fake-pictures");
  if (named === undefined) return json(response, 200, { titles: [] });
  const pairs = new Map(named.split("+").map((entry) => entry.split(":")).map(([id = "", size = "", hdr = ""]) => [id, { size, hdr }]));
  return json(response, 200, { titles: ids.map((id) => ({ id, pictureFormats: [pairs.get(id)].filter(Boolean) })) });
}

// Which of a title's ready versions play on the device stated: all, but those the `fake-cannot-play` cookie names,
// with `|` between them. Asked what Play would choose, it says what the same Play would start, where it would start one.
async function playabilityRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  const titleId = /^\/api\/v1\/titles\/([^/]+)\/playability$/.exec(address.pathname)?.[1];
  if (request.method !== "POST" || titleId === undefined) return false;
  const session = signedIn(request);
  if (!session) {
    refuse(response, "not-signed-in");
    return true;
  }
  const body = await readBody(request) as Record<string, unknown> | null;
  const details = titleDetails.get(decodeURIComponent(titleId));
  if (typeof body?.device !== "object" || !details) {
    refuse(response, details ? "invalid-request" : "title-not-found");
    return true;
  }
  const cannot = cookies(request).get("fake-cannot-play")?.split("|") ?? [];
  const ready = ((details.versions ?? []) as Shaped[]).filter((version) => version.state === "ready");
  const no = { playable: false, reason: "device-cannot-play", action: "choose-another" };
  const wanted = body.wouldPlay as PlayWish | undefined;
  const choice = wanted && ready.some(({ id }) => !cannot.includes(String(id)))
    ? choicesOf(request, session, details, { ...wanted, device: body.device as Statement })
    : undefined;
  json(response, 200, {
    versions: ready.map(({ id }) => ({ id, playableHere: cannot.includes(String(id)) ? no : { playable: true } })),
    ...(choice && !("refusal" in choice) ? { wouldPlay: {
      versionId: choice.version.id,
      selectedAudioTrackId: choice.source?.id,
      ...(choice.pickedSubtitle ? { selectedSubtitleTrackId: choice.pickedSubtitle.id } : {}),
      ...(choice.keptChoice ? { keptChoice: choice.keptChoice } : {}),
    } } : {}),
  });
  return true;
}

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webp": "image/webp",
  ".json": "application/json",
  ".txt": "text/plain; charset=utf-8",
};

const noStore = { "Cache-Control": "no-store", Vary: "Authorization, Cookie, Jellyscale-Page-Key" };

function random(): string {
  return randomBytes(32).toString("base64url");
}

function cookies(request: IncomingMessage): Map<string, string> {
  const pairs = (request.headers.cookie ?? "").split(";").map((pair) => pair.trim().split("="));
  return new Map(pairs.filter((pair) => pair.length === 2).map(([name = "", value = ""]) => [name, value]));
}

function json(response: ServerResponse, status: number, body: unknown, headers: Record<string, string | string[]> = {}) {
  response.writeHead(status, { ...noStore, "Content-Type": "application/json", ...headers });
  response.end(JSON.stringify(body));
}

function refuse(response: ServerResponse, reason: string, headers: Record<string, string | string[]> = {}) {
  const known = reasons[reason] ?? { action: "retry", status: 500 };
  json(response, known.status, { service: "jellyscale", reason, action: known.action }, headers);
}

function redirect(response: ServerResponse, location: string, headers: Record<string, string | string[]> = {}) {
  response.writeHead(302, { ...noStore, "Referrer-Policy": "no-referrer", Location: location, ...headers });
  response.end();
}

function sameOrigin(request: IncomingMessage): boolean {
  const site = request.headers["sec-fetch-site"];
  const from = request.headers.origin;
  if (from !== undefined && from !== origin) return false;
  return site === "same-origin" || (site === undefined && from === origin);
}

function signedIn(request: IncomingMessage): string | null {
  const session = cookies(request).get(sessionCookie);
  const key = request.headers["jellyscale-page-key"];
  if (!session || typeof key !== "string" || sessions.get(session) !== key) return null;
  return session;
}

function challengeOf(key: string): string {
  return createHash("sha256").update(key).digest("base64url");
}

// A copy of jellyscale's validReturnAddress (internal/contract/web_checks.go at 2127b5f5): RFC 3986 unreserved or
// reserved bytes other than #, valid percent-escapes, one leading slash, no // or encoded slash in the path,
// at most 1,024 bytes, and never /api or under it.
const returnBytes = /^[A-Za-z0-9\-._~:/?[\]@!$&'()*+,;=%]*$/;

function decodedPath(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

function allowedReturn(value: string): boolean {
  if (value.length === 0 || Buffer.byteLength(value) > 1024 || !value.startsWith("/")) return false;
  if (value[1] === "/" || value[1] === "\\") return false;
  if (!returnBytes.test(value) || /%(?![0-9A-Fa-f]{2})/.test(value)) return false;
  const [path = ""] = value.split("?");
  if (path.includes("//") || /%(2f|5c)/i.test(path)) return false;
  const decoded = decodedPath(path);
  if (decoded === null) return false;
  const cleaned = posix.normalize(decoded).replace(/(.)\/$/, "$1").toLowerCase();
  return cleaned !== "/api" && !cleaned.startsWith("/api/");
}

// The contract gives a proof no shape: `fake-proof-shape=long` issues one unlike the sign-in's codes.
function newProof(request: IncomingMessage): string {
  return cookies(request).get("fake-proof-shape") === "long" ? `${random()}.${random()}~` : random();
}

// The return: a sign-in's code, and with proveFor a proof for its TV's code too, which lasts from now.
function issueCode(pending: Pending): string {
  pending.code = random();
  pending.codeAt = Date.now();
  const proof = pending.proveFor && pending.proof !== null ? `&proof=${pending.proof}` : "";
  return `${pending.returnTo}#state=${pending.state}&code=${pending.code}${proof}`;
}

function startWebSignIn(request: IncomingMessage, response: ServerResponse, query: URLSearchParams) {
  const challenge = query.get("challenge") ?? "";
  const state = query.get("state") ?? "";
  const returnTo = query.get("return") ?? "/";
  if (!sameOrigin(request)) return redirect(response, "/?reason=wrong-origin&action=ask-operator");
  if (!/^[A-Za-z0-9_-]{43}$/.test(challenge) || !/^[A-Za-z0-9._~-]{43,128}$/.test(state) || !allowedReturn(returnTo)) {
    return redirect(response, "/?reason=invalid-request&action=update-app");
  }
  const outcome = cookies(request).get("fake-outcome") ?? "code";
  // As the server answers a request it won't take: back to the start, with no state.
  if (outcome === "query-invalid-request") return redirect(response, "/?reason=invalid-request&action=update-app");
  if (outcome !== "code" && outcome !== "provider") {
    const action = reasons[outcome]?.action ?? "retry";
    return redirect(response, `${returnTo}#state=${state}&reason=${outcome}&action=${action}`);
  }
  const approve = query.get("approve");
  const proveFor = query.get("proveFor");
  if (approve !== null && proveFor !== null) return redirect(response, "/?reason=invalid-request&action=update-app");
  if (approve !== null) return startProof(request, response, { challenge, state, returnTo, approve });
  const proofFor = proveFor === null ? null : tvCodeOf(proveFor);
  if (proveFor !== null && proofFor === null) return redirect(response, "/?reason=invalid-request&action=update-app");
  const id = random();
  const pending: Pending = {
    challenge, state, returnTo, code: null, codeAt: 0, used: false,
    approve: proofFor, proof: proofFor === null || cookies(request).get("fake-proof") === "none" ? null : newProof(request), proveFor: proofFor !== null, proofUsed: false,
  };
  pendings.set(id, pending);
  const cookie = `${pendingCookie}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`;
  if (outcome === "provider") return redirect(response, `/fake/provider?pending=${id}`, { "Set-Cookie": cookie });
  redirect(response, issueCode(pending), { "Set-Cookie": cookie });
}

async function readBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of request) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  if (text.length > 16_384) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

async function finishWebSignIn(request: IncomingMessage, response: ServerResponse) {
  if (!sameOrigin(request)) return refuse(response, "wrong-origin");
  const body = await readBody(request) as { code?: unknown; pageKey?: unknown; name?: unknown } | null;
  if (!body || typeof body.code !== "string" || typeof body.pageKey !== "string") return refuse(response, "invalid-request");
  const pending = pendings.get(cookies(request).get(pendingCookie) ?? "");
  const matches = pending && !pending.used && pending.code === body.code && Date.now() - pending.codeAt < codeLife;
  if (pending && pending.code === body.code) pending.used = true;
  if (!matches || challengeOf(body.pageKey) !== pending.challenge) return refuse(response, "sign-in-ended");
  const session = random();
  sessions.set(session, body.pageKey);
  const now = new Date().toISOString();
  const name = typeof body.name === "string" ? body.name : null;
  // A sign-in that proved who the person is for a TV keeps its pending cookie, which approving needs with the proof.
  const sessionSet = `${sessionCookie}=${session}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000`;
  const cookiesSet = pending.proveFor ? [sessionSet] : [sessionSet, `${pendingCookie}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`];
  json(response, 201, { device: { app: "web", current: true, id: randomUUID(), lastUsedAt: now, name, signedInAt: now } }, {
    "Set-Cookie": cookiesSet,
  });
}

// `fake-subs`: "default" gives the converted stream an Italian subtitle marked as its default; "german" gives it a
// German one, so a test can tell the stream it started from the one a pick started after it. Neither is one of the
// title's own, so the stream's rows are told apart from the title's.
function subtitleLanguage(choice: string | undefined): string | undefined {
  if (choice === "default") return "it";
  if (choice === "german") return "de";
  return undefined;
}

function identity(response: ServerResponse) {
  json(response, 200, { service: "jellyscale", release: "1.0.0", versions: [{ version: "v1", operations: operationIds }] });
}

function provider(response: ServerResponse, query: URLSearchParams) {
  const id = query.get("pending") ?? "";
  response.writeHead(200, { ...noStore, "Content-Type": "text/html; charset=utf-8" });
  response.end(`<!doctype html><title>Sign-in service</title><h1>Sign-in service</h1><a href="/fake/provider/done?pending=${encodeURIComponent(id)}">Continue</a>`);
}

function providerDone(response: ServerResponse, query: URLSearchParams) {
  const pending = pendings.get(query.get("pending") ?? "");
  if (!pending) return refuse(response, "sign-in-ended");
  redirect(response, issueCode(pending));
}

// The lists: the contract's example titles among invented ones, enough for several pages of films. No film starts with X.
interface Listed {
  id: string;
  name: string;
  year: number | null;
}

const filmWords = ["Amber", "Birch", "Cinder", "Dune", "Ember", "Fjord", "Glass", "Harbour", "Iris", "Juniper", "Kestrel", "Lantern",
  "Meadow", "North", "Orchard", "Pine", "Rowan", "Salt", "Tide", "Umber", "Vale", "Willow", "Yarrow", "Zephyr"];

const catalog: Record<"films" | "shows", Listed[]> = {
  films: [
    { id: "5eb97db7-0e14-4f7e-a883-38f7173f875f", name: "The Quiet Coast", year: 1961 },
    { id: "film-rooms", name: "12 Rooms", year: 2004 },
    { id: "film-emile", name: "Émile", year: null },
    { id: "film-tokyo", name: "東京の夜", year: 1953 },
    // More titles under Y than a page holds.
    ...Array.from({ length: 120 }, (_, index) => ({ id: `film-yew-${index + 1}`, name: `Yew ${index + 1}`, year: null })),
    ...Array.from({ length: 230 }, (_, index) => ({
      id: `film-${index}`,
      name: `${filmWords[index % filmWords.length]} ${Math.floor(index / filmWords.length) + 1}`,
      year: 1950 + (index % 70),
    })),
  ],
  shows: [
    { id: "0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", name: "The Harbour", year: 2012 },
    { id: "show-atlas", name: "Atlas", year: 2019 },
    { id: "show-ferry", name: "Night Ferry", year: 2021 },
    { id: "show-ice", name: "Under the Ice", year: null },
  ],
};

// Posters, served as the contract's getPicture describes, from the sample's invented art. The Quiet Coast's list
// gives an old link, which answers picture-not-found until its details give the current one; Dune 1's names
// another origin, which no app may load.
const quietCoastPoster = "/api/stream/v1/pictures/5eb97db7-0e14-4f7e-a883-38f7173f875f/poster/q8bVb0d2mJx4Lk1nT7pZcA3sR9yE6uWf0hG2jK5oN1M";
const harbourPoster = "/api/stream/v1/pictures/0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11/poster/Vn3Kp8sQ1xD7cF0bH4mJ2wL9tR6yA5eG1uZ3iO8kN0E";
const birchPoster = `/api/stream/v1/pictures/film-1/poster/${createHash("sha256").update("birch").digest("base64url")}`;
// Cinder 1's poster came after the list was read: only its details give it.
const cinderPoster = `/api/stream/v1/pictures/film-2/poster/${createHash("sha256").update("cinder").digest("base64url")}`;
// Tidewater's stills: one served, one this fake refuses as gone.
const tidewaterStill = `/api/stream/v1/pictures/tide-1-1/still/${createHash("sha256").update("slack water").digest("base64url")}`;
const tidewaterGoneStill = `/api/stream/v1/pictures/tide-1-3/still/${createHash("sha256").update("spring tide").digest("base64url")}`;
const posterFiles = new Map([
  [quietCoastPoster, "p-harbour-lights.webp"],
  [tidewaterStill, "e-saltmarsh-4.webp"],
  [harbourPoster, "p-cartographer.webp"],
  [birchPoster, "p-ironwood.webp"],
  [cinderPoster, "p-ironwood.webp"],
  ...matchPosters,
]);
const listedPosters = new Map([
  ["5eb97db7-0e14-4f7e-a883-38f7173f875f", `/api/stream/v1/pictures/5eb97db7-0e14-4f7e-a883-38f7173f875f/poster/${createHash("sha256").update("old").digest("base64url")}`],
  ["0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", harbourPoster],
  ["film-1", birchPoster],
  ["film-3", "https://elsewhere.invalid/poster.webp"],
]);
const detailPosters = new Map([...listedPosters, ["5eb97db7-0e14-4f7e-a883-38f7173f875f", quietCoastPoster], ["film-2", cinderPoster]]);

// Every poster link that reached the server with a browser's session cookie, as an image element sends it, so a test
// can see what its own browser asked for and what its cache served instead.
const postersAsked = new Map<string, { path: string; served: boolean }[]>();

function notePosterAsked(request: IncomingMessage, path: string, served: boolean) {
  const session = cookies(request).get(sessionCookie);
  if (!session) return;
  postersAsked.set(session, [...(postersAsked.get(session) ?? []), { path, served }]);
}

// It reads no sign-in: a poster loads for anyone with its link.
function getPicture(request: IncomingMessage, response: ServerResponse, { pathname, search }: URL) {
  const file = posterFiles.get(pathname);
  // The size is part of the address a cache keeps a picture by.
  notePosterAsked(request, `${pathname}${search}`, file !== undefined);
  if (!file) return refuse(response, "picture-not-found");
  sendPicture(response, file, "public, max-age=31536000, immutable");
}

function sendPicture(response: ServerResponse, file: string, caching: string) {
  const bytes = readFileSync(fileURLToPath(new URL(`../../src/data/sample-art/${file}`, import.meta.url)));
  response.writeHead(200, {
    "Content-Type": "image/webp",
    "Content-Length": String(bytes.length),
    "Cache-Control": caching,
    "X-Content-Type-Options": "nosniff",
  });
  response.end(bytes);
}

// As the contract describes the name order: no capitals, accents or leading article; code point order.
function nameKey(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/^(the|a|an)\s+/, "");
}

function letterOf(name: string): string {
  const first = nameKey(name).charAt(0);
  if (/[a-z]/.test(first)) return first.toUpperCase();
  if (/[\p{L}]/u.test(first)) return "other";
  return "#";
}

function compareText(first: string, second: string): number {
  if (first === second) return 0;
  return first < second ? -1 : 1;
}

// A title as a list tells it to one browser, with the match an operator chose there.
function listedFor(session: string, title: Listed): Listed & { poster: string | null } {
  return { poster: listedPosters.get(title.id) ?? null, ...asMatched(session, title) };
}

function ordered(session: string, kind: "films" | "shows", sort: string, order: string): (Listed & { poster: string | null })[] {
  const titles = catalog[kind].map((title, added) => ({ title: listedFor(session, title), added }));
  titles.sort((first, second) => {
    if (sort === "added") return first.added - second.added;
    return compareText(nameKey(first.title.name), nameKey(second.title.name)) || compareText(first.title.id, second.title.id);
  });
  if (order === "desc") titles.reverse();
  return titles.map(({ title }) => title);
}

function cursor(sort: string, order: string, id: string, filters = ""): string {
  return Buffer.from(JSON.stringify({ sort, order, id, filters })).toString("base64url");
}

// Where a cursor starts among all the titles. One for another sort, order or set of filters, or one the server never
// gave, is an invalid request.
function cursorStart(titles: Listed[], sort: string, order: string, filters: string, from: string | null): number {
  if (from === null) return 0;
  try {
    const read = JSON.parse(Buffer.from(from, "base64url").toString("utf8")) as { sort?: string; order?: string; id?: string; filters?: string };
    if (read.sort !== sort || read.order !== order || read.filters !== filters) return -1;
    return titles.findIndex((title) => title.id === read.id);
  } catch {
    return -1;
  }
}

// The filters a list was asked for, as its cursors name them, and whether a title passes them.
function filtersOf(request: IncomingMessage, session: string, query: URLSearchParams) {
  const genre = query.get("genre");
  const watched = query.get("watched");
  const profile = profileOf(request, session);
  const passes = ({ id }: Listed) => (genre === null || inGenre(genre, id, cookies(request).get("fake-genres")))
    && (watched === null || watchingChanges.isWatchedWhole(profile, id) === (watched === "true"));
  return { name: JSON.stringify([genre, watched]), passes };
}

function listTitles(request: IncomingMessage, response: ServerResponse, kind: "films" | "shows", query: URLSearchParams) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const sort = query.get("sort") ?? "name";
  const order = query.get("order") ?? "asc";
  const limitText = query.get("limit") ?? "60";
  if (!["name", "year", "added"].includes(sort) || !["asc", "desc"].includes(order) || !/^[1-9]\d*$/.test(limitText)) {
    return refuse(response, "invalid-request");
  }
  const limit = Number(limitText);
  if (limit > 200) return refuse(response, "invalid-request");
  const filters = filtersOf(request, session, query);
  const profile = profileOf(request, session);
  const titles = ordered(session, kind, sort, order);
  const start = cursorStart(titles, sort, order, filters.name, query.get("from"));
  if (start < 0) return refuse(response, "invalid-request");
  // Filtered from the cursor on, so one whose own title was watched since still leads to the titles after it.
  const rest = titles.slice(start).filter(filters.passes);
  const page = rest.slice(0, limit);
  const after = rest[limit];
  const entries = page.map((title) => (kind === "films"
    ? { ...title, label: null, widePicture: null, watched: watchingChanges.isWatched(profile, title.id) }
    : { ...title, widePicture: null }));
  json(response, 200, { [kind]: entries, next: after ? cursor(sort, order, after.id, filters.name) : null });
}

function listFilters(request: IncomingMessage, response: ServerResponse, kind: "films" | "shows") {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  json(response, 200, { audioLanguages: [], genres: genresOf(catalog[kind], cookies(request).get("fake-genres")), subtitleLanguages: [] });
}

function listLetters(request: IncomingMessage, response: ServerResponse, kind: "films" | "shows", query: URLSearchParams) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const order = query.get("order") ?? "asc";
  if (!["asc", "desc"].includes(order)) return refuse(response, "invalid-request");
  const letters: { letter: string; from: string }[] = [];
  const filters = filtersOf(request, session, query);
  for (const title of ordered(session, kind, "name", order).filter(filters.passes)) {
    const letter = letterOf(title.name);
    if (!letters.some((entry) => entry.letter === letter)) letters.push({ letter, from: cursor("name", order, title.id, filters.name) });
  }
  json(response, 200, { letters });
}

// What a search finds, as the contract's searchTitles describes it: by a title's name, or by its director's or a cast
// member's, a name that is the query first, then one that starts with it, then a later word that does, then a person.
const people = new Map<string, readonly string[]>([
  ["5eb97db7-0e14-4f7e-a883-38f7173f875f", ["Director A", "Performer A", "Performer B"]],
  ["0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", ["Performer B", "Mara Quill"]],
  ["film-rooms", ["Ines Varga"]],
]);

function searchKey(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

function startsAWord(text: string, query: string): boolean {
  return ` ${searchKey(text)}`.includes(` ${query}`);
}

function searchRank(title: Listed, query: string): number {
  const name = searchKey(title.name);
  if (name === query) return 0;
  if (name.startsWith(query)) return 1;
  if (startsAWord(title.name, query)) return 2;
  if ((people.get(title.id) ?? []).some((person) => startsAWord(person, query))) return 3;
  return -1;
}

function searchTitles(request: IncomingMessage, response: ServerResponse, query: URLSearchParams) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const asked = query.get("q") ?? "";
  const limitText = query.get("limit") ?? "60";
  if (!asked.trim() || [...asked].length > 100 || /\p{Cc}/u.test(asked) || !/^[1-9]\d*$/.test(limitText) || Number(limitText) > 200) {
    return refuse(response, "invalid-request");
  }
  const needle = searchKey(asked);
  const found = (["films", "shows"] as const)
    .flatMap((kind) => catalog[kind].map((listed) => {
      const title = listedFor(session, listed);
      return { kind, title, rank: needle ? searchRank(title, needle) : -1 };
    }))
    .filter((entry) => entry.rank >= 0)
    .sort((first, second) => first.rank - second.rank
      || compareText(nameKey(first.title.name), nameKey(second.title.name))
      || compareText(first.title.id, second.title.id));
  const from = query.get("from");
  const start = from === null ? 0 : found.findIndex((entry) => cursor("search", needle, entry.title.id) === from);
  if (start < 0) return refuse(response, "invalid-request");
  const limit = Number(limitText);
  const after = found[start + limit];
  const entries = found.slice(start, start + limit).map(({ kind, title }) => {
    if (kind === "films") return { film: { ...title, label: null, widePicture: null } };
    return { show: { ...title, widePicture: null } };
  });
  json(response, 200, { entries, next: after ? cursor("search", needle, after.title.id) : null });
}

// One title's details: the contract's own examples, and invented titles for what the examples don't show.
interface Shaped {
  [field: string]: unknown;
}

type TitleExamples = Record<"film" | "show" | "season" | "episode", { value: Shaped }>;
const titleExamples = (contract as unknown as {
  paths: Record<string, { get: { responses: Record<string, { content: Record<string, { examples: TitleExamples }> }> } }>;
}).paths["/api/{version}/titles/{titleId}"]?.get.responses["200"]?.content["application/json"]?.examples;
if (!titleExamples) throw new Error("the contract has no title examples");

function track(id: string, kind: "audio" | "subtitle", language: string | null, marks: Shaped = {}): Shaped {
  return {
    id, kind, codec: kind === "audio" ? "eac3" : "subrip", language, title: null, channels: kind === "audio" ? 6 : null,
    text: kind === "subtitle", image: false, beside: false, default: false, forced: false, hearingImpaired: false,
    audioDescription: false, commentary: false, ...marks,
  };
}

function ready(id: string, minutes: number, width: number, hdr: string, tracks: Shaped[]): Shaped {
  return { id, state: "ready", lengthMs: minutes * 60_000, picture: { codec: "hevc", width, height: Math.round(width * 9 / 16), hdr }, tracks, chapters: [] };
}

function notReady(id: string, state: string, reason?: string): Shaped {
  return { id, state, ...(reason ? { reason } : {}), lengthMs: null, picture: null, tracks: null, chapters: null };
}

const plainTracks = [track("plain-audio", "audio", "eng", { default: true })];

function film(id: string, name: string, year: number | null, versions: Shaped[], label: string | null = null): Shaped {
  return { kind: "film", id, name, label, poster: null, widePicture: null, ready: versions.some((version) => version.state === "ready"), year, versions };
}

interface EpisodeDraft {
  id: string;
  number: number | null;
  lastNumber?: number;
  name?: string;
  ready?: boolean;
  // Listed in the season, and in the episode's own details.
  still?: string;
  description?: string;
  // Given by the episode's own details only.
  director?: string;
  cast?: string[];
  tracks?: Shaped[];
  versions?: Shaped[];
}

interface SeasonDraft {
  id: string;
  number: number;
  name?: string;
  specials?: boolean;
  episodes: EpisodeDraft[];
}

const titleDetails = new Map<string, Shaped>();

function draftVersions({ id, number, ready: isReady = true, tracks = plainTracks, versions }: EpisodeDraft): Shaped[] {
  if (versions) return versions;
  return [isReady ? ready(`${id}-version`, 40 + (number ?? 9), 1920, "sdr", tracks) : notReady(`${id}-version`, "waiting")];
}

// What the season's own list says of an episode: each left out where there is none.
function listedFacts(draft: EpisodeDraft) {
  const { still, description } = draft;
  const lengthMs = draftVersions(draft).find((version) => version.state === "ready")?.lengthMs;
  return { ...(still ? { still } : {}), ...(description ? { description } : {}), ...(lengthMs ? { lengthMs } : {}) };
}

function addShow(id: string, name: string, year: number | null, seasons: SeasonDraft[]) {
  const drafts = new Map(seasons.flatMap((season) => season.episodes).map((episode) => [episode.id, episode]));
  const listed = seasons.map((season) => ({
    id: season.id, number: season.number, name: season.name ?? null, specials: season.specials ?? false,
    episodes: season.episodes.map((episode) => ({
      id: episode.id, number: episode.number, lastNumber: episode.lastNumber ?? null, name: episode.name ?? null,
      ready: episode.ready ?? true, seasonName: season.name ?? null, seasonNumber: season.number,
      seasonSpecials: season.specials ?? false, showName: name, ...listedFacts(episode),
    })),
  }));
  titleDetails.set(id, { kind: "show", id, name, poster: null, widePicture: null, year, seasons: listed });
  for (const season of listed) {
    titleDetails.set(season.id, { kind: "season", ...season, showId: id, showName: name });
    for (const episode of season.episodes) {
      const draft = drafts.get(episode.id);
      titleDetails.set(episode.id, {
        kind: "episode", ...episode, seasonId: season.id, showId: id, versions: draft ? draftVersions(draft) : [],
        ...(draft?.director ? { director: draft.director } : {}), ...(draft?.cast ? { cast: draft.cast } : {}),
      });
    }
  }
}

for (const name of ["film", "show", "season", "episode"] as const) {
  const example = titleExamples[name].value;
  // The fake's titles have no wide picture, so a test that injects one is the only way a stage gets it.
  titleDetails.set(String(example.id), { ...example, widePicture: null });
}
titleDetails.set("film-rooms", film("film-rooms", "12 Rooms", 2004, [
  ready("rooms-4k", 112, 3840, "dolby-vision", [
    track("rooms-en", "audio", "eng", { default: true, codec: "aac" }),
    track("rooms-fr", "audio", "fre", { codec: "opus" }),
    track("rooms-commentary", "audio", "eng", { channels: 2, commentary: true }),
    track("rooms-dts", "audio", "deu", { channels: 8, codec: "dts", profile: "DTS-HD MA" }),
    track("rooms-atmos", "audio", "spa", { channels: 8, codec: "truehd", profile: "Dolby TrueHD + Dolby Atmos", atmos: true }),
    track("rooms-en-sub", "subtitle", "eng"),
    track("rooms-sdh", "subtitle", "eng", { hearingImpaired: true }),
    track("rooms-forced", "subtitle", "fre", { forced: true }),
    // A subtitle of pictures.
    track("rooms-pictures", "subtitle", "jpn", { codec: "hdmv_pgs_subtitle", text: false, image: true }),
  ]),
  ready("rooms-1080", 110, 1920, "sdr", [track("rooms-1080-en", "audio", "eng", { default: true })]),
  notReady("rooms-waiting", "waiting"),
  notReady("rooms-folder", "unsupported"),
], "Director’s cut"));
// Two versions of one film, each listing its own tracks, for a move from one to the other.
titleDetails.set("film-two-cuts", film("film-two-cuts", "Two Cuts", 1999, [
  ready("cuts-wide", 90, 3840, "hdr10", [
    track("cuts-wide-en", "audio", "eng", { default: true, codec: "aac" }),
    track("cuts-wide-fr", "audio", "fre", { codec: "aac" }),
    track("cuts-wide-sub", "subtitle", "eng"),
  ]),
  ready("cuts-small", 90, 1920, "sdr", [
    track("cuts-small-en", "audio", "eng", { default: true, codec: "aac" }),
    track("cuts-small-de", "audio", "deu", { codec: "aac" }),
    track("cuts-small-sub", "subtitle", "eng"),
  ]),
]));
// A dub the file plays by default, ahead of the track marked original.
titleDetails.set("film-dubbed", film("film-dubbed", "Paper Lanterns", 2012, [
  ready("dubbed-version", 90, 1920, "sdr", [
    track("dubbed-en", "audio", "eng", { default: true, codec: "aac" }),
    track("dubbed-ja", "audio", "jpn", { original: true, codec: "aac" }),
    track("dubbed-en-sub", "subtitle", "eng"),
    track("dubbed-ja-sub", "subtitle", "jpn"),
  ]),
]));
titleDetails.set("film-languages", film("film-languages", "Tongues", 2020, [
  ready("languages-version", 90, 1920, "sdr", [
    track("languages-audio", "audio", "eng", { default: true }),
    track("languages-albanian", "subtitle", "sqi", { title: "English" }),
    track("languages-arabic", "subtitle", "ara"),
    track("languages-english", "subtitle", "eng"),
    track("languages-sdh", "subtitle", "eng", { hearingImpaired: true }),
    track("languages-forced-sdh", "subtitle", "eng", { forced: true, hearingImpaired: true }),
    track("languages-french", "subtitle", "fra"),
  ]),
]));
// A film whose own default subtitle is a track of pictures, beside two more of pictures, one forced, and one of text.
titleDetails.set("film-reels", film("film-reels", "Reels", 2019, [
  ready("reels-version", 90, 1920, "sdr", [
    track("reels-audio", "audio", "eng", { default: true }),
    track("reels-pictures", "subtitle", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true, default: true }),
    track("reels-forced-pictures", "subtitle", "fra", { codec: "hdmv_pgs_subtitle", text: false, image: true, forced: true }),
    track("reels-french", "subtitle", "fra"),
  ]),
]));
// Films with signs and foreign words tracks: in text beside both of the film's sounds, in pictures, and in one of two
// versions.
const signsSounds = [track("signs-audio", "audio", "eng", { default: true, codec: "aac" })];
titleDetails.set("film-signs", film("film-signs", "Signposts", 2015, [
  ready("signs-version", 90, 1920, "sdr", [
    ...signsSounds,
    track("signs-audio-french", "audio", "fre", { codec: "opus" }),
    track("signs-full", "subtitle", "eng"),
    track("signs-english", "subtitle", "eng", { forced: true }),
    track("signs-french", "subtitle", "fra", { forced: true }),
  ]),
]));
titleDetails.set("film-signs-pictures", film("film-signs-pictures", "Billboards", 2014, [
  ready("billboards-version", 90, 1920, "sdr", [
    ...signsSounds,
    track("billboards-signs", "subtitle", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true, forced: true }),
    track("billboards-full", "subtitle", "eng"),
  ]),
]));
titleDetails.set("film-signs-versions", film("film-signs-versions", "Waymarks", 2013, [
  ready("waymarks-4k", 90, 3840, "sdr", [...signsSounds, track("waymarks-signs", "subtitle", "eng", { forced: true })]),
  ready("waymarks-1080", 90, 1920, "sdr", signsSounds),
]));
// A version with signs in text, one with them in pictures and one with none, for a move from one to another.
titleDetails.set("film-signs-moving", film("film-signs-moving", "Crossroads", 2011, [
  ready("crossroads-4k", 90, 3840, "sdr", [...signsSounds, track("crossroads-signs", "subtitle", "eng", { forced: true })]),
  ready("crossroads-1080", 90, 1920, "sdr", [
    ...signsSounds,
    track("crossroads-signs-pictures", "subtitle", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true, forced: true }),
  ]),
  ready("crossroads-720", 90, 1280, "sdr", [...signsSounds, track("crossroads-full", "subtitle", "eng")]),
]));
// Signs with no full track beside them.
titleDetails.set("film-signs-only", film("film-signs-only", "Waypoints", 2012, [
  ready("waypoints-version", 90, 1920, "sdr", [...signsSounds, track("waypoints-signs", "subtitle", "eng", { forced: true })]),
]));
// Signs kept beside the film, which never show by themselves.
titleDetails.set("film-signs-beside", film("film-signs-beside", "Annexes", 2014, [
  ready("annexes-version", 90, 1920, "sdr", [
    ...signsSounds,
    track("annexes-signs", "subtitle", "eng", { forced: true, beside: true }),
    track("annexes-signs-pictures", "subtitle", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true, forced: true, beside: true }),
    track("annexes-full", "subtitle", "eng"),
  ]),
]));
// A film with a subtitle of pictures and one of text alike in each language, the pictures declared first in English and
// the text first in French.
titleDetails.set("film-discs", film("film-discs", "Discs", 2016, [
  ready("discs-version", 90, 1920, "sdr", [
    track("discs-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("discs-english-pictures", "subtitle", "eng", { codec: "hdmv_pgs_subtitle", text: false, image: true }),
    track("discs-english", "subtitle", "eng"),
    track("discs-french", "subtitle", "fra"),
    track("discs-french-pictures", "subtitle", "fra", { codec: "hdmv_pgs_subtitle", text: false, image: true }),
  ]),
]));
// A film with two subtitles of text and two of pictures, each in a language of its own.
titleDetails.set("film-tongues", film("film-tongues", "Tongues", 2017, [
  ready("tongues-version", 90, 1920, "sdr", [
    track("tongues-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("tongues-english", "subtitle", "eng"),
    track("tongues-french", "subtitle", "fra"),
    track("tongues-spanish", "subtitle", "spa", { codec: "hdmv_pgs_subtitle", text: false, image: true }),
    track("tongues-japanese", "subtitle", "jpn", { codec: "hdmv_pgs_subtitle", text: false, image: true }),
  ]),
]));
// A film whose French subtitle is a file of pictures beside it, which the server can't send yet, with the text copy the
// server made of them, and no French sound.
titleDetails.set("film-lines", film("film-lines", "Lines", 2018, [
  ready("lines-version", 90, 1920, "sdr", [
    track("lines-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("lines-english", "subtitle", "eng"),
    track("lines-pictures", "subtitle", "fra", { codec: "hdmv_pgs_subtitle", text: false, image: true, beside: true }),
    track("lines-copy", "subtitle", "fra", { derivedFrom: "lines-pictures" }),
  ]),
]));
// A film with subtitle files beside it: German as text, which the server sends, and French as a VobSub pair, which it
// can't.
titleDetails.set("film-margins", film("film-margins", "Margins", 2015, [
  ready("margins-version", 90, 1920, "sdr", [
    track("margins-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("margins-german", "subtitle", "deu", { codec: "ass", beside: true }),
    track("margins-french", "subtitle", "fra", { codec: "dvd_subtitle", text: false, image: true, beside: true }),
  ]),
]));
// Films with picture files beside them in three languages and no other subtitles: short names, and names too long to
// be said in two lines.
const besidePictures = (film: string, language: string) =>
  track(`${film}-${language}`, "subtitle", language, { codec: "dvd_subtitle", text: false, image: true, beside: true });
for (const [id, name, languages] of [
  ["film-atlases", "Atlases", ["fra", "deu", "jpn"]],
  ["film-highlands", "Highlands", ["ckb", "gla", "fry"]],
] as const) {
  titleDetails.set(id, film(id, name, 2016, [
    ready(`${id}-version`, 90, 1920, "sdr", [
      track(`${id}-audio`, "audio", "eng", { default: true, codec: "aac" }),
      ...languages.map((language) => besidePictures(id, language)),
    ]),
  ]));
}
// A film whose subtitle tracks are told apart only by their files' titles, with two English tracks alike in every way,
// and a second version whose two French tracks are alike too.
titleDetails.set("film-accents", film("film-accents", "Accents", 2017, [
  ready("accents-version", 90, 1920, "sdr", [
    track("accents-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("accents-english", "subtitle", "eng"),
    track("accents-deaf", "subtitle", "eng", { title: "English SDH", hearingImpaired: true }),
    track("accents-deaf-again", "subtitle", "eng", { title: "English SDH", hearingImpaired: true }),
    track("accents-castilian", "subtitle", "spa", { title: "Castilian" }),
    track("accents-latin", "subtitle", "spa", { title: "Latin American" }),
    track("accents-latin-talk", "subtitle", "spa", { title: "Latin American (Commentary)", commentary: true }),
  ]),
  ready("accents-small", 90, 1280, "sdr", [
    track("accents-small-audio", "audio", "eng", { default: true, codec: "aac" }),
    track("accents-french", "subtitle", "fra"),
    track("accents-french-again", "subtitle", "fra"),
  ]),
]));
// Thirty subtitles, so every Subtitles menu is longer than the window.
const voices = ["afr", "ara", "bul", "ces", "dan", "deu", "ell", "eng", "est", "fin", "fra", "heb", "hin", "hrv", "hun", "ind", "ita", "jpn", "kor", "lav", "lit", "nld", "nor", "pol", "por", "ron", "spa", "swe", "tur", "ukr"];
titleDetails.set("film-voices", film("film-voices", "Thirty Voices", 2021, [
  ready("voices-version", 90, 1920, "sdr", [
    track("voices-audio", "audio", "eng", { default: true, codec: "aac" }),
    ...voices.map((language) => track(`voices-${language}`, "subtitle", language)),
  ]),
]));
titleDetails.set("film-emile",film("film-emile", "Émile", null, [notReady("emile-limit", "failed", "limit")]));
for (const listed of catalog.films) {
  if (!titleDetails.has(listed.id)) titleDetails.set(listed.id, film(listed.id, listed.name, listed.year, [ready(`${listed.id}-version`, 95, 1920, "sdr", plainTracks)]));
}
addShow("0d8c3a52-7b1e-4a4c-9c2f-6f1b2a9d4e11", "The Harbour", 2012, [
  { id: "harbour-specials", number: 0, specials: true, episodes: [{ id: "harbour-special-1", number: 1, name: "Christmas at the Harbour" }] },
  {
    id: "3b0f6a7e-2d44-4a55-8c0a-1a5f0e9b7c21", number: 1, episodes: [
      { id: "harbour-pilot", number: null, name: "Pilot" },
      { id: "harbour-unnumbered", number: null },
      { id: "9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12", number: 1 },
      { id: "harbour-1-2", number: 2, name: "Low Tide" },
      { id: "harbour-1-4", number: 4, lastNumber: 5, name: "The Long Night" },
      { id: "harbour-1-6", number: 6, lastNumber: 7 },
      { id: "harbour-1-8", number: 8, name: "Unfinished", ready: false },
    ],
  },
  { id: "harbour-2", number: 2, name: "The Last Winter", episodes: [{ id: "harbour-2-1", number: 1, name: "First Frost" }] },
]);
// A show whose episodes name their tracks apart, as each file does: the first two hold the same sounds and subtitles,
// the third other sounds, neither French, and no subtitle.
const saltmarshTracks = (episode: string) => [
  track(`${episode}-en`, "audio", "eng", { default: true, codec: "aac" }),
  track(`${episode}-fr`, "audio", "fra", { codec: "opus" }),
  track(`${episode}-sub-en`, "subtitle", "eng"),
  track(`${episode}-sub-fr`, "subtitle", "fra"),
];
addShow("show-saltmarsh", "Saltmarsh Radio", 2023, [
  { id: "saltmarsh-1", number: 1, episodes: [
    { id: "saltmarsh-1-1", number: 1, name: "Low Water", tracks: saltmarshTracks("salt1") },
    { id: "saltmarsh-1-2", number: 2, name: "Storm Signal", tracks: saltmarshTracks("salt2") },
    { id: "saltmarsh-1-3", number: 3, name: "Dead Air", tracks: [track("salt3-en", "audio", "eng", { default: true, codec: "aac" }), track("salt3-es", "audio", "spa", { codec: "opus" })] },
  ] },
]);
addShow("show-atlas", "Atlas", 2019, Array.from({ length: 6 }, (_, index) => ({
  id: `atlas-${index + 1}`, number: index + 1, episodes: [{ id: `atlas-${index + 1}-1`, number: 1 }],
  // One long unbreakable season name, as a real server can send.
  ...(index === 0 ? { name: "Donaudampfschifffahrtsgesellschaftskapitän" } : {}),
})));
// A show whose first episode has two versions.
const reefVersions = [ready("reef-4k", 52, 3840, "sdr", plainTracks), ready("reef-1080", 51, 1920, "sdr", plainTracks)];
addShow("show-reef", "The Reef", 2024, [
  { id: "reef-1", number: 1, episodes: [{ id: "reef-1-1", number: 1, name: "High Water", versions: reefVersions }, { id: "reef-1-2", number: 2 }] },
]);
// A show whose Play episode has a name and no number.
addShow("show-unnumbered", "Loose Ends", 2024, [{ id: "loose-1", number: 1, episodes: [{ id: "loose-pilot", number: null, name: "Pilot" }] }, { id: "loose-2", number: 2, episodes: [{ id: "loose-2-1", number: 1 }] }]);
addShow("show-ferry", "Night Ferry", 2021, [{ id: "ferry-1", number: 1, episodes: [{ id: "ferry-1-1", number: 1, ready: false }, { id: "ferry-1-2", number: 2 }] }]);
addShow("show-ice", "Under the Ice", null, []);
// A season whose episodes' details carry a still, none, and one that won't load; and a season with no stills at all.
addShow("show-tidewater", "Tidewater", 2022, [
  { id: "tide-1", number: 1, episodes: [
    { id: "tide-1-1", number: 1, name: "Slack Water", still: tidewaterStill, description: "The ferry stops running, and the island counts what it has left before the long winter sets in.", director: "Ines Falk", cast: ["Mara Lind", "Tomas Reed"] },
    { id: "tide-1-2", number: 2, name: "Neap" },
    { id: "tide-1-3", number: 3, name: "Spring Tide", still: tidewaterGoneStill },
  ] },
  { id: "tide-2", number: 2, episodes: [{ id: "tide-2-1", number: 1, name: "Ebb" }] },
]);
// Names that try to reorder the page: a right-to-left name, direction overrides and a control character; and two
// seasons with the same number.
addShow("show-mirror", "Mirror", 2020, [
  { id: "mirror-1", number: 1, name: "\u202Eretniw\u0007", episodes: [{ id: "mirror-1-pilot", number: null, name: "\u05E4\u05D9\u05D9\u05DC\u05D5\u05D8\u202E 1", ready: false }] },
  { id: "mirror-1-again", number: 1, episodes: [{ id: "mirror-again-1", number: 1, name: "Again\u2066" }] },
]);
titleDetails.set("film-mirror", film("film-mirror", "Mirror", 2020, [
  ready("mirror-version", 90, 1920, "sdr", [
    track("mirror-a", "audio", "heb", { default: true, commentary: true, title: "\u202Bראשי\u202C" }),
    track("mirror-b", "audio", "heb", { title: "\u05E4\u05E8\u05E9\u05E0\u05D5\u05EA" }),
  ]),
], "\u202Eтuc s’rotcerid"));
// A name made only of controls leaves nothing readable; the return link must still say where it goes.
titleDetails.set("film-nameless", film("film-nameless", "\u0007", 2020, [ready("nameless-film-version", 90, 1920, "sdr", plainTracks)]));
addShow("show-nameless", "\u0007", 2020, [
  { id: "nameless-season", number: 1, episodes: [{ id: "nameless-episode", number: 1 }] },
]);

// What the signed-in person can carry on with, newest first, once the cookie fake-continue is yes; without it the list
// is empty, as for a new profile. An episode stopped within the fake's short film, films, a show's next episode not
// started, and a special of a show already listed, whose length isn't known.
const continueEntries = [
  { episodeId: "harbour-1-2", positionMs: 12_000, lengthMs: 2_520_000 },
  { filmId: "5eb97db7-0e14-4f7e-a883-38f7173f875f", positionMs: 3_120_000, lengthMs: 6_840_000 },
  { episodeId: "atlas-2-1", positionMs: 0, lengthMs: 2_460_000 },
  { episodeId: "harbour-special-1", positionMs: 600_000, lengthMs: null },
  { filmId: "film-rooms", positionMs: 4_000_000, lengthMs: 6_720_000 },
];

function continueEntry(session: string, entry: (typeof continueEntries)[number]): Shaped {
  const place = { positionMs: entry.positionMs, lengthMs: entry.lengthMs };
  if (entry.filmId) {
    const listed = catalog.films.find((film) => film.id === entry.filmId);
    return { film: { ...(listed && listedFor(session, listed)), label: null, widePicture: null }, ...place };
  }
  const details = titleDetails.get(entry.episodeId ?? "") ?? {};
  const episodeFields = ["id", "number", "lastNumber", "name", "ready", "seasonName", "seasonNumber", "seasonSpecials", "showName"];
  const episode = Object.fromEntries(episodeFields.map((name) => [name, details[name]]));
  const listed = catalog.shows.find((show) => show.id === details.showId);
  return { show: { ...(listed && listedFor(session, listed)), widePicture: null }, episode, ...place };
}

// The cookie fake-continue-page makes pages smaller, so the app is seen to ask for every page. With
// fake-continue-endless, every page after the first gives a new cursor, and The Harbour again at a later episode.
// Only the account's first profile has watched anything: every other starts empty, as a new profile does.
function continuing(request: IncomingMessage): typeof continueEntries {
  if (cookies(request).get("fake-continue") !== "yes") return [];
  const session = signedIn(request);
  const kept = session === null ? null : profilesFor(request, session);
  return kept !== null && kept.current !== kept.profiles[0]?.id ? [] : continueEntries;
}

// Where Play with no startMs starts a title on the list when no report has moved it.
function continuePlace(request: IncomingMessage, titleId: string): number | undefined {
  return continuing(request).find((entry) => (entry.episodeId ?? entry.filmId) === titleId)?.positionMs;
}

const watchingChanges = watching({ titleDetails, signedIn, profileOf, refuse, forcedRefusal, readBody });

// The list as reports, marks and removals leave it: a title moves to its reported place, one played to its end goes,
// and a show whose episode was marked moves to its next.
function continuingNow(request: IncomingMessage, session: string): typeof continueEntries {
  const profile = profileOf(request, session);
  return continuing(request)
    .filter((entry) => !finished.has(`${profile} ${entry.episodeId ?? entry.filmId}`))
    .map((entry) => ({ ...entry, positionMs: places.get(`${profile} ${entry.episodeId ?? entry.filmId}`) ?? entry.positionMs }))
    .flatMap((entry) => watchingChanges.moved(profile, entry));
}

function listContinueWatching(request: IncomingMessage, response: ServerResponse, query: URLSearchParams) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const listed = continuingNow(request, session);
  const limitText = query.get("limit") ?? "60";
  if (!/^[1-9]\d*$/.test(limitText) || Number(limitText) > 200) return refuse(response, "invalid-request");
  const limit = Math.min(Number(limitText), cookieNumber(request, "fake-continue-page", 200));
  const from = query.get("from");
  const start = from === null ? 0 : Number(Buffer.from(from, "base64url").toString("utf8"));
  if (!Number.isInteger(start) || start < 0) return refuse(response, "invalid-request");
  const endless = cookies(request).get("fake-continue-endless") === "yes";
  const cursorAfter = (end: number) => Buffer.from(String(end)).toString("base64url");
  if (endless && start > 0) {
    const moved = [{ episodeId: "harbour-2-1", positionMs: 60_000, lengthMs: 2_400_000 }, listed[1]].filter((entry) => entry !== undefined);
    return json(response, 200, { entries: moved.map((entry) => continueEntry(session, entry)), next: cursorAfter(start + limit) });
  }
  if (start >= listed.length && start > 0) return refuse(response, "invalid-request");
  const end = start + limit;
  const more = endless || end < listed.length;
  json(response, 200, { entries: listed.slice(start, end).map((entry) => continueEntry(session, entry)), next: more ? cursorAfter(end) : null });
}

function getTitle(request: IncomingMessage, response: ServerResponse, id: string) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const details = titleDetails.get(id.toLowerCase()) ?? titleDetails.get(id);
  if (!details) return refuse(response, "title-not-found");
  const poster = detailPosters.get(String(details.id));
  const known = { ...details, ...(poster === undefined ? {} : { poster }) } as Shaped & { id: string; name: string; year: number | null };
  json(response, 200, asMatched(session, watchingChanges.seen(profileOf(request, session), known, continuingNow(request, session)) as typeof known));
}

// Play, as the contract describes it: the fake has one film, VP9 and Opus in MP4, which any title that plays sends
// as it is to a device that states it plays them. Tests steer it per browser with cookies: `fake-play` refuses with
// that reason (or with an action no app knows), `fake-film=broken` sends bytes no player decodes,
// `fake-film=late` sends a film whose own clock starts at 2 s, `fake-film=converted` is a film whose sound no browser
// plays, sent converted as an HLS stream to a device that lists hls and refused to any other (`fake-film=separate`: its
// picture and sounds apart; `fake-film=converted-broken`:
// the same, its playlist naming a picture no browser here decodes, and sent again whatever cannotPlay says), `fake-delivery` answers
// with that delivery, `fake-pick=refused` refuses any audio or subtitle pick as track-unavailable, `fake-pick=audio-refused` refuses only an audio pick, `fake-pick=audio-too-slow` and `fake-pick=audio-fails` refuse only an audio pick as too slow to convert or as a failure, and any other value refuses a subtitle pick with that reason and sends no signs unasked, `fake-signs=not-yet` sends signs only to a new Play that names them, `fake-length=0` says a length of 0, `fake-report-every` and `fake-silence` set the answer's times, and
// `fake-stalled-segment` names a converted segment whose first half comes and then nothing more. `fake-how` changes only
// what a converted answer says it did, for How it plays (see convertedHow).
type FilmFile = "film" | "broken" | "late" | "converted" | "converted-broken" | "separate";

interface FakePlayback {
  id: string;
  session: string;
  // A playback keeps the profile it started as, whatever the browser switches to meanwhile.
  profile: string;
  titleId: string;
  versionId: string;
  file: FilmFile;
  startMs: number;
  ended: boolean;
  // Read at Play, as the stream's own requests carry no cookie.
  stalledSegment: string | undefined;
  // A converted playback's active stream. `fake-move-after=N` retires p once it has served N segments, for p1;
  // `fake-move-wait` holds each refusal that long, so a move can land mid-film, and tells of the move only then;
  // `fake-move-forever` retires every stream as soon as it is asked for a segment.
  // A converted playback sent separately plays v, with a sound beside it, and moves to the combined p1. Its picture
  // segments count toward a move, or with `fake-move-on=sound` its sound's.
  stream: "p" | "p1" | "v";
  // The sound a separate playback starts with.
  soundId: string;
  segmentsBeforeMove: number;
  moveWaitMs: number;
  movesForever: boolean;
  movesOnSound: boolean;
  // What getPlaybackDelivery answers, as Play said until a move; a move leaves it as `afterMove` says, re-encoded and,
  // with `fake-move-version=ID`, in that version. `revision` counts the changes, for each report's answer.
  revision: number;
  delivery: Shaped;
  afterMove: Shaped;
  // A converted stream with a subtitle rendition the manifest marks as its default, in this language, so a test can
  // prove one is honored and can tell one stream's rendition from the next one's.
  subtitleLanguage: string | undefined;
  // The subtitle picked on Play, whose cues the stream's playback-scoped link serves outside the stream, as the
  // supported server sends them; `fake-vtt` steers that link's answer: `failed` and `expired` refuse it, `dropped`
  // cuts the connection, `stalled` never answers and `no-link` leaves the link out of the answer.
  pickedSubtitleId: string | undefined;
  // A move brought another subtitle, which the same link then serves: its cues say "Moved" in place of "Chosen".
  subtitleMoved: boolean;
  vttOutcome: string | undefined;
  // `fake-subtitle-links=unselected`: every subtitle carries a link of its own, though it isn't selected, text only for
  // a device that asks for it.
  linksOnUnselected: boolean;
  // `fake-pictures`: the published picture-subtitle set a picked picture track is delivered with.
  pictureSet: string | undefined;
}

const playbacks = new Map<string, FakePlayback>();
// Each profile's place in each title, as reports leave it, which Play with no startMs starts at.
// shortcut: never moved by another playback; enough for one browser's tests.
const places = new Map<string, number>();
// Each profile's titles played to their end, which leave its Continue watching.
const finished = new Set<string>();
const playbackLinks = new Map<string, FakePlayback>();
const filmPath = fileURLToPath(new URL("../films/out/file/film.mp4", import.meta.url));
const latePath = fileURLToPath(new URL("../films/out/file/late.webm", import.meta.url));
const brokenFilm = Buffer.alloc(64 * 1024, 7);
const filmLengthMs = 30_000;
const lateStartMs = 2_000;
const convertedFolder = fileURLToPath(new URL("../films/out/converted/", import.meta.url));
const picturesFolder = fileURLToPath(new URL("../../spec/contract/fixtures/subtitles/bitmap/", import.meta.url));
const pictureSets = ["hd", "sd", "gap", "tv-small-memory"];
// Where the converted stream's position 0 is on the film's own clock: its first key frame after 2 s.
const streamStartMs = 2_000;

function filmFile(request: IncomingMessage): FilmFile {
  const asked = cookies(request).get("fake-film");
  const files: FilmFile[] = ["broken", "late", "converted", "converted-broken", "separate"];
  return files.find((file) => file === asked) ?? "film";
}

function isConverted(file: FilmFile): boolean {
  return file === "converted" || file === "converted-broken" || file === "separate";
}

function filmName(file: FilmFile): string {
  if (isConverted(file)) return "main.m3u8";
  return file === "late" ? "film.webm" : "film.mp4";
}

function filmBytes(file: FilmFile): Buffer {
  if (file === "broken") return brokenFilm;
  return readFileSync(file === "late" ? latePath : filmPath);
}

interface Statement {
  delivery?: unknown;
  file?: { containers?: unknown };
  video?: { codec?: unknown; profiles?: unknown; maxWidth?: unknown; maxHeight?: unknown }[];
  audio?: { codec?: unknown; maxChannels?: unknown }[];
  cannotPlay?: { versionId?: unknown; trackId?: unknown }[];
  subtitles?: { externalText?: unknown; unselectedText?: unknown; externalBitmap?: unknown };
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function playsThePicture(device: Statement): boolean {
  const video = list(device.video) as NonNullable<Statement["video"]>;
  return video.some((entry) => entry.codec === "vp9" && list(entry.profiles).includes("profile-0") && Number(entry.maxWidth) >= 320 && Number(entry.maxHeight) >= 180);
}

function playsOpus(device: Statement): boolean {
  const audio = list(device.audio) as NonNullable<Statement["audio"]>;
  return audio.some((entry) => entry.codec === "opus" && Number(entry.maxChannels) >= 2);
}

// The converted film keeps its picture and sends its sound as stereo Opus, to a device that takes HLS.
function plays(file: FilmFile, device: Statement): boolean {
  if (!playsThePicture(device) || !playsOpus(device)) return false;
  if (isConverted(file)) return list(device.delivery).includes("hls");
  return list(device.file?.containers).includes("mp4");
}

function versionsOf(details: Shaped): Shaped[] {
  return list(details.versions) as Shaped[];
}

function pictureSetOf(request: IncomingMessage): string {
  const asked = cookies(request).get("fake-pictures");
  return pictureSets.find((set) => set === asked) ?? "hd";
}

// The picked picture track as its list of cues, where a set of pictures is served.
function asPictures(deliveries: { trackId: unknown }[], picked: Shaped | undefined, link: string | undefined) {
  if (picked?.image !== true || link === undefined) return deliveries;
  return deliveries.map((entry) => entry.trackId === picked.id ? { trackId: picked.id, delivery: "bitmap-cues", fileOrder: null, reason: null, link } : entry);
}

// A subtitle at its WebVTT link; with no link the entry carries none, as the contract allows.
function webvtt(track: Shaped, link: string | undefined, fileOrder: number | null) {
  return { trackId: track.id, delivery: "webvtt", fileOrder, reason: null, ...(link === undefined ? {} : { link }) };
}

// The link of a subtitle that isn't selected, or none where the playback offers it none.
type OfferedLink = (track: Shaped) => string | undefined;

function subtitleBeside(track: Shaped, picked: Shaped | undefined, subtitleLink: string | undefined, offeredLink: OfferedLink | undefined) {
  if (track === picked) return webvtt(track, subtitleLink, null);
  const link = offeredLink?.(track);
  if (link === undefined) return undefined;
  return track.image === true ? { trackId: track.id, delivery: "bitmap-cues", fileOrder: null, reason: null, link } : webvtt(track, link, null);
}

// With hls the stream's sound is the picked audio track, else the default one, and no other track is sent yet. A
// picked subtitle rides outside the stream, at its playback-scoped WebVTT link.
function streamDeliveries(version: Shaped, kind: "audio" | "subtitle", picked?: Shaped, subtitleLink?: string, offeredLink?: OfferedLink) {
  const tracks = (list(version.tracks) as Shaped[]).filter((track) => track.kind === kind);
  const sound = picked ?? tracks.find((track) => track.default) ?? tracks[0];
  return tracks.map((track) => {
    if (kind === "audio" && track === sound) return { trackId: track.id, delivery: "in-stream", fileOrder: null, reason: null };
    const beside = kind === "subtitle" ? subtitleBeside(track, picked, subtitleLink, offeredLink) : undefined;
    if (beside) return beside;
    return { trackId: track.id, delivery: "unavailable", fileOrder: null, reason: "not-yet" };
  });
}

function language(tag: unknown): string {
  return typeof tag === "string" ? tag.toLowerCase() : "";
}

// As jellyscale has it, with no pick: a sound in the hinted language, the default where that is one, else a track
// marked original in place of the default, unless the default is marked original itself.
function serverSound(version: Shaped, hint: unknown): Shaped | undefined {
  const sounds = (list(version.tracks) as Shaped[]).filter((track) => track.kind === "audio" && !track.beside && !track.commentary && !track.audioDescription);
  const inHint = typeof hint === "string" ? sounds.filter((track) => primaryLanguage(language(track.language)) === primaryLanguage(hint)) : [];
  if (inHint.length > 0) return inHint.some((track) => track.default) ? undefined : inHint[0];
  const originals = sounds.filter((track) => track.original === true);
  return originals.some((track) => track.default) ? undefined : originals[0];
}

function defaultSoundOf(version: Shaped): Shaped | undefined {
  return (list(version.tracks) as Shaped[]).find((track) => track.kind === "audio" && !track.beside && track.default);
}

// A subtitle named on Play is the matching one in the version moved to; one the server chose by itself is chosen anew.
function subtitleAfterMove(version: Shaped, movedTo: Shaped, named: Shaped | undefined): { shown?: Shaped; subtitleWishes?: undefined } | undefined {
  if (named === undefined) return undefined;
  if (movedTo === version) return { shown: named };
  return { shown: (list(movedTo.tracks) as Shaped[]).find((track) => track.kind === "subtitle" && track.language === named.language && track.forced === named.forced) };
}

// A picked subtitle the player cannot be shown from inside the file rides outside it at its WebVTT link, as with
// a stream; every other subtitle is one the player cannot show from the file.
function trackDeliveries(version: Shaped, kind: "audio" | "subtitle", picked?: Shaped, subtitleLink?: string, offeredLink?: OfferedLink) {
  const tracks = (list(version.tracks) as Shaped[]).filter((track) => track.kind === kind);
  return tracks.map((track, index) => {
    if (kind === "audio" && (track.default || index === 0)) return { trackId: track.id, delivery: "in-file", fileOrder: index, reason: null };
    const beside = kind === "subtitle" ? subtitleBeside(track, picked, subtitleLink, offeredLink) : undefined;
    if (beside) return beside;
    const reason = kind === "audio" ? "player-plays-default-audio-only" : "player-cannot-show";
    return { trackId: track.id, delivery: "unavailable", fileOrder: index, reason };
  });
}

// Signs not sent unasked are ones the server has yet to make ready, for a new Play to ask for.
function asNotYet(deliveries: { trackId: unknown }[], signsId: unknown) {
  return deliveries.map((entry) => (signsId !== undefined && entry.trackId === signsId ? { ...entry, reason: "not-yet" } : entry));
}

function cookieNumber(request: IncomingMessage, name: string, fallback: number): number {
  const value = Number(cookies(request).get(name));
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

// The part of a Play that decides the version, the sound and the subtitles.
interface PlayWish extends Wishes {
  versionId?: unknown;
  audioTrackId?: unknown;
  subtitleTrackId?: unknown;
  subtitlesOff?: unknown;
  preferredAudioLanguage?: unknown;
  maxPicture?: unknown;
}

// What a Play with these wishes plays: the tracks it names, then what the profile keeps, then its languages and the
// signs. A kept choice that can't be sent is never refused: the Play goes on as without it, and says so.
function choicesOf(request: IncomingMessage, session: string, details: Shaped, body: PlayWish & { device: Statement }) {
  const ready = versionsOf(details).filter((version) => version.state === "ready");
  const asked = body.versionId === undefined ? undefined : versionsOf(details).find((version) => version.id === body.versionId);
  if (body.versionId !== undefined && !asked) return { refusal: "version-not-found" };
  // A server that sends a version the app named anyway, so a test proves the app stops by itself.
  const named = filmFile(request) === "converted-broken" ? [] : list(body.device.cannotPlay);
  const failed = new Set(named.map((entry) => (entry as { versionId?: unknown }).versionId));
  const candidates = [...(asked?.state === "ready" ? [asked] : []), ...ready].filter((version) => !failed.has(version.id));
  const tracksOf = (version: Shaped, kind: "audio" | "subtitle") => (list(version.tracks) as Shaped[]).filter((listed) => listed.kind === kind);
  // An episode's choice is kept for its show.
  const kept = keptPicks.get(`${profileOf(request, session)}|${String(details.showId ?? details.id)}`) ?? nothingKept;
  const keptSoundIn = (version: Shaped) => matchOf(tracksOf(version, "audio"), trackNamed(kept.audioTrackId));
  // With no version named the server chooses the first that plays here and has the kept sound, else the first that plays.
  const ruledOut = cookies(request).get("fake-cannot-play")?.split("|") ?? [];
  const playable = asked ? [] : candidates.filter((candidate) => !ruledOut.includes(String(candidate.id)));
  const holding = body.audioTrackId === undefined ? playable.find((candidate) => keptSoundIn(candidate) !== undefined) : undefined;
  const version = holding ?? playable[0] ?? candidates[0];
  if (!version) return { refusal: ready.length === 0 ? "not-ready" : "device-cannot-play" };
  // An exact audio pick: the version's default track plays as the film does, any other only converted, with it as the
  // stream's sound. An exact subtitle pick rides the same way; neither is a guess the app made.
  const picked = body.audioTrackId === undefined ? undefined : tracksOf(version, "audio").find((listed) => listed.id === body.audioTrackId);
  if (body.audioTrackId !== undefined && !picked) return { refusal: "track-not-found" };
  const pickRefusal = cookies(request).get("fake-pick");
  const audioOnly = pickRefusal === "audio-refused" || pickRefusal === "audio-too-slow" || pickRefusal === "audio-fails";
  const soundRefusals = new Map([["refused", "track-unavailable"], ["audio-refused", "track-unavailable"], ["audio-too-slow", "machines-too-slow"], ["audio-fails", "failed"]]);
  const soundRefusal = soundRefusals.get(pickRefusal ?? "");
  if (picked && soundRefusal) return { refusal: soundRefusal };
  const keptSound = picked ? undefined : keptSoundIn(version);
  // With no pick the server converts the sound it prefers to the default; a pick converts that track. A preferred sound
  // it can't send now is left for the default, never refused.
  const preferred = pickRefusal === "audio-too-slow" ? undefined : serverSound(version, body.preferredAudioLanguage);
  const heard = picked ?? (soundRefusal ? undefined : keptSound) ?? preferred;
  const source = heard ?? defaultSoundOf(version);
  // As the contract has it, a picture track comes as cues only to a device that says it draws them, and a device that
  // says anything of subtitles from beside the film takes only what it names.
  const beside = body.device.subtitles;
  const draws = list(beside?.externalBitmap).includes("bitmap-cues-png");
  const takes = (subtitle: Shaped) =>
    (subtitle.image !== true || draws) && (subtitle.text !== true || beside === undefined || list(beside.externalText).includes("webvtt"));
  const explicitSubtitle = body.subtitleTrackId === undefined ? undefined : tracksOf(version, "subtitle").find((listed) => listed.id === body.subtitleTrackId);
  if (body.subtitleTrackId !== undefined && !explicitSubtitle) return { refusal: "track-not-found" };
  const subtitlesRefused = pickRefusal !== undefined && pickRefusal !== "" && !audioOnly;
  if (explicitSubtitle && subtitlesRefused) return { refusal: pickRefusal === "refused" ? "track-unavailable" : pickRefusal };
  if (explicitSubtitle && !takes(explicitSubtitle)) return { refusal: "track-unavailable" };
  const subtitlesLeft = body.subtitleTrackId === undefined && body.subtitlesOff !== true;
  const keptSubtitle = subtitlesLeft ? matchOf(tracksOf(version, "subtitle"), trackNamed(kept.subtitleTrackId)) : undefined;
  const sentSubtitle = keptSubtitle && !subtitlesRefused && takes(keptSubtitle) ? keptSubtitle : undefined;
  const isKeptOff = subtitlesLeft && kept.subtitlesOff;
  // Signs the server would refuse when named are not sent unasked either; `fake-signs=not-yet` has them ready only then.
  const signsReady = cookies(request).get("fake-signs") !== "not-yet" && (pickRefusal === undefined || audioOnly);
  const settled = explicitSubtitle ?? sentSubtitle;
  const wish = (of: Shaped, sound: Shaped | undefined) => {
    if (settled || isKeptOff || !subtitlesLeft) return { shown: settled, subtitleWishes: undefined };
    return wishedSubtitle(list(of.tracks) as Shaped[], sound, body, { pictures: draws, signsReady });
  };
  const { shown: pickedSubtitle, subtitleWishes } = wish(version, source);
  const said = (match: Shaped | undefined, isSent: boolean) => {
    if (match === undefined) return "no-match";
    return isSent ? "used" : "not-delivered";
  };
  const soundSaid = picked || kept.audioTrackId === null ? {} : {
    audio: said(keptSound, soundRefusal === undefined),
    ...(keptSound && soundRefusal ? { audioTrackId: keptSound.id } : {}),
  };
  const subtitleSaid = !subtitlesLeft || kept.subtitleTrackId === null ? {} : {
    subtitles: said(keptSubtitle, sentSubtitle !== undefined),
    ...(keptSubtitle && !sentSubtitle ? { subtitleTrackId: keptSubtitle.id } : {}),
  };
  const keptSaid = { ...soundSaid, ...subtitleSaid, ...(isKeptOff ? { subtitles: "used" } : {}) };
  const keptChoice = Object.keys(keptSaid).length === 0 ? undefined : keptSaid;
  return { ready, asked, version, picked, heard, source, beside, draws, settled, pickedSubtitle, subtitleWishes, wish, keptChoice };
}

async function startPlayback(request: IncomingMessage, response: ServerResponse) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const body = await readBody(request) as PlayWish & { titleId?: unknown; startMs?: unknown; device?: Statement } | null;
  if (!body || typeof body.titleId !== "string" || typeof body.device !== "object" || body.device === null) return refuse(response, "invalid-request");
  if (body.startMs !== undefined && (!Number.isInteger(body.startMs) || Number(body.startMs) < 0)) return refuse(response, "invalid-request");
  const outcome = cookies(request).get("fake-play");
  if (outcome === "unknown-action") return json(response, 422, { service: "jellyscale", reason: "failed", action: "made-up-action" });
  if (outcome === "unknown-reason") return json(response, 422, { service: "jellyscale", reason: "made-up-reason", action: "choose-another" });
  if (outcome === "unknown-both") return json(response, 422, { service: "jellyscale", reason: "made-up-reason", action: "made-up-action" });
  if (outcome === "extra-field") return json(response, 500, { service: "jellyscale", reason: "failed", action: "retry", newField: { anything: 1 }, anotherNewField: null });
  if (outcome) return refuse(response, outcome);
  // The `fake-limit` cookie can fit nothing of the film within a size limit, and says the film plays without one.
  if (body.maxPicture !== undefined && cookies(request).has("fake-limit")) {
    return json(response, 422, { service: "jellyscale", reason: "picture-limit-not-met", action: "choose-another", playsWithout: ["maxPicture"] });
  }
  const details = titleDetails.get(body.titleId.toLowerCase()) ?? titleDetails.get(body.titleId);
  if (!details) return refuse(response, "title-not-found");
  if (details.kind !== "film" && details.kind !== "episode") return refuse(response, "invalid-request");
  const choice = choicesOf(request, session, details, { ...body, device: body.device });
  if ("refusal" in choice) return refuse(response, String(choice.refusal));
  const { ready, asked, version, picked, heard, source, beside, draws, settled, pickedSubtitle, subtitleWishes, wish, keptChoice } = choice;
  const pictureSet = draws ? pictureSetOf(request) : undefined;
  const file = heard && !heard.default && filmFile(request) !== "separate" ? "converted" : filmFile(request);
  const separate = file === "separate";
  const selected = separate ? (heard ?? source) : heard;
  if (!plays(file, body.device)) return refuse(response, picked ? "track-unavailable" : "device-cannot-play");
  const fileStartMs = file === "late" ? lateStartMs : 0;
  // Before the file's own start is taken as its start, past its end as its end, as the contract says.
  const from = typeof body.startMs === "number"
    ? body.startMs
    : places.get(`${profileOf(request, session)} ${String(details.id)}`) ?? continuePlace(request, String(details.id)) ?? fileStartMs;
  const startMs = Math.max(fileStartMs, Math.min(from, fileStartMs + filmLengthMs));
  const playback: FakePlayback = {
    id: randomUUID(),
    session,
    profile: profileOf(request, session),
    titleId: String(details.id),
    versionId: String(version.id),
    file,
    startMs,
    ended: false,
    stalledSegment: cookies(request).get("fake-stalled-segment"),
    stream: separate ? "v" : "p",
    soundId: String(selected?.id ?? ""),
    segmentsBeforeMove: Number(cookies(request).get("fake-move-after") || Infinity),
    moveWaitMs: cookieNumber(request, "fake-move-wait", 0),
    movesForever: cookies(request).has("fake-move-forever"),
    movesOnSound: cookies(request).get("fake-move-on") === "sound",
    revision: 0,
    delivery: {},
    afterMove: {},
    subtitleLanguage: subtitleLanguage(cookies(request).get("fake-subs")),
    pickedSubtitleId: pickedSubtitle ? String(pickedSubtitle.id) : undefined,
    subtitleMoved: false,
    vttOutcome: cookies(request).get("fake-vtt"),
    linksOnUnselected: cookies(request).get("fake-subtitle-links") === "unselected",
    pictureSet,
  };
  const secret = random();
  playbacks.set(playback.id, playback);
  playbackLinks.set(secret, playback);
  // `fake-vtt=no-link`: the picked subtitle is named, as WebVTT, with no link to ask for.
  const subtitleLink = playback.vttOutcome === "no-link" ? undefined : `/api/stream/v1/playbacks/${secret}/subtitles/selected.vtt`;
  const offeredLink = (track: Shaped) => {
    const own = `/api/stream/v1/playbacks/${secret}/subtitles/${String(track.id)}`;
    if (!playback.linksOnUnselected) return undefined;
    if (track.image === true) return draws ? `${own}/bitmap/manifest.json` : undefined;
    return track.text === true && beside?.unselectedText === true ? `${own}/text.vtt` : undefined;
  };
  const pictureLink = pictureSet === undefined ? undefined : `/api/stream/v1/playbacks/${secret}/subtitles/${String(pickedSubtitle?.id)}/bitmap/manifest.json`;
  const picture = { sent: "as-it-is", codec: "vp9", width: 320, height: 180, hdr: "sdr", shown: "sdr" };
  const common = {
    id: playback.id,
    titleId: details.id,
    versionId: version.id,
    renditionId: "rendition-1",
    chosen: asked && asked !== version ? { asked: asked.id, because: "device-cannot-play" } : null,
    link: `/api/stream/v1/playbacks/${secret}/${filmName(file)}`,
    lengthMs: cookies(request).get("fake-length") === "0" ? 0 : filmLengthMs,
    fileStartMs,
    startMs,
    reportEveryMs: cookieNumber(request, "fake-report-every", 10_000),
    endsAfterSilenceMs: cookieNumber(request, "fake-silence", 120_000),
    ...(selected ? { selectedAudioTrackId: selected.id } : {}),
    ...(pickedSubtitle ? { selectedSubtitleTrackId: pickedSubtitle.id } : {}),
    ...(subtitleWishes ? { subtitleWishes } : {}),
    ...(keptChoice ? { keptChoice } : {}),
  };
  if (isConverted(file)) {
    const how = convertedHow(cookies(request).get("fake-how"), picture, source);
    const movedTo = ready.find((candidate) => candidate.id === cookies(request).get("fake-move-version")) ?? version;
    const movedSound = movedTo === version ? heard : serverSound(movedTo, body.preferredAudioLanguage);
    const moved = subtitleAfterMove(version, movedTo, settled) ?? wish(movedTo, movedSound ?? defaultSoundOf(movedTo));
    const subtitleNow = (shown?: Shaped, wishes?: unknown) => ({ selectedSubtitleTrackId: shown?.id ?? null, ...(wishes ? { subtitleWishes: wishes } : {}) });
    const sent = (of: Shaped, picked?: Shaped) => streamDeliveries(of, "audio", picked).find((track) => track.delivery === "in-stream")?.trackId ?? null;
    playback.delivery = { versionId: version.id, selectedAudioTrackId: separate ? playback.soundId : sent(version, heard), ...subtitleNow(pickedSubtitle, subtitleWishes), how };
    playback.afterMove = { versionId: movedTo.id, selectedAudioTrackId: sent(movedTo, movedSound), ...subtitleNow(moved.shown, moved.subtitleWishes), how: convertedHow("picture-and-sound", picture, source) };
    return json(response, 201, {
      ...common,
      delivery: cookies(request).get("fake-delivery") ?? "hls",
      mimeType: "application/vnd.apple.mpegurl",
      streamStartMs,
      how,
      audio: separate ? separateDeliveries(list(version.tracks) as Shaped[]) : streamDeliveries(version, "audio", heard),
      subtitles: asPictures(streamDeliveries(version, "subtitle", pickedSubtitle, subtitleLink, offeredLink), pickedSubtitle, pictureLink),
    });
  }
  json(response, 201, {
    ...common,
    delivery: cookies(request).get("fake-delivery") ?? "file",
    mimeType: file === "late" ? "video/webm" : "video/mp4",
    how: { as: "as-it-is", picture, sound: { sent: "as-it-is" }, why: [] },
    audio: trackDeliveries(version, "audio"),
    subtitles: asPictures(asNotYet(trackDeliveries(version, "subtitle", pickedSubtitle, subtitleLink, offeredLink), subtitleWishes?.signsTrackId), pickedSubtitle, pictureLink),
  });
}

// What a converted answer says the server did. By default it keeps the picture and converts the sound; AAC, which every
// browser plays, keeps its format and only loses channels, as jellyscale converts it. `fake-how=picture-and-sound` says
// instead that it converts the film's 4K HDR10 picture to standard range and its sound to 5.1, as the How it plays
// design draws it; `fake-how=future` answers with values and a reason no release knows yet. Either way the same small
// stream plays: only the words change.
function convertedHow(told: string | undefined, picture: Shaped, source: Shaped | undefined): Shaped {
  const filmSound = { filmCodec: source?.codec ?? "dts", filmChannels: source?.channels ?? 6 };
  if (told === "picture-and-sound") {
    return {
      as: "converted",
      picture: { sent: "re-encoded", codec: "h264", width: 3840, height: 2160, filmCodec: "hevc", filmWidth: 3840, filmHeight: 2160, hdr: "hdr10", shown: "sdr" },
      sound: { sent: "converted", codec: "eac3", channels: 6, ...filmSound },
      why: ["picture-not-played", "range-not-played", "standard-range", "sound-not-played", "fewer-channels"],
    };
  }
  if (told === "future") {
    return {
      as: "rebuilt",
      picture: { ...picture, sent: "rebuilt", shown: "hdr-to-come" },
      sound: { sent: "rebuilt" },
      why: ["reason-to-come", "container-not-played"],
    };
  }
  return {
    as: "converted",
    picture,
    sound: { sent: "converted", codec: source?.codec === "aac" ? "aac" : "opus", channels: 2, ...filmSound },
    why: ["container-not-played", "sound-not-played", "fewer-channels"],
  };
}

function ownPlayback(request: IncomingMessage, id: string): FakePlayback | undefined {
  const playback = playbacks.get(id.toLowerCase());
  return playback && playback.session === signedIn(request) ? playback : undefined;
}

async function reportPlayback(request: IncomingMessage, response: ServerResponse, id: string) {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { positionMs?: unknown; paused?: unknown } | null;
  if (!body || !Number.isInteger(body.positionMs) || Number(body.positionMs) < 0) return refuse(response, "invalid-request");
  if (typeof body.paused !== "boolean") return refuse(response, "invalid-request");
  const playback = ownPlayback(request, id);
  if (!playback || playback.ended) return refuse(response, "playback-ended");
  // The cookie fake-report-wait holds each report that long before it lands, as a slow server's would.
  await new Promise((resolve) => setTimeout(resolve, cookieNumber(request, "fake-report-wait", 0)));
  // The cookie fake-report-refusal refuses each report with that reason, as the server does once a conversion stops.
  const refusal = cookies(request).get("fake-report-refusal");
  if (refusal) return refuse(response, refusal);
  // In the last 5 % the title is played, and its place goes back to the beginning.
  const key = `${playback.profile} ${playback.titleId}`;
  const played = Number(body.positionMs) >= filmLengthMs * 0.95;
  if (played) places.delete(key);
  else places.set(key, Number(body.positionMs));
  if (played) finished.add(key);
  else finished.delete(key);
  // The cookie fake-ends-soon (percent-encoded) is the value of the header that forecasts a stop, whatever it says.
  const forecast = cookies(request).get("fake-ends-soon");
  const headers: Record<string, string> = { ...noStore };
  if (forecast !== undefined) headers["Jellyscale-Ends-Soon"] = decodeURIComponent(forecast);
  if (playback.revision > 0) headers["Jellyscale-Delivery-Revision"] = String(playback.revision);
  response.writeHead(204, headers);
  response.end();
}

function playbackDelivery(request: IncomingMessage, response: ServerResponse, id: string) {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  const playback = ownPlayback(request, id);
  if (!playback || playback.ended) return refuse(response, "playback-ended");
  json(response, 200, { revision: playback.revision, ...playback.delivery });
}

function endPlayback(request: IncomingMessage, response: ServerResponse, id: string) {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  const playback = ownPlayback(request, id);
  if (playback) playback.ended = true;
  response.writeHead(204, noStore);
  response.end();
}

const mediaHeaders = { "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };

// The multivariant playlist: one stream, p, and where to start when the playback starts after the stream's start.
// A playback with a subtitle rendition carries one subtitle, marked as the stream's default as a server's may be.
function sendPlaylist(response: ServerResponse, playback: FakePlayback) {
  const offset = (playback.startMs - streamStartMs) / 1000;
  if (playback.stream === "v") {
    response.writeHead(200, { ...mediaHeaders, "Content-Type": "application/vnd.apple.mpegurl" });
    return void response.end(separatePlaylist(tracksOf(playback), playback.soundId, offset));
  }
  // Dolby Vision profile 5, which neither browser decodes.
  const codecs = playback.file === "converted-broken" ? "dvh1.05.06,opus" : "vp09.00.10.08,opus";
  const subtitle = playback.subtitleLanguage === undefined
    ? undefined
    : `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subs",NAME="${playback.subtitleLanguage}",LANGUAGE="${playback.subtitleLanguage}",DEFAULT=YES,AUTOSELECT=YES,URI="subs/cues.m3u8"`;
  const lines = [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    ...(offset > 0 ? [`#EXT-X-START:TIME-OFFSET=${offset.toFixed(3)}`] : []),
    ...(subtitle === undefined ? [] : [subtitle]),
    `#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=320x180,FRAME-RATE=24.000,CODECS="${codecs}"${subtitle === undefined ? "" : ',SUBTITLES="subs"'}`,
    `${playback.stream}/index.m3u8`,
    "",
  ];
  response.writeHead(200, { ...mediaHeaders, "Content-Type": "application/vnd.apple.mpegurl" });
  response.end(lines.join("\n"));
}

// The converted stream's one subtitle rendition: its playlist and its cues.
const subtitleCues = [
  "WEBVTT",
  "",
  "00:00:00.000 --> 00:00:04.000",
  "Subtitle 1",
  "",
  "00:00:04.000 --> 00:00:08.000",
  "Subtitle 2",
  "",
].join("\n");

// The picked subtitle's cues at the file's own times, on the version's clock: on a stream the first cue ends where
// the stream starts, so it is never shown there, and the rest follow the film, not the place it starts or seeks to.
const pickedCues = [
  "WEBVTT",
  "",
  "00:00:00.000 --> 00:00:02.000",
  "Chosen subtitle zero",
  "",
  "00:00:02.000 --> 00:00:06.000",
  "Chosen subtitle one",
  "",
  "00:00:06.000 --> 00:00:10.000",
  "Chosen subtitle two",
  "",
  "00:00:10.000 --> 00:00:14.000",
  "Chosen subtitle three",
  "",
].join("\n");

function sendPickedSubtitle(response: ServerResponse, secret: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended) return refuse(response, "playback-ended");
  if (playback.pickedSubtitleId === undefined) return refuse(response, "not-offered");
  if (playback.vttOutcome === "expired") return refuse(response, "playback-ended");
  if (playback.vttOutcome === "failed") return refuse(response, "failed");
  if (playback.vttOutcome === "dropped") return void response.destroy();
  if (playback.vttOutcome === "stalled") return;
  response.writeHead(200, { ...mediaHeaders, "Content-Type": "text/vtt; charset=utf-8" });
  response.end(playback.subtitleMoved ? pickedCues.replaceAll("Chosen", "Moved") : pickedCues);
}

// Text that isn't selected, whose cues say which track they are of.
function sendOfferedSubtitle(response: ServerResponse, secret: string, trackId: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended) return refuse(response, "playback-ended");
  if (!playback.linksOnUnselected) return refuse(response, "not-offered");
  if (!tracksOf(playback).some((track) => track.id === trackId && track.text === true)) return refuse(response, "track-not-found");
  response.writeHead(200, { ...mediaHeaders, "Content-Type": "text/vtt; charset=utf-8" });
  response.end(pickedCues.replaceAll("Chosen", trackId));
}

function sendPictures(response: ServerResponse, secret: string, name: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended || playback.pictureSet === undefined) return refuse(response, "playback-ended");
  const path = join(picturesFolder, playback.pictureSet, name);
  if (!existsSync(path)) return refuse(response, "not-offered");
  const type = name.endsWith(".json") ? "application/json" : "application/octet-stream";
  response.writeHead(200, { ...mediaHeaders, "Content-Type": type });
  response.end(readFileSync(path));
}

function sendSubtitle(response: ServerResponse, secret: string, name: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended || playback.subtitleLanguage === undefined) return refuse(response, "playback-ended");
  if (name === "cues.vtt") {
    response.writeHead(200, { ...mediaHeaders, "Content-Type": "text/vtt; charset=utf-8" });
    return void response.end(subtitleCues);
  }
  const lines = ["#EXTM3U", "#EXT-X-VERSION:3", "#EXT-X-TARGETDURATION:8", "#EXTINF:8.0,", "cues.vtt", "#EXT-X-ENDLIST", ""];
  response.writeHead(200, { ...mediaHeaders, "Content-Type": "application/vnd.apple.mpegurl" });
  response.end(lines.join("\n"));
}

function tracksOf(playback: FakePlayback): Shaped[] {
  const versions = versionsOf(titleDetails.get(playback.titleId) ?? {});
  return list(versions.find((version) => version.id === playback.versionId)?.tracks) as Shaped[];
}

// A retired stream's playlist, init segment and segments answer that it moved.
function retired(playback: FakePlayback, stream: string, name: string): boolean {
  const separate = playback.stream === "v";
  if (separate ? !isSeparatePart(stream) : stream !== playback.stream) return true;
  if (!/^\d+\.mp4$/.test(name)) return false;
  if (playback.movesForever) return true;
  const counted = playback.movesOnSound ? /^a\d$/.test(stream) : stream === "p" || stream === "v";
  if (!counted) return false;
  if (playback.segmentsBeforeMove > 0) {
    playback.segmentsBeforeMove -= 1;
    return false;
  }
  playback.stream = "p1";
  setTimeout(() => tellOfMove(playback), playback.moveWaitMs);
  return true;
}

function tellOfMove(playback: FakePlayback) {
  playback.revision += 1;
  playback.subtitleMoved = playback.delivery.selectedSubtitleTrackId !== playback.afterMove.selectedSubtitleTrackId;
  playback.pickedSubtitleId = playback.afterMove.selectedSubtitleTrackId === null ? undefined : String(playback.afterMove.selectedSubtitleTrackId);
  playback.delivery = playback.afterMove;
}

// The converted stream's media playlist and segments, as jellyscale names them. The link is the permission.
function sendStream(response: ServerResponse, secret: string, stream: string, name: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended || !isConverted(playback.file)) return refuse(response, "playback-ended");
  if (name !== "index.m3u8" && !/^(init|\d+)\.mp4$/.test(name)) return refuse(response, "not-offered");
  if (retired(playback, stream, name)) return void setTimeout(() => refuse(response, "stream-moved"), playback.moveWaitMs);
  const path = join(convertedFolder, stream, name);
  if (!existsSync(path)) return refuse(response, "not-offered");
  const type = name === "index.m3u8" ? "application/vnd.apple.mpegurl" : "video/mp4";
  const bytes = readFileSync(path);
  response.writeHead(200, { ...mediaHeaders, "Content-Type": type, "Content-Length": bytes.length });
  if (name === playback.stalledSegment) return void response.write(bytes.subarray(0, bytes.length / 2));
  response.end(bytes);
}

// The link is the permission: no cookie or key is read. Ranges as RFC 9110 says, one at a time.
function sendFilm(request: IncomingMessage, response: ServerResponse, secret: string, name: string) {
  const playback = playbackLinks.get(secret);
  if (!playback || playback.ended || name !== filmName(playback.file)) return refuse(response, "playback-ended");
  if (isConverted(playback.file)) return sendPlaylist(response, playback);
  const film = filmBytes(playback.file);
  const type = playback.file === "late" ? "video/webm" : "video/mp4";
  const headers = { "Accept-Ranges": "bytes", "Content-Type": type, "Cache-Control": "private, no-store", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff" };
  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.range ?? "");
  if (!range) {
    response.writeHead(200, { ...headers, "Content-Length": film.length });
    return response.end(request.method === "HEAD" ? undefined : film);
  }
  const first = range[1] === "" ? Math.max(0, film.length - Number(range[2])) : Number(range[1]);
  const last = range[1] === "" || range[2] === "" ? film.length - 1 : Math.min(Number(range[2]), film.length - 1);
  if (first >= film.length || first > last) return refuse(response, "invalid-range", { "Content-Range": `bytes */${film.length}` });
  const part = film.subarray(first, last + 1);
  response.writeHead(206, { ...headers, "Content-Length": part.length, "Content-Range": `bytes ${first}-${last}/${film.length}` });
  response.end(request.method === "HEAD" ? undefined : part);
}

async function playbackRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  const route = `${request.method} ${address.pathname}`;
  if (route === "POST /api/v1/playbacks") {
    await startPlayback(request, response);
    return true;
  }
  const reports = /^\/api\/v1\/playbacks\/([^/]+)\/reports$/.exec(address.pathname);
  if (request.method === "POST" && reports?.[1]) {
    await reportPlayback(request, response, decodeURIComponent(reports[1]));
    return true;
  }
  const delivery = /^\/api\/v1\/playbacks\/([^/]+)\/delivery$/.exec(address.pathname);
  if (request.method === "GET" && delivery?.[1]) {
    playbackDelivery(request, response, decodeURIComponent(delivery[1]));
    return true;
  }
  const one = /^\/api\/v1\/playbacks\/([^/]+)$/.exec(address.pathname);
  if (request.method === "DELETE" && one?.[1]) {
    endPlayback(request, response, decodeURIComponent(one[1]));
    return true;
  }
  const stream = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/([^/]+)$/.exec(address.pathname);
  if ((request.method === "GET" || request.method === "HEAD") && stream?.[1] && stream[2]) {
    sendFilm(request, response, stream[1], stream[2]);
    return true;
  }
  const part = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/(p1?|v|a\d)\/([^/]+)$/.exec(address.pathname);
  if (request.method === "GET" && part?.[1] && part[2] && part[3]) {
    sendStream(response, part[1], part[2], part[3]);
    return true;
  }
  const picked = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/subtitles\/selected\.vtt$/.exec(address.pathname);
  if (request.method === "GET" && picked?.[1]) {
    sendPickedSubtitle(response, picked[1]);
    return true;
  }
  const offered = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/subtitles\/([^/]+)\/text\.vtt$/.exec(address.pathname);
  if (request.method === "GET" && offered?.[1] && offered[2]) {
    sendOfferedSubtitle(response, offered[1], offered[2]);
    return true;
  }
  const pictures = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/subtitles\/[^/]+\/bitmap\/(manifest\.json|windows\/\d+\.pack)$/.exec(address.pathname);
  if (request.method === "GET" && pictures?.[1] && pictures[2]) {
    sendPictures(response, pictures[1], pictures[2]);
    return true;
  }
  const subtitle = /^\/api\/stream\/v1\/playbacks\/([A-Za-z0-9_-]{43})\/subs\/([^/]+)$/.exec(address.pathname);
  if (request.method === "GET" && subtitle?.[1] && subtitle[2]) {
    sendSubtitle(response, subtitle[1], subtitle[2]);
    return true;
  }
  // For tests: the server ends a session's playbacks, as when they fall silent.
  if (route === "POST /fake/end-playbacks") {
    const session = address.searchParams.get("session");
    playbacks.forEach((playback) => {
      if (playback.session === session) playback.ended = true;
    });
    json(response, 200, {});
    return true;
  }
  return false;
}


// TV sign-in, as the contract describes approving one from a browser. Tests make a waiting TV with `/fake/tv`,
// steer the proof trip per browser with a `fake-proof` cookie (a refusal reason), a lookup with `fake-find` (a refusal
// reason), and Approve with `fake-approve` (a refusal reason, or `no-answer`), and read what became of a code from
// `/fake/tv/state`.
interface WaitingTv {
  code: string;
  app: string;
  name: string | null;
  expiresAt: number;
  approvedBy: string | null;
}

const tvs = new Map<string, WaitingTv>();
const tvLetters = "BCDFGHJKLMNPQRSTVWXZ";
const tvLife = 10 * 60_000;
const proofLife = 5 * 60_000;

function tvCodeOf(typed: string): string | null {
  const letters = typed.replace(/[\s-]/g, "").toUpperCase();
  if (letters.length !== 8 || [...letters].some((letter) => !tvLetters.includes(letter))) return null;
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

function newTvCode(): string {
  const letters = Array.from(randomBytes(8), (byte) => tvLetters[byte % tvLetters.length]).join("");
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}

function waitingTv(typed: string): WaitingTv | null {
  const code = tvCodeOf(typed);
  const tv = code === null ? undefined : tvs.get(code);
  if (!tv || tv.approvedBy !== null || Date.now() > tv.expiresAt) return null;
  return tv;
}

function startProof(request: IncomingMessage, response: ServerResponse, trip: { challenge: string; state: string; returnTo: string; approve: string }) {
  if (tvCodeOf(trip.approve) === null) return redirect(response, "/?reason=invalid-request&action=update-app");
  const refused = cookies(request).get("fake-proof");
  if (refused) {
    const action = reasons[refused]?.action ?? "retry";
    return redirect(response, `${trip.returnTo}#state=${trip.state}&reason=${refused}&action=${action}`);
  }
  const id = random();
  const pending: Pending = {
    ...trip, code: null, codeAt: Date.now(), used: false, approve: tvCodeOf(trip.approve), proof: newProof(request), proveFor: false, proofUsed: false,
  };
  pendings.set(id, pending);
  const cookie = `${pendingCookie}=${id}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`;
  redirect(response, `${trip.returnTo}#state=${trip.state}&proof=${pending.proof}`, { "Set-Cookie": cookie });
}

function findTvApproval(request: IncomingMessage, response: ServerResponse, typed: string) {
  if (!signedIn(request)) return refuse(response, "not-signed-in");
  const forced = cookies(request).get("fake-find");
  if (forced) return refuse(response, forced, forced === "too-many-codes" ? { "Retry-After": "420" } : {});
  const tv = waitingTv(typed);
  if (!tv) return refuse(response, "code-ended");
  json(response, 200, { app: tv.app, code: tv.code, expiresAt: new Date(tv.expiresAt).toISOString(), name: tv.name });
}

async function approveTvSignIn(request: IncomingMessage, response: ServerResponse, typed: string) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const body = await readBody(request) as { proof?: unknown } | null;
  if (!body) return refuse(response, "invalid-request");
  const code = tvCodeOf(typed);
  if (code === null) return refuse(response, "code-ended");
  const pending = pendings.get(cookies(request).get(pendingCookie) ?? "");
  const key = request.headers["jellyscale-page-key"];
  const matches = pending && !pending.proofUsed && pending.proof !== null && pending.proof === body.proof && pending.approve === code
    && Date.now() - pending.codeAt < proofLife && typeof key === "string" && challengeOf(key) === pending.challenge;
  if (!matches) return refuse(response, "sign-in-ended");
  const forced = cookies(request).get("fake-approve");
  // The proof is used up whatever Approve then answers, except a refusal that comes before it is looked at.
  if (forced !== "too-many-codes") pending.proofUsed = true;
  // No answer from the server: a proxy in front of it answers for it.
  if (forced === "no-answer") {
    response.writeHead(502, { "Content-Type": "text/plain" });
    return void response.end("Bad gateway");
  }
  if (forced) return refuse(response, forced);
  const tv = waitingTv(code);
  if (!tv) return refuse(response, "code-ended");
  tv.approvedBy = session;
  response.writeHead(204, noStore);
  response.end();
}

async function tvRoutes(request: IncomingMessage, response: ServerResponse, address: URL): Promise<boolean> {
  const approval = /^\/api\/v1\/tv-approvals\/([^/]+)$/.exec(address.pathname);
  if (approval?.[1] && request.method === "GET") {
    findTvApproval(request, response, decodeURIComponent(approval[1]));
    return true;
  }
  if (approval?.[1] && request.method === "POST") {
    await approveTvSignIn(request, response, decodeURIComponent(approval[1]));
    return true;
  }
  if (`${request.method} ${address.pathname}` === "POST /fake/tv") {
    const name = address.searchParams.get("name");
    const tv: WaitingTv = { code: newTvCode(), app: address.searchParams.get("app") ?? "android-tv", name, expiresAt: Date.now() + tvLife, approvedBy: null };
    if (address.searchParams.get("ended") === "true") tv.expiresAt = Date.now() - 1;
    tvs.set(tv.code, tv);
    json(response, 200, { code: tv.code });
    return true;
  }
  if (`${request.method} ${address.pathname}` === "POST /fake/tv/end") {
    const tv = tvs.get(address.searchParams.get("code") ?? "");
    if (tv) tv.expiresAt = Date.now() - 1;
    json(response, 200, {});
    return true;
  }
  if (`${request.method} ${address.pathname}` === "GET /fake/tv/state") {
    const tv = tvs.get(address.searchParams.get("code") ?? "");
    json(response, 200, { approvedBy: tv?.approvedBy ?? null });
    return true;
  }
  return false;
}

function listDevicesHandler(request: IncomingMessage, response: ServerResponse) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  json(response, 200, { devices: devicesFor(session) });
}

function signOutDeviceHandler(request: IncomingMessage, response: ServerResponse, id: string) {
  const session = signedIn(request);
  if (!session) return refuse(response, "not-signed-in");
  const forced = cookies(request).get("fake-signout-device");
  if (forced === "no-answer") {
    response.writeHead(502, { "Content-Type": "text/plain" });
    return void response.end("Bad gateway");
  }
  if (forced) return refuse(response, forced);
  const devices = devicesFor(session);
  const index = devices.findIndex((device) => device.id.toLowerCase() === id.toLowerCase());
  if (index < 0) return refuse(response, "device-not-found");
  devices.splice(index, 1);
  response.writeHead(204, noStore);
  response.end();
}

// The page a TV names is the app itself, as whatever serves Octave Web must answer it.
function serveFile(response: ServerResponse, pathname: string) {
  const page = pathname === "/" || pathname === "/tv";
  const relative = page ? "index.html" : normalize(decodeURIComponent(pathname)).replace(/^[/\\]+/, "");
  if (relative.startsWith("..")) return refuse(response, "unknown-address");
  try {
    const file = readFileSync(join(root, relative));
    response.writeHead(200, {
      "Content-Type": types[extname(relative)] ?? "application/octet-stream",
      "Content-Security-Policy": contentSecurityPolicy,
      "Referrer-Policy": "no-referrer",
    });
    response.end(file);
  } catch {
    refuse(response, "unknown-address");
  }
}

const correctMatch = matchRoutes({ signedIn, cookies, json, refuse, forcedRefusal, readBody, picture: (response, file) => sendPicture(response, file, "no-store") });

async function handle(request: IncomingMessage, response: ServerResponse) {
  const address = new URL(request.url ?? "/", origin);
  const route = `${request.method} ${address.pathname}`;
  const query = address.searchParams;
  switch (route) {
    case "GET /api":
      return identity(response);
    case "GET /api/v1/sign-in/web":
      return startWebSignIn(request, response, query);
    case "POST /api/v1/sign-in/web":
      return finishWebSignIn(request, response);
    case "GET /api/v1/me": {
      const accountName = cookies(request).get("fake-account-name");
      const isOperator = cookies(request).get("fake-operator") === "yes";
      const me = accountName === undefined ? { isOperator } : { isOperator, accountName: decodeURIComponent(accountName) };
      return signedIn(request) ? json(response, 200, me) : refuse(response, "not-signed-in");
    }
    case "GET /api/v1/films":
      return listTitles(request, response, "films", query);
    case "GET /api/v1/films/filters":
      return listFilters(request, response, "films");
    case "GET /api/v1/shows/filters":
      return listFilters(request, response, "shows");
    case "GET /api/v1/shows":
      return listTitles(request, response, "shows", query);
    case "GET /api/v1/films/letters":
      return listLetters(request, response, "films", query);
    case "GET /api/v1/shows/letters":
      return listLetters(request, response, "shows", query);
    case "GET /api/v1/search":
      return searchTitles(request, response, query);
    case "GET /api/v1/continue-watching":
      return listContinueWatching(request, response, query);
    case "POST /api/v1/unconverted-pictures":
      return unconvertedPictures(request, response);
    case "POST /api/v1/sign-out": {
      const session = signedIn(request);
      if (!session) return refuse(response, "not-signed-in");
      sessions.delete(session);
      response.writeHead(204, { ...noStore, "Set-Cookie": `${sessionCookie}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0` });
      return response.end();
    }
    // For tests: a browser already signed in, a sign-in ended at the server, and plain pages on this origin.
    case "POST /fake/session": {
      const session = random();
      const key = random();
      sessions.set(session, key);
      return json(response, 200, { session, key });
    }
    case "POST /fake/end":
      sessions.delete(query.get("session") ?? "");
      deviceLists.delete(query.get("session") ?? "");
      profileLists.delete(query.get("session") ?? "");
      endMatches(query.get("session") ?? "");
      for (const key of languageLists.keys()) if (key.startsWith(`${query.get("session") ?? ""}/`)) languageLists.delete(key);
      return json(response, 200, {});
    case "GET /fake/posters-asked":
      return json(response, 200, postersAsked.get(query.get("session") ?? "") ?? []);
    case "GET /fake/blank":
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      return response.end("<!doctype html><title>Elsewhere</title><h1>Elsewhere</h1>");
    case "GET /fake/provider":
      return provider(response, query);
    case "GET /fake/provider/done":
      return providerDone(response, query);
  }
  if (await playbackRoutes(request, response, address)) return;
  if (await tvRoutes(request, response, address)) return;
  if (await profileRoutes(request, response, address)) return;
  if (await languageRoutes(request, response, address)) return;
  if (await trackPickRoutes(request, response, address)) return;
  if (await playabilityRoutes(request, response, address)) return;
  if (await correctMatch(request, response, address)) return;
  if (await watchingChanges.routes(request, response, address)) return;
  if (request.method === "GET" && address.pathname === "/api/v1/devices") return listDevicesHandler(request, response);
  const devicePath = /^\/api\/v1\/devices\/([^/]+)$/.exec(address.pathname);
  if (request.method === "DELETE" && devicePath?.[1]) return signOutDeviceHandler(request, response, decodeURIComponent(devicePath[1]));
  const titlePath = /^\/api\/v1\/titles\/([^/]+)$/.exec(address.pathname);
  if (request.method === "GET" && titlePath?.[1]) return getTitle(request, response, decodeURIComponent(titlePath[1]));
  if (request.method === "GET" && address.pathname.startsWith("/api/stream/v1/pictures/")) return getPicture(request, response, address);
  if (address.pathname.startsWith("/api")) return refuse(response, "not-offered");
  if (request.method !== "GET") return refuse(response, "unknown-address");
  serveFile(response, address.pathname);
}

createServer((request, response) => {
  handle(request, response).catch(() => refuse(response, "failed"));
}).listen(port, "127.0.0.1");
