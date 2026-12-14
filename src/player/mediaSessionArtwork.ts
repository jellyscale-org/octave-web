import { fetchPosterBlob } from "../signIn/client.ts";

// The picture's bytes come through the app's own client, so the browser never asks for an artwork address by
// itself. The blob address the system is given holds no server address, credential or media link.
export async function artworkAddress(picture: string | undefined): Promise<string | undefined> {
  if (picture === undefined) return undefined;
  const bytes = await fetchPosterBlob(picture);
  return bytes === undefined ? undefined : URL.createObjectURL(bytes);
}
