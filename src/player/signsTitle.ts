// Whether a subtitle's title says it holds only signs, songs or forced words, read as the server reads it. A full track
// that adds them, as "Full + Signs" or "English (with Signs)", is not one.
// shortcut: this repeats the server's reading; drop it with the title page's guess.

const signs = "(?:signs|songs)";
const listed = `${signs}(?:\\W+(?:and|or|signs|songs))*`;
const dialogue = "(?:dialogue|dialogues|dialog)";
const denied = "(?:non|no|without|not)";

const plus = new RegExp(`(\\w+)\\W*\\+\\W*${signs}\\b`, "g");
const besidePlus = ["signs", "songs", "forced", "karaoke", "lyrics", "op", "ed", "typeset"];
// What the title says it lacks or only adds, and a "full" that speaks of the signs themselves.
const leftOut = new RegExp([
  `\\b${denied}\\W+(?:(?:full|complete)\\W+)*(?:${dialogue}|${listed})\\b`,
  `\\b(?:with|including|incl|plus)\\W+${listed}\\b`,
  `\\b${listed}\\W+included\\b`,
  `\\b${dialogue}\\W+free\\b`,
  `\\b(?:full|complete) +(?=${signs}\\b)`,
].join("|"), "g");
// A note in brackets on the sound the signs go with.
const dialogueNote = new RegExp(`[([](?![^)\\]]*\\b${signs}\\b)[^)\\]]*\\b${dialogue}\\b[^)\\]]*[)\\]]`, "g");
const bracketed = /[([][^)\]]*[)\]]/g;
const fullAdded = /(?:\band\W+|&\W*)(?:full|complete)\b|\b(?:full|complete)\W+(?:subtitles|subs)\b/;

const has = (text: string, words: string) => new RegExp(`\\b${words}\\b`).test(text);

// The title in lower case, each letter outside English one that \w knows, and "w/" spelled out.
function plain(title: string): string {
  return title.toLowerCase().replaceAll("_", "-").replace(/[^\P{L}a-z]/gu, "x").replace(/\bw\//g, "with ");
}

function saysOnlySigns(title: string): boolean {
  if (has(title.replace(new RegExp(`\\b${denied}\\W+sdh\\b`, "g"), ""), "sdh") || has(title, "all\\W+text")) return false;
  if ([...title.matchAll(plus)].some(([, beside = ""]) => !besidePlus.includes(beside))) return false;
  const said = title.replace(leftOut, "");
  const spoken = has(said.replace(bracketed, ""), signs) ? said.replace(dialogueNote, "") : said;
  const first = said.search(new RegExp(`\\b${signs}\\b`));
  return first >= 0 && !has(spoken, dialogue) && !has(said.slice(0, first), "(?:full|complete)") && !fullAdded.test(said.slice(first));
}

export function signsTitle(title: string): boolean {
  const text = plain(title);
  return has(text.replace(new RegExp(`\\b${denied}\\W+forced\\b`, "g"), ""), "forced") || saysOnlySigns(text);
}
