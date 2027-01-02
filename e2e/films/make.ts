// Makes the player's test films with ffmpeg: a test pattern and tones, nothing copied.
// VP9 and Opus play in both promised browsers, including Playwright's Firefox.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("./out/", import.meta.url));
const seconds = 30;
const languages = [
  { code: "en", name: "English", tone: 440 },
  { code: "fr", name: "Français", tone: 660 },
];

function ffmpeg(args: string[], cwd = out) {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args], { cwd, stdio: "inherit" });
}

function subtitles(language: { code: string; name: string }): string {
  const cues = Array.from({ length: seconds / 2 }, (_, index) => {
    const start = index * 2;
    return `00:00:${pad(start)}.000 --> 00:00:${pad(start + 2)}.000\n${language.name} subtitle ${index + 1}`;
  });
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

const picture = ["-f", "lavfi", "-i", `testsrc2=s=320x180:r=24:d=${seconds}`];
const tone = (hertz: number) => ["-f", "lavfi", "-i", `sine=frequency=${hertz}:duration=${seconds}`];
const vp9 = ["-c:v", "libvpx-vp9", "-b:v", "150k", "-g", "48", "-keyint_min", "48", "-deadline", "realtime"];
const opus = ["-c:a", "libopus", "-b:a", "32k", "-ac", "2"];

function hlsRendition(folder: string, inputs: string[], codec: string[]) {
  mkdirSync(join(out, "hls", folder), { recursive: true });
  ffmpeg([
    ...inputs, ...codec,
    "-f", "hls", "-hls_time", "2", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4",
    "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", "seg%d.m4s", "index.m3u8",
  ], join(out, "hls", folder));
}

function makeFile() {
  mkdirSync(join(out, "file"), { recursive: true });
  ffmpeg([...picture, ...tone(440), "-map", "0:v", "-map", "1:a", ...vp9, ...opus, "film.webm"], join(out, "file"));
  for (const language of languages) writeFileSync(join(out, "file", `${language.code}.vtt`), subtitles(language));
  // The same picture and sound in MP4, as the fake server sends a film as it is, with subtitles of its own inside,
  // one marked default and one forced.
  ffmpeg([
    "-i", "film.webm", "-i", "en.vtt", "-i", "fr.vtt", "-map", "0", "-map", "1", "-map", "2", "-c", "copy", "-c:s", "mov_text",
    "-disposition:s:0", "default", "-disposition:s:1", "forced", "-movflags", "+faststart", "film.mp4",
  ], join(out, "file"));
}

// A film whose own clock starts at 2 s, as some files do: red until 12 s on that clock, then blue, so a test can
// tell which part shows. WebM, as Firefox plays an MP4 that starts late from the wrong place.
function makeLateFile() {
  const colors = `color=c=red:s=64x64:r=24:d=10[early];color=c=blue:s=64x64:r=24:d=${seconds - 10}[late];[early][late]concat=n=2:v=1:a=0,format=yuv420p[picture]`;
  ffmpeg([
    "-filter_complex", colors, ...tone(440), "-map", "[picture]", "-map", "0:a", ...vp9, ...opus,
    "-output_ts_offset", "2", "late.webm",
  ], join(out, "file"));
}

function makeStream() {
  hlsRendition("video", picture, [...vp9, "-an"]);
  for (const language of languages) {
    hlsRendition(`audio-${language.code}`, tone(language.tone), [...opus, "-vn"]);
    mkdirSync(join(out, "hls", `subtitles-${language.code}`), { recursive: true });
    writeFileSync(join(out, "hls", `subtitles-${language.code}`, "cues.vtt"), subtitles(language));
    writeFileSync(join(out, "hls", `subtitles-${language.code}`, "index.m3u8"), [
      "#EXTM3U", "#EXT-X-VERSION:3", `#EXT-X-TARGETDURATION:${seconds}`, "#EXT-X-PLAYLIST-TYPE:VOD",
      `#EXTINF:${seconds}.0,`, "cues.vtt", "#EXT-X-ENDLIST", "",
    ].join("\n"));
  }
  const media = languages.flatMap((language) => [
    `#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="${language.name}",LANGUAGE="${language.code}",DEFAULT=${language.code === "en" ? "YES" : "NO"},AUTOSELECT=YES,URI="audio-${language.code}/index.m3u8"`,
    `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="subtitles",NAME="${language.name}",LANGUAGE="${language.code}",DEFAULT=NO,AUTOSELECT=NO,URI="subtitles-${language.code}/index.m3u8"`,
  ]);
  writeFileSync(join(out, "hls", "master.m3u8"), [
    "#EXTM3U", "#EXT-X-VERSION:7", ...media,
    `#EXT-X-STREAM-INF:BANDWIDTH=200000,RESOLUTION=320x180,FRAME-RATE=24.000,CODECS="vp09.00.10.08,opus",AUDIO="audio",SUBTITLES="subtitles"`,
    "video/index.m3u8", "",
  ].join("\n"));
}

// The fake server's converted stream, laid out as jellyscale's: one stream of the picture and its sound in
// fragmented MP4, numbered segments and an init segment. It starts 2 s into the film, at a key frame.
function convertedStream(name: string, args: string[]) {
  const folder = join(out, "converted", name);
  mkdirSync(folder, { recursive: true });
  ffmpeg([
    ...args,
    "-f", "hls", "-hls_time", "2", "-hls_playlist_type", "vod", "-hls_segment_type", "fmp4",
    "-hls_fmp4_init_filename", "init.mp4", "-hls_segment_filename", "%d.mp4", "index.m3u8",
  ], folder);
}

// p is what plays at first and p1 what the server moves to: half the size, so a test can tell which one shows.
function makeConvertedStreams() {
  convertedStream("p", ["-ss", "2", "-i", join(out, "file", "film.webm"), "-c", "copy"]);
  // Made from p, so both keep one clock: ffmpeg 6.1 seeks copied sound and re-encoded picture 2 s apart.
  convertedStream("p1", ["-i", "../p/index.m3u8", "-vf", "scale=160:90", ...vp9, "-c:a", "copy"]);
}

// The same film as separate streams: v is p's picture and a0 its sound, cut from the same file; a1 and a2 are two other
// sounds. A sound ends a little before or after the picture, as a film's may.
function makeSeparateStreams() {
  const film = ["-ss", "2", "-i", join(out, "file", "film.webm")];
  convertedStream("v", [...film, "-map", "0:v", "-c", "copy"]);
  convertedStream("a0", [...film, "-map", "0:a", "-c", "copy", "-t", "27.8"]);
  convertedStream("a1", [...tone(660), ...opus, "-t", "28.3"]);
  convertedStream("a2", [...tone(880), ...opus, "-t", "28"]);
}

const outputs = ["hls/master.m3u8", "file/film.mp4", "file/late.webm", "converted/p/index.m3u8", "converted/p1/index.m3u8", "converted/a2/index.m3u8"];
const made = outputs.every((path) => existsSync(join(out, path)));
if (made && !process.argv.includes("--force")) process.exit(0);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });
makeFile();
makeLateFile();
makeStream();
makeConvertedStreams();
makeSeparateStreams();
