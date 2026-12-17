import assert from "node:assert/strict";
import test from "node:test";
import { words } from "../words.ts";

// The approved copy, written out so a change to the wording fails here unless the expectation changes too.
test("a film at the account's stream limit is named, with the server address in the cause line", () => {
  assert.equal(
    words["reason.server.account-stream-limit.title"]({ kind: "film", titleNamed: "yes", title: "The Quiet Coast" }),
    "The Quiet Coast can’t play right now",
  );
  assert.equal(
    words["reason.server.account-stream-limit.body"]({ address: "media.example.com" }),
    "Your account is already playing on as many screens as media.example.com allows. Paused ones count too, until they’re stopped or left for a while.",
  );
});

test("an episode is named by its own name, and by its kind where its name can't be read", () => {
  assert.equal(
    words["reason.server.account-stream-limit.title"]({ kind: "episode", titleNamed: "yes", title: "Low Tide" }),
    "Low Tide can’t play right now",
  );
  assert.equal(
    words["reason.server.account-stream-limit.title"]({ kind: "episode", titleNamed: "other", title: "" }),
    "This episode can’t play right now",
  );
  assert.equal(
    words["reason.server.account-stream-limit.title"]({ kind: "film", titleNamed: "other", title: "" }),
    "This film can’t play right now",
  );
});

test("the actions are Try again and Back to the title, and the general fallback is unchanged", () => {
  assert.equal(words["action.tryAgain"](), "Try again");
  assert.equal(words["action.backToTitle"]({ title: "The Quiet Coast" }), "Back to The Quiet Coast");
  assert.equal(words["reason.octave.unknown-reason.title"]({ serverNamed: "other", serverName: "" }), "The server couldn’t do that.");
});
