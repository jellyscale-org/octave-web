import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { decodeContinueWatching, decodeDevice, decodeDeviceList, decodeEpisodeDetails, decodeFilmDetails, decodeFilmList, decodeIdentity, decodeLanguagePreferences, decodeLetterList, decodeMe, decodePlayback, decodePlaybackDelivery, decodePlayabilityAnswer, decodeProfileList, decodeRefusal, decodeSearchResults, decodeSeasonDetails, decodeShowDetails, decodeShowList, decodeTrackPicks, decodeTvApproval, decodeTvSignIn, decodeTvSignInWaiting, decodeWebDevice, nextAction } from "../src/contract/answers.ts";
import { readManifest } from "../src/player/bitmapManifest.ts";
import { renderContractModels } from "./emit-contract.mjs";
import { readJson, root } from "./token-source.mjs";

const contract = readJson("spec/contract/contract.json");
const cases = readJson("spec/cases/contract-tolerance.json");

// A title's details come in four shapes, each with its own kind.
const kinds = new Map();
for (const [name, schema] of Object.entries(contract.components.schemas)) {
  const kind = schema.properties?.kind?.const;
  if (kind !== undefined) kinds.set(kind, `#/components/schemas/${name}`);
}

function exampleAnswers() {
  const found = [];
  for (const methods of Object.values(contract.paths)) {
    for (const operation of Object.values(methods)) {
      for (const response of Object.values(operation.responses)) {
        const answer = response.content?.["application/json"];
        if (!answer) continue;
        if (answer.example) found.push({ schema: answer.schema?.$ref, example: answer.example });
        for (const named of Object.values(answer.examples ?? {})) {
          const shape = answer.schema?.$ref ?? (answer.schema?.oneOf ? kinds.get(named.value.kind) : undefined);
          found.push({ schema: shape, example: named.value });
        }
      }
    }
  }
  for (const reason of Object.values(contract["x-reasons"])) {
    found.push({ schema: "#/components/schemas/Refusal", example: reason.example });
  }
  return found;
}


// An answer as the app reads it: how.as says how it is sent, so how.container goes unread, and so does the rendition.
// The app does not ask for separate audio, so it reads no audio renditions.
const asRead = (answer) => JSON.parse(JSON.stringify(answer, function (name, value) {
  return name === "hlsRenditions" || (name === "container" && "as" in this) || (name === "rendition" && "how" in this) ? undefined : value;
}));

// The simplified contract drops these, and names a playback's rendition as text.
function simplified(answer) {
  return JSON.parse(JSON.stringify(answer, function (name, value) {
    if (name === "optionalFields" || name === "derived") return undefined;
    if (name === "container" && "as" in this) return undefined;
    if (name === "rendition" && "how" in this) return undefined;
    return value;
  }));
}

test("an identity, a playback or a title's details reads the same in the simplified shape as in today's", () => {
  const decoders = {
    Identity: decodeIdentity, Playback: decodePlayback, FilmDetails: decodeFilmDetails, ShowDetails: decodeShowDetails,
    SeasonDetails: decodeSeasonDetails, EpisodeDetails: decodeEpisodeDetails,
  };
  const fixtures = new URL("../spec/contract/fixtures/subtitles/", import.meta.url);
  const answers = [
    ...exampleAnswers().map(({ schema, example }) => ({ decode: decoders[schema?.split("/").at(-1)], answer: example })),
    ...readdirSync(fixtures).filter((name) => /^(identity|playback)-.*\.json$/.test(name))
      .map((name) => ({ decode: name.startsWith("identity") ? decodeIdentity : decodePlayback, answer: JSON.parse(readFileSync(new URL(name, fixtures), "utf8")) })),
  ].filter(({ decode }) => decode);
  assert.ok(answers.length >= 10);
  for (const { decode, answer } of answers) assert.deepEqual(decode(simplified(answer)), decode(answer));
});

// Answers to operations the app does not call.
const notRead = new Set(["PersonalCollection", "PersonalCollectionList", "PersonalCollectionSummary"]
  .map((name) => `#/components/schemas/${name}`));

test("every published example answer decodes", () => {
  const examples = exampleAnswers();
  assert.ok(examples.length >= 12);
  for (const { schema, example } of examples) {
    if (schema === "#/components/schemas/Refusal") {
      const refusal = decodeRefusal(example);
      assert.equal(refusal.reason, example.reason);
      assert.equal(nextAction(refusal), example.action);
    } else if (schema === "#/components/schemas/Identity") {
      const identity = decodeIdentity(example);
      assert.equal(identity.release, example.release);
      assert.ok(identity.versions.length > 0);
    } else if (schema === "#/components/schemas/Me") {
      assert.equal(decodeMe(example).isOperator, example.isOperator);
    } else if (schema === "#/components/schemas/Device") {
      const device = decodeDevice(example);
      assert.equal(device.credential, example.credential);
      assert.equal(device.device?.id, example.device.id);
    } else if (schema === "#/components/schemas/DeviceList") {
      const list = decodeDeviceList(example);
      assert.equal(list.devices.length, example.devices.length);
      assert.equal(list.devices[0].id, example.devices[0].id);
    } else if (schema === "#/components/schemas/WebDevice") {
      assert.equal(decodeWebDevice(example).device.id, example.device.id);
    } else if (schema === "#/components/schemas/FilmList") {
      const list = decodeFilmList(example);
      assert.equal(list.films.length, example.films.length);
      assert.equal(list.films[0].id, example.films[0].id);
      assert.equal(list.films[0].year, example.films[0].year);
      assert.equal(list.films[0].poster, example.films[0].poster);
      assert.equal(list.next, example.next);
    } else if (schema === "#/components/schemas/ShowList") {
      const list = decodeShowList(example);
      assert.equal(list.shows.length, example.shows.length);
      assert.equal(list.shows[0].id, example.shows[0].id);
      assert.equal(list.shows[0].year, example.shows[0].year);
      assert.equal(list.shows[0].poster, example.shows[0].poster);
      assert.equal(list.next, example.next);
    } else if (schema === "#/components/schemas/LetterList") {
      const list = decodeLetterList(example);
      assert.equal(list.letters.length, example.letters.length);
      assert.equal(list.letters[0].letter, example.letters[0].letter);
      assert.equal(list.letters[0].from, example.letters[0].from);
    } else if (schema === "#/components/schemas/FilmDetails") {
      const details = decodeFilmDetails(example);
      assert.equal(details.poster, example.poster);
      assert.equal(details.id, example.id);
      assert.equal(details.name, example.name);
      assert.equal(details.year, example.year);
      assert.equal(details.versions.length, example.versions.length);
      assert.equal(details.versions[0].picture?.codec, example.versions[0].picture.codec);
      assert.equal(details.versions[0].tracks?.[0].codec, example.versions[0].tracks[0].codec);
      assert.equal(details.versions[0].chapters?.[0]?.startMs, example.versions[0].chapters[0]?.startMs);
      // A film with one version, and a converted copy of a subtitle with the track it was read from.
      const copy = example.versions[0].tracks.find((track) => track.derivedFrom);
      if (copy) {
        const decoded = details.versions[0].tracks?.find((track) => track.id === copy.id);
        assert.equal(decoded?.derivedFrom, copy.derivedFrom);
      }
      if (example.versions[1]) {
        assert.equal(details.versions[1].reason, example.versions[1].reason);
        assert.equal(details.versions[1].picture, null);
        assert.equal(details.versions[1].tracks, null);
      }
      for (const name of ["description", "genres", "director", "cast", "rating", "studio"]) {
        assert.deepEqual(details[name], example[name], name);
      }
    } else if (schema === "#/components/schemas/ShowDetails") {
      const details = decodeShowDetails(example);
      assert.equal(details.poster, example.poster);
      assert.equal(details.id, example.id);
      assert.equal(details.name, example.name);
      assert.equal(details.year, example.year);
      assert.equal(details.seasons.length, example.seasons.length);
      assert.equal(details.seasons[0].episodes.length, example.seasons[0].episodes.length);
      assert.equal(details.seasons[0].episodes[0].id, example.seasons[0].episodes[0].id);
    } else if (schema === "#/components/schemas/SeasonDetails") {
      const details = decodeSeasonDetails(example);
      assert.equal(details.id, example.id);
      assert.equal(details.number, example.number);
      assert.equal(details.showName, example.showName);
      assert.equal(details.episodes.length, example.episodes.length);
      assert.equal(details.episodes[0].id, example.episodes[0].id);
    } else if (schema === "#/components/schemas/EpisodeDetails") {
      const details = decodeEpisodeDetails(example);
      assert.equal(details.id, example.id);
      assert.equal(details.number, example.number);
      assert.equal(details.showName, example.showName);
      assert.equal(details.versions.length, example.versions.length);
      assert.equal(details.versions[0].picture?.codec, example.versions[0].picture.codec);
      assert.equal(details.versions[0].tracks?.[0].codec, example.versions[0].tracks[0].codec);
      for (const name of ["description", "genres", "director", "cast", "rating", "studio", "still"]) {
        assert.deepEqual(details[name], example[name], name);
      }
    } else if (schema === "#/components/schemas/ContinueWatching") {
      assert.deepEqual(decodeContinueWatching(example), example);
    } else if (schema === "#/components/schemas/Playback") {
      assert.deepEqual(decodePlayback(example), asRead(example));
    } else if (schema === "#/components/schemas/PlaybackDelivery") {
      assert.deepEqual(decodePlaybackDelivery(example), { ...example, how: asRead(example).how });
    } else if (schema === "#/components/schemas/TvSignIn") {
      assert.deepEqual(decodeTvSignIn(example), example);
    } else if (schema === "#/components/schemas/TvSignInWaiting") {
      assert.deepEqual(decodeTvSignInWaiting(example), example);
    } else if (schema === "#/components/schemas/TvApproval") {
      assert.deepEqual(decodeTvApproval(example), example);
    } else if (schema === "#/components/schemas/ProfileList") {
      assert.deepEqual(decodeProfileList(example), example);
    } else if (schema === "#/components/schemas/Profile") {
      assert.deepEqual(decodeProfileList({ profiles: [example] }).profiles[0], example);
    } else if (schema === "#/components/schemas/SearchResults") {
      assert.deepEqual(decodeSearchResults(example), example);
    } else if (schema === "#/components/schemas/LanguagePreferences") {
      assert.deepEqual(decodeLanguagePreferences(example), example);
    } else if (schema === "#/components/schemas/PlayabilityAnswer") {
      assert.deepEqual(decodePlayabilityAnswer(example), example);
    } else if (schema === "#/components/schemas/BitmapCueManifest") {
      assert.deepEqual(readManifest(example), example);
    } else if (schema === "#/components/schemas/TrackPicks") {
      assert.deepEqual(decodeTrackPicks(example), example);
    } else if (notRead.has(schema)) {
      continue;
    } else {
      assert.equal(example.openapi, "3.1.0");
    }
  }
});

test("the request example's subtitle pick is the answer's selected subtitle, at its WebVTT link", () => {
  const operation = contract.paths["/api/{version}/playbacks"].post;
  const asked = operation.requestBody.content["application/json"].example;
  assert.equal(typeof asked.subtitleTrackId, "string");
  const examples = operation.responses["201"].content["application/json"].examples;
  for (const [name, { value }] of Object.entries(examples)) {
    const playback = decodePlayback(value);
    // This answer shows the pick of a derived subtitle, which the request example doesn't ask for.
    if (name !== "derived-subtitle") assert.equal(playback.selectedSubtitleTrackId, asked.subtitleTrackId);
    // The separate-audio answer starts on another sound than the request example asks for.
    if (name !== "separate-audio") assert.equal(playback.selectedAudioTrackId, asked.audioTrackId);
    const selected = playback.subtitles.find((entry) => entry.trackId === playback.selectedSubtitleTrackId);
    assert.ok(selected, "the selected subtitle is among the answer's subtitles");
    if (playback.delivery === "hls") {
      assert.equal(selected.delivery, "webvtt");
      assert.match(selected.link, /^\/api\/stream\/v1\/playbacks\/[^/]+\/subtitles\/[^/]+\.vtt$/);
    }
  }
});

test("a playback keeps the version the server chose instead, in any capitals", () => {
  const example = contract.paths["/api/{version}/playbacks"].post.responses["201"].content["application/json"].examples.file.value;
  const { chosen, ...rest } = example;
  assert.deepEqual(decodePlayback({ ...rest, CHOSEN: chosen }).chosen, chosen);
  assert.equal(decodePlayback({ ...rest, chosen: null }).chosen, null);
  assert.throws(() => decodePlayback(rest), /not an object/);
});

test("a TV waiting for approval may have no name, but the field must be there", () => {
  const { example } = contract.paths["/api/{version}/tv-approvals/{code}"].get.responses["200"].content["application/json"];
  const { name, ...rest } = example;
  assert.equal(decodeTvApproval({ ...rest, NAME: name }).name, name);
  assert.equal(decodeTvApproval({ ...rest, name: null }).name, null);
  assert.throws(() => decodeTvApproval(rest), /not a string/);
});

test("a boolean answer keeps its wire type", () => {
  assert.equal(decodeMe({ ISOPERATOR: true }).isOperator, true);
  for (const value of ["true", 1, null, {}]) {
    assert.throws(() => decodeMe({ isOperator: value }), /not a boolean/);
  }
});

test("the account's name is kept when the server gives one, and absent when it gives none", () => {
  assert.equal(decodeMe({ isOperator: false, accountName: "Maya André" }).accountName, "Maya André");
  assert.equal("accountName" in decodeMe({ isOperator: false }), false);
  assert.equal("accountName" in decodeMe({ isOperator: false, accountName: "" }), false);
  assert.throws(() => decodeMe({ isOperator: false, accountName: 7 }), /not a string/);
});

test("unknown fields and other capitals do not break an identity answer", () => {
  for (const vector of cases.identities) {
    const identity = decodeIdentity(vector.body);
    assert.equal(identity.release, vector.release, vector.name);
    assert.equal(identity.versions[0].version, vector.version, vector.name);
    assert.deepEqual([...identity.versions[0].operations], vector.operations, vector.name);
  }
});

test("an optional part of the device answer decodes in any capitals, or stays absent", () => {
  const signedIn = { id: "one", app: "web", name: null, signedInAt: "now", lastUsedAt: "now", current: true };
  assert.equal(decodeDevice({ credential: "secret", Device: signedIn }).device?.id, "one");
  assert.equal(decodeDevice({ credential: "secret" }).device, undefined);
  assert.throws(() => decodeDevice({ credential: "secret", device: { id: "one" } }), /not a string/);
});

test("a refusal keeps its reason and gives an action this release can follow", () => {
  for (const vector of cases.refusals) {
    const refusal = decodeRefusal(vector.body);
    assert.equal(refusal.reason, vector.reason, vector.name);
    assert.equal(nextAction(refusal), vector.action, vector.name);
  }
});

test("foreign and ambiguous answers are rejected", () => {
  for (const vector of cases.rejectedIdentities) {
    assert.throws(() => decodeIdentity(vector.body), vector.name);
  }
  for (const vector of cases.rejectedRefusals) {
    assert.throws(() => decodeRefusal(vector.body), vector.name);
  }
});

test("booleans and string patterns keep their types", () => {
  const document = {
    components: {
      schemas: {
        Sample: {
          type: "object",
          required: ["flag", "token"],
          properties: {
            flag: { type: "boolean" },
            token: { type: "string", pattern: "^[a-z]+$" },
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /flag: boolean;/);
  assert.match(typescript, /token: string;/);
});

test("references, nullable strings, maps and formats keep their wire types", () => {
  const document = {
    components: {
      schemas: {
        Owner: {
          type: "object",
          required: ["name"],
          properties: { name: { type: ["string", "null"] } },
        },
        Holder: {
          type: "object",
          properties: {
            owner: { $ref: "#/components/schemas/Owner" },
            owners: { type: "array", items: { $ref: "#/components/schemas/Owner" } },
            counts: { type: "object", additionalProperties: { type: "array", items: { type: "string" } } },
            seen: { type: "string", format: "date-time", description: "When it was seen." },
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /name: string \| null;/);
  assert.match(typescript, /owner\?: Owner;/);
  assert.match(typescript, /owners\?: readonly Owner\[\];/);
  assert.match(typescript, /counts\?: Readonly<Record<string, readonly string\[\]>>;/);
  assert.match(typescript, /seen\?: string;/);
});

test("numbers and bounded integers keep their wire types", () => {
  const document = {
    components: {
      schemas: {
        Measured: {
          type: "object",
          required: ["rate", "position"],
          properties: { rate: { type: "number" }, position: { type: "integer", minimum: 0 } },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /rate: number;/);
  assert.match(typescript, /position: number;/);
});

test("integers and nullable integers keep their wire types", () => {
  const document = {
    components: {
      schemas: {
        Counted: {
          type: "object",
          required: ["count", "year"],
          properties: {
            count: { type: "integer" },
            year: { type: ["integer", "null"] },
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /count: number;/);
  assert.match(typescript, /year: number \| null;/);
});

test("nullable bounded numbers keep their wire types", () => {
  const document = {
    components: {
      schemas: {
        Rated: {
          type: "object",
          required: ["rating"],
          properties: {
            rating: { type: ["number", "null"], minimum: 0, maximum: 10 },
            score: { type: "number", minimum: 0, maximum: 10 },
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /rating: number \| null;/);
  assert.match(typescript, /score\?: number;/);
});

test("a conditional playability answer keeps its wire types", () => {
  const schema = {
    type: "object",
    required: ["playable"],
    properties: {
      playable: { type: "boolean" },
      reason: { type: "string", const: "device-cannot-play" },
      action: { type: "string", const: "choose-another" },
      renditions: { type: "array", items: { $ref: "#/components/schemas/Rendition" } },
    },
    oneOf: [
      {
        required: ["playable"],
        properties: { playable: { const: true } },
        not: { anyOf: [{ required: ["reason"] }, { required: ["action"] }] },
      },
      {
        required: ["playable", "reason", "action"],
        properties: {
          playable: { const: false },
          reason: { const: "device-cannot-play" },
          action: { const: "choose-another" },
        },
        not: { required: ["renditions"] },
      },
    ],
    example: { playable: false, reason: "device-cannot-play", action: "choose-another" },
  };
  const document = {
    components: {
      schemas: {
        PlayableHere: schema,
        Rendition: {
          type: "object",
          required: ["id"],
          properties: { id: { type: "string" } },
        },
        PlayableVersion: {
          type: "object",
          required: ["id", "playableHere"],
          properties: {
            id: { type: "string" },
            playableHere: { $ref: "#/components/schemas/PlayableHere" },
          },
        },
        PlayabilityAnswer: {
          type: "object",
          required: ["versions"],
          properties: {
            versions: { type: "array", items: { $ref: "#/components/schemas/PlayableVersion" } },
          },
          example: {
            versions: [
              { id: "7d2a4f10-5c3e-4b9a-8f61-0e2d3c4b5a69", playableHere: { playable: true } },
              { id: "8e3b5021-6d4f-4c0b-9a72-1f3e4d5c6b7a", playableHere: { playable: false, reason: "device-cannot-play", action: "choose-another" } },
            ],
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /export interface PlayableHere \{\n  playable: boolean;\n  reason\?: string;\n  action\?: string;\n  renditions\?: readonly Rendition\[\];\n\}/);
  assert.match(typescript, /playableHere: PlayableHere;/);
  assert.match(typescript, /versions: readonly PlayableVersion\[\];/);
  assert.doesNotMatch(typescript, /export const (reason|action) =/);

  // Each published example must satisfy the branch it came from: the discriminator's
  // pinned value, exactly the branch's required fields, and every pinned companion.
  const [playable, cannotPlay] = document.components.schemas.PlayabilityAnswer.example.versions;
  const [playableBranch, cannotPlayBranch] = schema.oneOf;
  assert.equal(playable.playableHere.playable, playableBranch.properties.playable.const);
  assert.equal(cannotPlay.playableHere.playable, cannotPlayBranch.properties.playable.const);
  assert.deepEqual(Object.keys(playable.playableHere).sort(), [...playableBranch.required].sort());
  assert.deepEqual(Object.keys(cannotPlay.playableHere).sort(), [...cannotPlayBranch.required].sort());
  for (const [fieldName, valueSchema] of Object.entries(cannotPlayBranch.properties)) {
    assert.equal(cannotPlay.playableHere[fieldName], valueSchema.const, fieldName);
  }
  assert.deepEqual(cannotPlay.playableHere, schema.example);
  for (const fieldName of Object.keys(cannotPlayBranch.properties)) {
    if (!playableBranch.required.includes(fieldName)) {
      assert.equal(Object.hasOwn(playable.playableHere, fieldName), false, fieldName);
    }
  }

  const mutations = [
    (draft) => { draft.oneOf[0].not.anyOf[0].required = ["reason", "action"]; },
    (draft) => { draft.oneOf[0].properties.playable = { type: "boolean", const: true }; },
    (draft) => { draft.oneOf[1].properties.reason.const = "failed"; },
    (draft) => { draft.oneOf[0].not = { required: ["reason"] }; },
    (draft) => { draft.oneOf[1].properties.playable.const = true; },
    (draft) => { delete draft.oneOf[0].not; },
    (draft) => { draft.oneOf[0].not.anyOf.pop(); },
    (draft) => { draft.oneOf[0].not.anyOf[1].required = ["reason"]; },
    (draft) => { draft.oneOf[1].required = ["playable", "reason"]; },
    (draft) => { draft.oneOf[1].not = { anyOf: [{ required: ["reason"] }] }; },
    (draft) => { draft.oneOf[1].not = { required: ["playable"] }; },
    (draft) => { draft.additionalProperties = { type: "string" }; },
  ];
  for (const mutate of mutations) {
    const draft = structuredClone(schema);
    mutate(draft);
    assert.throws(() => renderContractModels({ components: { schemas: { PlayableHere: draft, Rendition: document.components.schemas.Rendition } }, "x-actions": {} }), /unsupported/);
  }
  const closed = structuredClone(schema);
  closed.additionalProperties = false;
  assert.doesNotThrow(() => renderContractModels({ components: { schemas: { PlayableHere: closed, Rendition: document.components.schemas.Rendition } }, "x-actions": {} }));
});

test("enriched title facts keep their wire types", () => {
  const facts = {
    description: { type: ["string", "null"] },
    genres: { type: ["array", "null"], items: { type: "string" } },
    director: { type: ["string", "null"] },
    cast: { type: ["array", "null"], items: { type: "string" } },
    rating: { type: ["number", "null"], minimum: 0, maximum: 10 },
    studio: { type: ["string", "null"] },
  };
  const document = {
    components: {
      schemas: {
        FilmDetails: { type: "object", properties: facts },
        EpisodeDetails: { type: "object", properties: { ...facts, still: { type: ["string", "null"] } } },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /description\?: string \| null;/);
  assert.match(typescript, /genres\?: readonly string\[\] \| null;/);
  assert.match(typescript, /director\?: string \| null;/);
  assert.match(typescript, /cast\?: readonly string\[\] \| null;/);
  assert.match(typescript, /rating\?: number \| null;/);
  assert.match(typescript, /studio\?: string \| null;/);
  assert.match(typescript, /still\?: string \| null;/);
});

test("the pinned contract still generates the checked-in models", () => {
  const generated = renderContractModels().find((output) => output.path.endsWith("models.ts")).content;
  assert.equal(generated, readFileSync(join(root, "src/contract/models.ts"), "utf8"));
});

test("optional enriched facts on a film or episode answer are kept as sent, or stay absent", () => {
  const titles = contract.paths["/api/{version}/titles/{titleId}"].get.responses["200"].content["application/json"].examples;
  const filmFacts = {
    description: "A keeper returns to a coast lashed by storms.",
    genres: ["Drama", "Mystery"],
    director: "Director A",
    cast: ["Performer A", "Performer B"],
    rating: 7.8,
    studio: "Studio One",
  };
  const film = decodeFilmDetails({ ...titles.filmWithoutFacts.value, ...filmFacts });
  for (const [name, value] of Object.entries(filmFacts)) assert.deepEqual(film[name], value, name);
  assert.equal(decodeFilmDetails(titles.filmWithoutFacts.value).rating, undefined);
  assert.equal(decodeFilmDetails({ ...titles.filmWithoutFacts.value, rating: null }).rating, undefined);
  assert.equal(decodeFilmDetails({ ...titles.filmWithoutFacts.value, RATING: 7.8 }).rating, 7.8);
  assert.throws(() => decodeFilmDetails({ ...titles.filmWithoutFacts.value, rating: "7.8" }), /not a number/);

  const episodeFacts = {
    ...filmFacts,
    director: "Director B",
    cast: ["Performer A", "Performer C"],
    rating: 8.1,
    studio: "Studio Two",
    still: "/api/stream/v1/pictures/9a1c2e4f-6b7d-4c88-9d3e-2f4a6b8c0d12/still/AtVrTl4sY_NAkBYy3mjM9dP9bzbVPE5mKYoKaSVyOro",
  };
  const episode = decodeEpisodeDetails({ ...titles.episodeWithoutFacts.value, ...episodeFacts });
  for (const [name, value] of Object.entries(episodeFacts)) assert.deepEqual(episode[name], value, name);
  assert.equal(decodeEpisodeDetails(titles.episodeWithoutFacts.value).still, undefined);
  assert.throws(() => decodeEpisodeDetails({ ...titles.episodeWithoutFacts.value, genres: "Drama" }), /not an array/);
});

test("profile and language preference answers decode strictly, and their languages may stay absent", () => {
  const profiles = {
    profiles: [
      { id: "1f8f7c2a-4a63-4b8e-9fd4-6b7f9b4e2a10", name: "Ada", current: true },
      { ID: "8c2d5e31-7b9a-4c6d-8e2f-1a3b5c7d9e02", NAME: "Guest", Current: false },
    ],
  };
  assert.deepEqual(decodeProfileList(profiles), {
    profiles: [
      { id: "1f8f7c2a-4a63-4b8e-9fd4-6b7f9b4e2a10", name: "Ada", current: true },
      { id: "8c2d5e31-7b9a-4c6d-8e2f-1a3b5c7d9e02", name: "Guest", current: false },
    ],
  });
  assert.deepEqual(decodeProfileList({ profiles: [] }), { profiles: [] });
  assert.throws(() => decodeProfileList({}), /not an array/);
  assert.throws(() => decodeProfileList({ profiles: [{ id: "one", name: "Ada", current: "yes" }] }), /not a boolean/);

  const preferences = { audioMode: "preferred", preferredAudioLanguage: "eng", subtitleMode: "when-needed", preferredSubtitleLanguage: "eng" };
  assert.deepEqual(decodeLanguagePreferences(preferences), preferences);
  assert.deepEqual(decodeLanguagePreferences({ AUDIOMODE: "original", SUBTITLEMODE: "off" }), { audioMode: "original", subtitleMode: "off" });
  assert.deepEqual(
    decodeLanguagePreferences({ audioMode: "original", preferredAudioLanguage: null, subtitleMode: "off", preferredSubtitleLanguage: null }),
    { audioMode: "original", subtitleMode: "off", preferredAudioLanguage: null, preferredSubtitleLanguage: null },
  );
  assert.throws(() => decodeLanguagePreferences({ subtitleMode: "off" }), /not a string/);
  assert.throws(() => decodeLanguagePreferences({ audioMode: "original", subtitleMode: "off", preferredAudioLanguage: 3 }), /not a string/);

  const rendition = {
    id: "re-encoded-640x360",
    delivery: "hls",
    picture: { sent: "re-encoded", codec: "h264", width: 640, height: 360, hdr: "hdr10", shown: "sdr", filmCodec: "hevc", filmWidth: 3840, filmHeight: 2160 },
  };
  const playability = {
    versions: [
      { id: "7d2a4f10-5c3e-4b9a-8f61-0e2d3c4b5a69", playableHere: { playable: true, renditions: [rendition] } },
      { id: "8e3b5021-6d4f-4c0b-9a72-1f3e4d5c6b7a", playableHere: { playable: false, reason: "device-cannot-play", action: "choose-another" } },
    ],
  };
  assert.deepEqual(decodePlayabilityAnswer(playability), playability);
  assert.throws(() => decodePlayabilityAnswer({ versions: [{ id: "one", playableHere: { playable: true, reason: "device-cannot-play" } }] }), /present/);
  assert.throws(() => decodePlayabilityAnswer({ versions: [{ id: "one", playableHere: { playable: false } }] }), /not a string/);
  assert.deepEqual(decodePlayabilityAnswer({ versions: [{ id: "one", playableHere: { playable: true } }] }).versions[0].playableHere, { playable: true });
  assert.throws(() => decodePlayabilityAnswer({ versions: [{ id: "one", playableHere: { playable: false, reason: "device-cannot-play", action: "choose-another", renditions: [rendition] } }] }), /present/);
  assert.throws(() => decodePlayabilityAnswer({ versions: [{ id: "one", playableHere: { playable: true, renditions: [{ id: "one", delivery: "hls" }] } }] }), /not an object/);

  assert.deepEqual(decodeTrackPicks({ audioTrackId: "audio.1", subtitleTrackId: null }), { audioTrackId: "audio.1", subtitleTrackId: null });
  assert.deepEqual(decodeTrackPicks({ AUDIOTRACKID: null, subtitleTrackId: "sub.0" }), { audioTrackId: null, subtitleTrackId: "sub.0" });
  assert.throws(() => decodeTrackPicks({ audioTrackId: "audio.1" }), /not a string/);
});

test("a nullable list and a nullable reference keep their wire types", () => {
  const document = {
    components: {
      schemas: {
        Picture: {
          type: "object",
          required: ["codec"],
          properties: { codec: { type: "string" } },
        },
        Version: {
          type: "object",
          required: ["picture", "chapters"],
          properties: {
            picture: { oneOf: [{ $ref: "#/components/schemas/Picture" }, { type: "null" }] },
            chapters: { type: ["array", "null"], items: { $ref: "#/components/schemas/Picture" } },
          },
        },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /picture: Picture \| null;/);
  assert.match(typescript, /chapters: readonly Picture\[\] \| null;/);
});

test("a name that means different things in different models has no constant", () => {
  const document = {
    components: {
      schemas: {
        Film: { type: "object", properties: { kind: { type: "string", const: "film" } } },
        Show: { type: "object", properties: { kind: { type: "string", const: "show" } } },
      },
    },
    "x-actions": {},
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.doesNotMatch(typescript, /export const kind/);
});

test("the contract's reasons become a list of their names", () => {
  const document = {
    components: { schemas: {} },
    "x-actions": {},
    "x-reasons": { "device-cannot-play": { action: "choose-another" }, "failed": { action: "retry" } },
  };
  const outputs = renderContractModels(document);
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /export const reasons = \["device-cannot-play", "failed"\] as const;/);
});

test("fields that come together stay optional", () => {
  const schema = {
    type: "object",
    oneOf: [{ required: ["film"] }, { required: ["show"] }],
    properties: { film: { type: "string" }, show: { type: "string" } },
  };
  const outputs = renderContractModels({ components: { schemas: { Entry: schema } }, "x-actions": {} });
  const typescript = outputs.find((output) => output.path.endsWith("models.ts")).content;
  assert.match(typescript, /film\?: string;/);
});

test("a schema the models cannot express stops generation", () => {
  const unsupported = [
    { type: "null" },
    { type: ["string", "integer"] },
    { $ref: "other.json#/owner" },
    { type: "integer", enum: [1] },
    { allOf: [{ type: "string" }] },
    { oneOf: [{ type: "string" }] },
    { anyOf: [{ type: "string" }] },
    { type: "object" },
    { type: "object", properties: { name: { type: "string" } }, additionalProperties: { type: "string" } },
  ];
  for (const schema of unsupported) {
    for (const property of [schema, { type: "array", items: schema }]) {
      const model = { type: "object", properties: { value: property } };
      const document = { components: { schemas: { Model: model } }, "x-actions": {} };
      assert.throws(() => renderContractModels(document), /unsupported/, JSON.stringify(property));
    }
  }
  for (const model of [{ type: "string" }, { type: "object", properties: {}, additionalProperties: true }]) {
    const document = { components: { schemas: { Model: model } }, "x-actions": {} };
    assert.throws(() => renderContractModels(document), /unsupported/, JSON.stringify(model));
  }
});
