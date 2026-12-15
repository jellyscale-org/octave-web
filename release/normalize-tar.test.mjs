import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import process from "node:process";
import { fileURLToPath, URL } from "node:url";

const script = fileURLToPath(new URL("./normalize-tar.mjs", import.meta.url));

function header(devmajor, devminor, size = "00000000000\0", typeflag = 0x30) {
  const bytes = Buffer.alloc(512);
  bytes.write("site/probe.js", 0, "ascii");
  bytes.write("0000644\0", 100, "ascii");
  bytes.write("0000000\0", 108, "ascii");
  bytes.write("0000000\0", 116, "ascii");
  bytes.write(size, 124, "ascii");
  bytes.write("00000000000\0", 136, "ascii");
  bytes[156] = typeflag;
  bytes.write("ustar\0", 257, "ascii");
  bytes.write("00", 263, "ascii");
  bytes.write(devmajor, 329, "ascii");
  bytes.write(devminor, 337, "ascii");
  bytes.fill(0x20, 148, 156);
  let total = 0;
  for (let index = 0; index < 512; index += 1) {
    total += index >= 148 && index < 156 ? 0x20 : bytes[index];
  }
  bytes.write(total.toString(8).padStart(6, "0"), 148, "ascii");
  bytes[154] = 0;
  bytes[155] = 0x20;
  return bytes;
}

function normalize(input) {
  return spawnSync(process.execPath, [script], { input });
}

test("normalizes the device fields and leaves a lookalike payload alone", () => {
  const payload = Buffer.alloc(512, 0x41);
  payload.write("ustar\0", 257, "ascii");
  payload.fill(0x42, 148, 156);

  const result = normalize(Buffer.concat([header("\0".repeat(8), "\0".repeat(8), "00000001000\0"), payload, Buffer.alloc(1024)]));

  assert.equal(result.status, 0, result.stderr.toString());
  assert.equal(result.stdout.subarray(329, 337).toString("latin1"), "0000000\0");
  assert.equal(result.stdout.subarray(337, 345).toString("latin1"), "0000000\0");
  assert.deepEqual(result.stdout.subarray(512, 1024), payload);
});

test("refuses input with no recognizable headers", () => {
  const result = normalize(Buffer.alloc(1024, 0x41));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr.toString(), /unrecognized tar header/);
});

test("refuses a header with a broken checksum", () => {
  const broken = header("0000000\0", "0000000\0");
  broken[100] = 0x31;
  const result = normalize(Buffer.concat([broken, Buffer.alloc(1024)]));
  assert.notEqual(result.status, 0);
  assert.match(result.stderr.toString(), /bad tar checksum/);
});
