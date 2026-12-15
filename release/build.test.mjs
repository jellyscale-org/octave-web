import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";
import test from "node:test";
import { gunzipSync } from "node:zlib";

const repo = fileURLToPath(new URL("..", import.meta.url));

function makeDecoy(workspace) {
  const decoyDir = join(workspace, "decoy-bin");
  mkdirSync(decoyDir);
  const decoy = join(decoyDir, "pnpm");
  writeFileSync(decoy, '#!/bin/sh\nprintf "%s\\n" "$*" >> "$DECOY_LOG"\nexit 7\n');
  chmodSync(decoy, 0o755);
  const marker = join(workspace, "decoy.log");
  const env = {
    ...process.env,
    DECOY_DIR: decoyDir,
    DECOY_LOG: marker,
    PATH: `${decoyDir}${delimiter}${process.env.PATH}`,
  };
  return { env, marker };
}

function runBuild(form) {
  const workspace = mkdtempSync(join(tmpdir(), "octave-release-"));
  try {
    const { env, marker } = makeDecoy(workspace);
    const outDir = join(workspace, "out");
    const command = form === "activated"
      ? 'eval "$(mise activate bash)" && export PATH="$DECOY_DIR:$PATH" && release/build.sh HEAD "$OUT_DIR"'
      : 'mise exec -- release/build.sh HEAD "$OUT_DIR"';
    const result = spawnSync("bash", ["-c", command], {
      cwd: repo,
      env: { ...env, OUT_DIR: outDir },
      encoding: "utf8",
    });
    assert.equal(result.status, 0, `${form} build failed:\n${result.stdout}\n${result.stderr}`);
    assert.equal(existsSync(marker), false, `${form} build ran the decoy pnpm`);
    const archive = gunzipSync(readFileSync(join(outDir, "octave-web-HEAD.tar.gz")));
    assert.equal(archive.subarray(329, 337).toString("latin1"), "0000000\0", `${form} build left the tar device field unnormalized`);
  } finally {
    rmSync(workspace, { recursive: true, force: true });
  }
}

test("the activated shell release build ignores a pnpm earlier on PATH", () => {
  runBuild("activated");
});

test("the mise exec release build ignores a pnpm earlier on PATH", () => {
  runBuild("mise-exec");
});
