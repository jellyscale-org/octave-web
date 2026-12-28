// Shares the browser tests across CI machines by how long they take. Playwright's own --shard cuts by test
// count in file order, which puts the slow player specs together on a few machines. CI adds this as a reporter.

// Seconds in one browser, for the specs that take a minute or more, from a full run's merged report. A figure
// that has gone stale, or a spec missing here, only makes the shards less even: every test still runs.
const slowSpecSeconds = {
  "player.spec.ts": 432,
  "play-converted-server.spec.ts": 338,
  "player-next.spec.ts": 240,
  "player-text-subtitles-waiting.spec.ts": 203,
  "title-picks-server.spec.ts": 201,
  "player-picture-subtitles.spec.ts": 173,
  "player-ends-soon-server.spec.ts": 165,
  "play-server.spec.ts": 162,
  "player-separate-audio-server.spec.ts": 157,
  "player-signs.spec.ts": 142,
  "player-stream-move-server.spec.ts": 125,
  "player-short-panels.spec.ts": 107,
  "player-short.spec.ts": 105,
  "player-next-menu.spec.ts": 99,
  "kept-picks-server.spec.ts": 93,
  "player-buffering.spec.ts": 91,
  "play-languages-server.spec.ts": 77,
  "player-separate-refusal-server.spec.ts": 75,
  "player-starts-server.spec.ts": 64,
  "player-history.spec.ts": 64,
  "player-subtitles-server.spec.ts": 62,
};
// What each test of any other spec counts, a new spec's included.
const secondsPerTest = 1.4;

// Longest first, each to the shard with the least so far. Every shard works this out for itself, so it
// depends on nothing but the list of spec runs and the figures above.
export function shareByTime(specRuns, total) {
  const shards = Array.from({ length: total }, () => ({ seconds: 0, specRuns: [] }));
  const timed = specRuns.map((specRun) => ({ specRun, seconds: slowSpecSeconds[specRun.spec] ?? specRun.tests * secondsPerTest }));
  for (const { specRun, seconds } of timed.sort((longer, shorter) => shorter.seconds - longer.seconds)) {
    const lightest = shards.reduce((least, shard) => (shard.seconds < least.seconds ? shard : least));
    lightest.seconds += seconds;
    lightest.specRuns.push(specRun);
  }
  return shards;
}

export default class ShardByTime {
  printsToStdio() {
    return false;
  }

  preprocess({ config, suite, testRun }) {
    if (!config.shard) return;
    // First, so a failure from here on can only leave a shard running too much.
    testRun.skipSharding();
    const specRuns = suite.suites.flatMap((project) =>
      project.suites.map((file) => ({ project: project.title, spec: file.title, tests: file.allTests().length, file })),
    );
    const { current, total } = config.shard;
    const mine = shareByTime(specRuns, total)[current - 1];
    const kept = new Set(mine.specRuns);
    for (const specRun of specRuns) {
      if (!kept.has(specRun)) testRun.exclude(specRun.file);
    }
    console.log(`Shard ${current}/${total}: ${kept.size} of ${specRuns.length} spec runs, about ${Math.round(mine.seconds / 60)} minutes of tests.`);
  }
}
