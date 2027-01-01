import type { Page } from "@playwright/test";
import { crc32, deflateSync } from "node:zlib";

type Color = readonly [number, number, number];

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const named = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const sum = Buffer.alloc(4);
  sum.writeUInt32BE(crc32(named));
  return Buffer.concat([length, named, sum]);
}

// A test picture as a PNG, each pixel the color `paint` gives it.
export function png(width: number, height: number, paint: (column: number, row: number) => Color): Buffer {
  const rowBytes = width * 3 + 1;
  const raw = Buffer.alloc(rowBytes * height);
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) raw.set(paint(column, row), row * rowBytes + 1 + column * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([signature, chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}

export const white = png(1280, 720, () => [255, 255, 255]);
export const black = png(1280, 720, () => [0, 0, 0]);

// Serves `picture` in place of a sample title's wide picture, such as "b-glasshouse".
export async function showWide(page: Page, sample: string, picture: Buffer): Promise<void> {
  await page.route(`**/${sample}-*.webp`, (route) => route.fulfill({ body: picture, contentType: "image/png" }));
}

// A picture's address as a slot asks for it: its link, at one of the server's widths. Links have no characters a
// pattern reads as its own.
export const sizedLink = (link: string) => new RegExp(`${link}\\?w=(300|600|1920)$`);
