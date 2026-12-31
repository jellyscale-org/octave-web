// When a browser test times out, says what its page processes were doing: the report of a stuck page and of a slow
// one can look alike, and only the machine can tell them apart. CI adds this as a reporter; it reads Linux's /proc.
import { readdirSync, readFileSync } from "node:fs";

const lookEveryMilliseconds = 2_000;
// Shorter tests are never looked at, so they cost nothing.
const lookAfterMilliseconds = 8_000;
// The browser is closed some seconds after a test times out, so the looks before the last ones matter too.
const looksKept = 6;
// Chrome's, Firefox's and WebKit's processes that run a page.
const pageProcess = /--type=renderer|-contentproc|WebKitWebProcess/;

// A process can end while it is being read.
function read(path) {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return "";
  }
}

// The fields after the name, which may itself hold spaces: state, parent and, further on, CPU ticks.
function readStat(text) {
  const fields = text.slice(text.lastIndexOf(")") + 2).split(" ");
  return { state: fields[0], parent: Number(fields[1]), ticks: Number(fields[11]) + Number(fields[12]) };
}

// The Playwright worker that started a process, as it or the nearest of its parents says.
function workerOf(pid, proc) {
  for (let id = pid; id > 1; id = readStat(read(`${proc}/${id}/stat`)).parent) {
    const said = read(`${proc}/${id}/environ`).match(/(?:^|\0)TEST_WORKER_INDEX=(\d+)/);
    if (said) return Number(said[1]);
  }
  return undefined;
}

// The main thread's state and what it waits in, and the CPU ticks of the whole process.
export function pageProcesses(workerIndex, proc = "/proc") {
  return readdirSync(proc)
    .map(Number)
    .filter((pid) => pid && pageProcess.test(read(`${proc}/${pid}/cmdline`)) && workerOf(pid, proc) === workerIndex)
    .map((pid) => ({
      pid,
      state: readStat(read(`${proc}/${pid}/task/${pid}/stat`)).state,
      wchan: read(`${proc}/${pid}/task/${pid}/wchan`),
      ticks: readStat(read(`${proc}/${pid}/stat`)).ticks,
    }));
}

export default class StuckTests {
  #watches = new Map();
  #look;

  constructor({ look = pageProcesses } = {}) {
    this.#look = look;
  }

  onTestBegin(test, result) {
    const started = Date.now();
    const lines = [];
    let ticksBefore = new Map();
    const timer = setInterval(() => {
      const elapsed = Date.now() - started;
      if (elapsed < lookAfterMilliseconds - lookEveryMilliseconds) return;
      const processes = this.#look(result.workerIndex);
      if (elapsed >= lookAfterMilliseconds) {
        lines.push(processes.map(({ pid, state, wchan, ticks }) => {
          // Linux counts CPU time in hundredths of a second.
          const used = ((ticks - (ticksBefore.get(pid) ?? ticks)) / 100).toFixed(2);
          return `  ${(elapsed / 1000).toFixed(1)} s: process ${pid}, main thread ${state} in ${wchan}, ${used} s of CPU in ${(lookEveryMilliseconds / 1000).toFixed(1)} s`;
        }));
        if (lines.length > looksKept) lines.shift();
      }
      ticksBefore = new Map(processes.map(({ pid, ticks }) => [pid, ticks]));
    }, lookEveryMilliseconds);
    this.#watches.set(result, { timer, lines });
  }

  onTestEnd(test, result) {
    const watch = this.#watches.get(result);
    if (!watch) return;
    this.#watches.delete(result);
    clearInterval(watch.timer);
    if (result.status !== "timedOut") return;
    console.log([`Page processes while "${test.title}" timed out:`, ...watch.lines.flat()].join("\n"));
  }
}
