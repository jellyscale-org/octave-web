import type { BitmapCueManifest } from "../contract/models.ts";
import { readManifest } from "./bitmapManifest.ts";
import type { MediaScope } from "./linkGuard.ts";
import { ask, SubtitlesFailed, type Patience } from "./patientFetch.ts";

// Asking the server for a picture subtitle's list of cues and its pictures.

const largestListBytes = 8 * 1024 * 1024;
const largestPackBytes = 16 * 1024 * 1024;

export async function fetchManifest(scope: MediaScope, link: string, patience: Patience): Promise<BitmapCueManifest> {
  const body = await ask(scope, link, largestListBytes, patience);
  try {
    return readManifest(JSON.parse(new TextDecoder().decode(body)));
  } catch {
    throw new SubtitlesFailed("failed");
  }
}

// A window's pictures lie beside the list of cues.
export async function fetchPack(scope: MediaScope, listLink: string, window: number, patience: Patience): Promise<Uint8Array<ArrayBuffer>> {
  const address = new URL(`windows/${window}.pack`, new URL(listLink, scope.link)).href;
  return new Uint8Array(await ask(scope, address, largestPackBytes, patience));
}
