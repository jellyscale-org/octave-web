// The fake's converted film as separate streams, as jellyscale's contract lays it out: the picture in v and each sound
// that can play in an a<n> of its own, named by the track's own id. The playback's other sounds need a new Play.
type Track = Record<string, unknown>;

// The film's first three sounds are made: a0, a1 and a2 (e2e/films).
const made = 3;
const groupId = "audio-opus";
const names: Record<string, string> = { eng: "English", fre: "French" };

export function isSeparatePart(stream: string): boolean {
  return stream === "v" || /^a\d$/.test(stream);
}

function sounds(tracks: readonly Track[]): Track[] {
  return tracks.filter((track) => track.kind === "audio").slice(0, made);
}

function nameOf(track: Track): string {
  const language = names[String(track.language)] ?? String(track.language);
  return track.commentary === true ? `${language} commentary` : `${language} (Stereo)`;
}

// As in the contract, a rendition's id is not its track's.
const renditionId = (track: Track) => `${String(track.id)}.opus`;

export function separateDeliveries(tracks: readonly Track[]) {
  const playable = sounds(tracks);
  return tracks.filter((track) => track.kind === "audio").map((track) => {
    if (!playable.includes(track)) return { trackId: track.id, delivery: "unavailable", fileOrder: null, reason: "not-yet" };
    const rendition = { hlsRenditionId: renditionId(track), groupId,name: nameOf(track), codec: "opus", channels: 2 };
    return { trackId: track.id, delivery: "separate-stream", fileOrder: null, reason: null, hlsRenditions: [rendition] };
  });
}

export function separatePlaylist(tracks: readonly Track[], selected: string, offset: number): string {
  const media = sounds(tracks).map((track, index) => {
    const isDefault = track.id === selected;
    const autoselect = isDefault || track.commentary !== true;
    const language = String(track.language).slice(0, 2);
    return `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="${groupId}",NAME="${nameOf(track)}",LANGUAGE="${language}",CHANNELS="2",` +
      `DEFAULT=${isDefault ? "YES" : "NO"},AUTOSELECT=${autoselect ? "YES" : "NO"},STABLE-RENDITION-ID="${renditionId(track)}",URI="a${index}/index.m3u8"`;
  });
  return [
    "#EXTM3U",
    "#EXT-X-VERSION:7",
    "#EXT-X-INDEPENDENT-SEGMENTS",
    ...(offset > 0 ? [`#EXT-X-START:TIME-OFFSET=${offset.toFixed(3)},PRECISE=YES`] : []),
    ...media,
    `#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=320x180,FRAME-RATE=24.000,CODECS="vp09.00.10.08,opus",AUDIO="${groupId}"`,
    "v/index.m3u8",
    "",
  ].join("\n");
}
