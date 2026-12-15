// GNU tar 1.35 leaves devmajor and devminor empty for regular files; GNU tar 1.34 wrote ASCII zero digits.
// Normalize both fields and their header checksums, so a rebuild from the same tag gives the same bytes.
import { Buffer } from "node:buffer";
import { readFileSync, writeFileSync } from "node:fs";

const blockSize = 512;
const dataTypes = new Set([0x00, 0x30, 0x37, 0x67, 0x4b, 0x4c, 0x78]);

function octal(bytes, name) {
  const text = bytes.toString("latin1").replace(/[\0 ]+$/, "");
  if (!/^[0-7]+$/.test(text)) throw new Error(`invalid tar ${name}`);
  return Number.parseInt(text, 8);
}

// Treat the checksum field as spaces, as the tar format requires.
function checksum(header) {
  let total = 0;
  for (let index = 0; index < blockSize; index += 1) {
    total += index >= 148 && index < 156 ? 0x20 : header[index];
  }
  return total;
}

const archive = Buffer.from(readFileSync(0));
let headers = 0;
let offset = 0;

while (offset + blockSize <= archive.length) {
  const header = archive.subarray(offset, offset + blockSize);
  if (header.every((byte) => byte === 0)) break;
  if (header.subarray(257, 263).toString("latin1") !== "ustar\0" || header.subarray(263, 265).toString("latin1") !== "00") {
    throw new Error(`unrecognized tar header at ${offset}`);
  }
  if (octal(header.subarray(148, 156), "checksum") !== checksum(header)) {
    throw new Error(`bad tar checksum at ${offset}`);
  }

  const size = octal(header.subarray(124, 136), "size");
  const typeflag = header[156];
  header.fill(0x30, 329, 336);
  header[336] = 0;
  header.fill(0x30, 337, 344);
  header[344] = 0;
  const updated = checksum(header);
  header.write(updated.toString(8).padStart(6, "0"), 148, "ascii");
  header[154] = 0;
  header[155] = 0x20;
  headers += 1;

  // Skip the entry's data: a file there may happen to contain bytes that look like a header.
  offset += blockSize + (dataTypes.has(typeflag) ? Math.ceil(size / blockSize) * blockSize : 0);
}

if (headers === 0) throw new Error("no tar headers found");
writeFileSync(1, archive);
