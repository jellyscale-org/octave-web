import assert from "node:assert/strict";
import test from "node:test";

import { readJson } from "./token-source.mjs";

// What a viewer reads. The catalogs' other fields are notes for developers and may name the server.
function viewerTexts() {
  const { messages } = readJson("design/words/vocabulary.en.json");
  const reasons = readJson("design/words/reasons.en.json");
  const shown = ["server", "octave"].flatMap((group) =>
    Object.entries(reasons[group]).flatMap(([name, { title, body }]) => [[`${group}.${name}.title`, title], [`${group}.${name}.body`, body]]),
  );
  const sentences = Object.entries(reasons.actions).map(([name, { sentence }]) => [`actions.${name}.sentence`, sentence]);
  return [...Object.entries(messages), ...shown, ...sentences].filter(([, text]) => text !== undefined);
}

// Most viewers don't know what a server is; where the place must be named, its address is.
test("no viewer word says server", () => {
  const said = viewerTexts().filter(([, text]) => /\bservers?\b/i.test(text)).map(([key]) => key);
  assert.deepEqual(said, []);
});
