import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import StuckTests, { pageProcesses } from "./reportStuckTests.mjs";

// The parts of Linux's /proc the reporter reads, for one process.
function addProcess(proc, pid, { parent, command, environment = "", state = "S", ticks = 0 }) {
  const stat = `${pid} (a name) ${state} ${parent} 0 0 0 0 0 0 0 0 0 ${ticks} 0 0`;
  mkdirSync(join(proc, `${pid}/task/${pid}`), { recursive: true });
  writeFileSync(join(proc, `${pid}/cmdline`), `${command}\0`);
  writeFileSync(join(proc, `${pid}/environ`), `${environment}\0`);
  writeFileSync(join(proc, `${pid}/stat`), stat);
  writeFileSync(join(proc, `${pid}/task/${pid}/stat`), stat);
  writeFileSync(join(proc, `${pid}/task/${pid}/wchan`), "futex_wait");
}

test("finds the page processes of one worker's browser", (context) => {
  const proc = mkdtempSync(join(tmpdir(), "proc-"));
  context.after(() => rmSync(proc, { recursive: true }));
  addProcess(proc, 10, { parent: 1, command: "node", environment: "TEST_WORKER_INDEX=0" });
  addProcess(proc, 20, { parent: 1, command: "node", environment: "TEST_WORKER_INDEX=1" });
  addProcess(proc, 11, { parent: 10, command: "chrome" });
  addProcess(proc, 12, { parent: 11, command: "chrome\0--type=renderer", state: "R", ticks: 500 });
  addProcess(proc, 21, { parent: 20, command: "firefox\0-contentproc" });

  assert.deepEqual(pageProcesses(0, proc), [{ pid: 12, state: "R", wchan: "futex_wait", ticks: 500 }]);
});

test("says what the page processes were doing for a test that timed out, and nothing for one that passed", (context) => {
  context.mock.timers.enable({ apis: ["setInterval", "Date"] });
  const printed = [];
  context.mock.method(console, "log", (line) => printed.push(line));
  let ticks = 0;
  const reporter = new StuckTests({ look: () => [{ pid: 12, state: "R", wchan: "0", ticks: (ticks += 200) }] });
  const run = (title, status) => {
    const result = { workerIndex: 0 };
    reporter.onTestBegin({ title }, result);
    context.mock.timers.tick(12_000);
    result.status = status;
    reporter.onTestEnd({ title }, result);
  };

  run("passes slowly", "passed");
  assert.deepEqual(printed, []);
  run("hangs", "timedOut");
  assert.match(printed.join("\n"), /hangs/);
  assert.match(printed.join("\n"), /12\.0 s: process 12, main thread R in 0, 2\.00 s of CPU in 2\.0 s/);
});
