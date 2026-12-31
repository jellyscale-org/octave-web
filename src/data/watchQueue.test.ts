import assert from "node:assert/strict";
import { test } from "node:test";
import { inTurn } from "./watchQueue.ts";

// A send the test answers when it chooses.
function held(sent: string[], name: string) {
  let resolve!: (answer: string) => void;
  let reject!: (error: Error) => void;
  const answer = new Promise<string>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  const send = () => {
    sent.push(name);
    return answer;
  };
  return { send, resolve, reject };
}

const settled = () => new Promise((done) => setImmediate(done));

test("changes reach the server one at a time, in the order asked, and only for the profile that asked", async () => {
  let person = "ana";
  const acting = () => person;
  const sent: string[] = [];
  const episode = held(sent, "episode");
  const season = held(sent, "season");
  const again = held(sent, "the season again");
  const film = held(sent, "film");

  const first = inTurn("episode-1", acting, episode.send);
  const second = inTurn("season-1", acting, season.send);
  assert.equal(await inTurn("season-1", acting, again.send), "stale", "a second press for the same title is dropped");
  await settled();
  assert.deepEqual(sent, ["episode"]);

  episode.reject(new Error("lost"));
  await assert.rejects(first);
  await settled();
  assert.deepEqual(sent, ["episode", "season"], "one that fails does not stop the next");

  const third = inTurn("film-1", acting, film.send);
  person = "ben";
  season.resolve("ok");
  assert.equal(await second, "ok");
  assert.equal(await third, "stale", "one still waiting when the profile changes is never sent");
  assert.deepEqual(sent, ["episode", "season"]);

  for (const titleId of ["episode-1", "season-1", "film-1"]) {
    assert.equal(await inTurn(titleId, acting, async () => "ok"), "ok", `${titleId} can be changed again`);
  }
});
