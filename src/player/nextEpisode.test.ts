import assert from "node:assert/strict";
import test from "node:test";
import type { Episode, Season } from "../contract/models.ts";
import { untrusted } from "../data/untrusted.ts";
import { nextAfter } from "./nextEpisode.ts";

function episode(id: string, seasonNumber: number, number: number | null, name: string | null, ready = true): Episode {
  return {
    id, name, number, lastNumber: null, ready, seasonName: null, seasonNumber, seasonSpecials: false, showName: "Saltmarsh Radio",
  };
}

function season(number: number, episodes: readonly Episode[]): Season {
  return { id: `season-${number}`, number, name: null, specials: false, episodes };
}

const firstSeason = [
  episode("one", 1, 1, "A Long Wave"),
  episode("two", 1, 2, "Still Water"),
  episode("three", 1, 3, null),
];

test("the next episode is the one after this in its season, named as the countdown says it", () => {
  assert.deepEqual(nextAfter([season(1, firstSeason)], "one"), {
    id: "two",
    label: `S1 E2, ${untrusted("Still Water")}`,
    line: `Season 1, episode 2: ${untrusted("Still Water")}`,
    action: "Play S1 E2",
  });
});

test("an episode with no name is named by its numbers alone", () => {
  assert.deepEqual(nextAfter([season(1, firstSeason)], "two")?.label, "S1 E3");
});

test("an episode that is not ready is passed over", () => {
  const unready = [episode("one", 1, 1, "A Long Wave"), episode("two", 1, 2, "Still Water", false), episode("three", 1, 3, "Third")];
  assert.equal(nextAfter([season(1, unready)], "one")?.id, "three");
});

test("a season's last episode is followed by the first of the season after it, specials last", () => {
  const seasons = [
    season(1, firstSeason),
    season(2, [episode("two-one", 2, 1, "First Frost")]),
    { id: "season-0", number: 0, name: null, specials: true, episodes: [episode("special", 0, 1, "Christmas at the Harbour")] },
  ];
  assert.equal(nextAfter(seasons, "three")?.label, `S2 E1, ${untrusted("First Frost")}`);
  assert.equal(nextAfter(seasons, "two-one")?.label, `S0 E1, ${untrusted("Christmas at the Harbour")}`);
});

test("the last episode of the last season has nothing after it", () => {
  assert.equal(nextAfter([season(1, firstSeason)], "three"), undefined);
  assert.equal(nextAfter([season(1, firstSeason)], "not-in-this-show"), undefined);
});
