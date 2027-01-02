import { Fragment, useEffect, useId, useLayoutEffect, useState, type KeyboardEvent } from "react";
import { words } from "../words.ts";
import type { AudioChoice, AudioRow } from "./audioChoices.ts";
import type { PlayerTrack, Tracks } from "./engine.ts";
import type { UnmetNotes } from "./languageHints.ts";
import { fullHeightQuery, Popover } from "./Popover.tsx";

const off = "off";

function Choices({ name, heading, unmet, options, chosen, onChoose }: {
  name: string;
  heading: string;
  // What the profile's language asked for that the film can't give, said under the heading.
  unmet?: string;
  options: readonly (AudioRow & { readonly description?: string })[];
  chosen: string;
  onChoose: (id: string) => void;
}) {
  const ids = useId();
  return (
    <div className="player-choices" role="group" aria-labelledby={`player-${name}`} aria-describedby={unmet ? `${ids}-unmet` : undefined} data-list={name}>
      <p className="player-choices__heading" id={`player-${name}`}>{heading}</p>
      {/* A menu allows no status inside it, so the line is plain text the group describes, and the menu's live note
          below says it once when it comes. */}
      {unmet && <p className="player-choices__unmet" id={`${ids}-unmet`}>{unmet}</p>}
      {options.map((option, index) => {
        const note = option.note ? `${ids}-${index}-note` : undefined;
        const about = option.description ? `${ids}-${index}-about` : undefined;
        const detail = option.detail ? `${ids}-${index}-detail` : undefined;
        const under = detail || note;
        return (
          <Fragment key={option.id}>
            <button
              className="player-choice"
              type="button"
              role="menuitemradio"
              aria-checked={option.id === chosen}
              aria-disabled={option.disabled || undefined}
              // A second line, a note or a description describes its row, so the row's name stays the track's.
              aria-labelledby={under ? `${ids}-${index}-name` : undefined}
              aria-describedby={[detail, note, about].filter(Boolean).join(" ") || undefined}
              tabIndex={-1}
              onClick={() => {
                if (!option.disabled) onChoose(option.id);
              }}
            >
              {under ? (
                <span className="player-choice__words">
                  <span className={detail ? "player-choice__speaker" : undefined} id={`${ids}-${index}-name`}>{option.label}</span>
                  {detail && <small className="player-choice__note" id={detail}>{option.detail}</small>}
                  {note && <small className="player-choice__note" id={note}>{option.note}</small>}
                </span>
              ) : option.label}
            </button>
            {about && <span id={about} hidden>{option.description}</span>}
          </Fragment>
        );
      })}
    </div>
  );
}

// The row whose pictures are on their way says so. Once they come its line stays, empty, so no row moves under a
// pointer or a finger until the menu closes.
function withLoadingLine(row: PlayerTrack, lateId: string | undefined, heldId: string | undefined): PlayerTrack {
  if (row.note !== undefined || row.id !== heldId) return row;
  return { ...row, note: row.id === lateId ? words["player.loading"]() : "\u00a0" };
}

// A sound that waits says so in place of its note. Every row that has said so keeps the line until the menu closes.
function withSoundLine(row: AudioRow, waitingId: string | undefined, held: readonly string[]): AudioRow {
  if (row.id === waitingId) return { ...row, note: words["player.loading"]() };
  if (row.note !== undefined || !held.includes(row.id)) return row;
  return { ...row, note: "\u00a0" };
}

// Down and Up move in a list; Right reaches Audio and Left returns to Subtitles, on the track in use.
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const item = event.target instanceof HTMLElement ? event.target.closest("[role=menuitemradio]") : null;
  const list = item?.closest("[data-list]");
  if (!item || !list) return;
  const items = [...list.querySelectorAll<HTMLElement>("[role=menuitemradio]")];
  const index = items.indexOf(item as HTMLElement);
  const lists = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-list]")];
  const other = lists[event.key === "ArrowRight" ? 1 : 0];
  const targets: Record<string, HTMLElement | null | undefined> = {
    ArrowDown: items[Math.min(items.length - 1, index + 1)],
    ArrowUp: items[Math.max(0, index - 1)],
    Home: items[0],
    End: items[items.length - 1],
    ArrowRight: other?.querySelector<HTMLElement>("[aria-checked=true]") ?? other?.querySelector<HTMLElement>("[role=menuitemradio]"),
    ArrowLeft: other?.querySelector<HTMLElement>("[aria-checked=true]") ?? other?.querySelector<HTMLElement>("[role=menuitemradio]"),
  };
  const target = targets[event.key];
  if (!target) return;
  event.preventDefault();
  target.focus();
  clearOfNote(target);
}

// The note stays in view at the menu's foot as the lists scroll, and the lists' headings at its top (tracks.css); a
// focused row either would cover scrolls clear of it, focus ring and all.
function clearOfNote(row: Element | null) {
  const menu = row?.closest(".player-menu");
  const note = menu?.querySelector(".player-tracks__note");
  if (!row?.matches("[role=menuitemradio]") || !menu || !note?.textContent) return;
  const style = getComputedStyle(row);
  const ring = parseFloat(style.outlineWidth) + parseFloat(style.outlineOffset);
  const place = row.getBoundingClientRect();
  const below = place.bottom + ring - note.getBoundingClientRect().top;
  if (below > 0) return menu.scrollBy({ top: below });
  const heading = row.closest("[data-list]")?.querySelector(".player-choices__heading");
  const above = (heading?.getBoundingClientRect().bottom ?? place.top) - (place.top - ring);
  if (above > 0) menu.scrollBy({ top: -above });
}

// Subtitles and audio: opens on its first row, with the tracks in use marked. A choice applies at once and the
// menu stays open, so both can be set in one visit; a server's track plays from where the film is in a new Play.
// Where a choice didn't load, what plays instead.
function notLoadedNote(tracks: Tracks): string | undefined {
  const failed = tracks.notLoaded;
  if (!failed) return undefined;
  const options = failed.kind === "audio" ? tracks.audio : tracks.subtitles;
  const playingId = failed.kind === "audio" ? tracks.audioId : tracks.subtitleId;
  const current = options.find((option) => option.id === playingId)?.label;
  if (current === undefined) return words["tracks.notLoadedOff"]({ choice: failed.choice });
  return words["tracks.notLoadedKeep"]({ choice: failed.choice, current });
}

// The ids of the failed rows, oldest first. A shut row stays marked for the rest of the play, so of rows first seen
// together one still open failed last.
function inOrderOfFailing(before: readonly string[], rows: readonly PlayerTrack[]): readonly string[] {
  const failed = rows.filter((row) => row.failed).sort((one, other) => Number(other.disabled ?? false) - Number(one.disabled ?? false));
  const ids = failed.map((row) => row.id);
  const still = before.filter((id) => ids.includes(id));
  return [...still, ...ids.filter((id) => !still.includes(id))];
}

export function TracksMenu({ tracks, audio, waitingSubtitle, refusedSubtitle, unmet, keptLine, onSubtitles, onAudio, onClose }: {
  tracks: Tracks;
  // The server's tracks, where a server plays the film, in place of the stream's own.
  audio: AudioChoice | undefined;
  // The picked subtitle that has waited long enough to say so.
  waitingSubtitle?: string;
  // The server refused the subtitle last picked, on the title page or in the menu: the menu's one status says so.
  refusedSubtitle?: boolean;
  unmet?: UnmetNotes;
  keptLine?: string;
  onSubtitles: (id: string | undefined) => void;
  onAudio: (id: string) => void;
  onClose: () => void;
}) {
  const lateId = waitingSubtitle ?? tracks.late?.id;
  const [heldId, setHeldId] = useState(lateId);
  if (lateId !== undefined && lateId !== heldId) setHeldId(lateId);
  const subtitles = [{ id: off, label: words["tracks.off"]() }, ...tracks.subtitles.map((row) => withLoadingLine(row, lateId, heldId))];
  const waitingId = audio?.waitingId;
  const [heldSounds, setHeldSounds] = useState<readonly string[]>([]);
  if (waitingId !== undefined && !heldSounds.includes(waitingId)) setHeldSounds([...heldSounds, waitingId]);
  const sounds = audio?.rows.map((row) => withSoundLine(row, waitingId, heldSounds)) ?? tracks.audio;
  const playingSound = audio ? audio.playingId : tracks.audioId;
  const refused = audio?.rows.find((row) => row.id === audio.refusedId);
  // A picked subtitle that didn't load says so under its row, as a refused sound does.
  const [failedBefore, setFailedBefore] = useState<readonly string[]>([]);
  const failedIds = inOrderOfFailing(failedBefore, tracks.subtitles);
  if (failedIds.join() !== failedBefore.join()) setFailedBefore(failedIds);
  const failedSubtitle = tracks.subtitles.find((row) => row.id === failedIds.at(-1));
  // The full-height sheet opens on the subtitle in use (the first track marked, as Subtitles comes first); the menu
  // and the narrow sheet open on the first row. Read once: a resize or a track arriving while open leaves focus
  // where it is.
  const [initialFocus] = useState(() => {
    // A row is marked unless Audio is the only list and no sound is marked yet.
    const marked = tracks.subtitles.length > 0 || playingSound !== undefined;
    const fullHeight = window.matchMedia(fullHeightQuery).matches;
    return fullHeight && marked ? "[role=menuitemradio][aria-checked=true]" : "[role=menuitemradio]";
  });
  const unmetLines = [unmet?.subtitles, unmet?.audio].filter(Boolean).join(" ");
  // Put in after the menu is there, so screen readers announce it as it arrives, even when it was true before the
  // menu opened.
  const spoken = refused ?? failedSubtitle;
  const said = spoken?.note ?? unmetLines;
  // Keyed by the row and by the sounds refused so far, so the same words about another row, or about another try, are
  // read out again.
  const about = `${spoken?.id} ${audio?.refusals}`;
  const [announced, setAnnounced] = useState({ about: "", said: "" });
  useEffect(() => setAnnounced({ about, said }), [about, said]);
  // The wait is said beside the rest, not in its place, so nothing already said is read out again when it ends.
  const [saidWaiting, setSaidWaiting] = useState<string>();
  useEffect(() => setSaidWaiting(waitingId), [waitingId]);
  // Of subtitles, only the viewer's own pick is spoken of. One said to be waiting is said to show once its lines are
  // in; one that doesn't load is said by its row.
  const [waited, setWaited] = useState<{ id: string; shown: boolean }>();
  if (waitingSubtitle !== undefined && (waited?.id !== waitingSubtitle || waited.shown)) setWaited({ id: waitingSubtitle, shown: false });
  if (waitingSubtitle === undefined && waited && !waited.shown && tracks.readySubtitleId === waited.id) setWaited({ ...waited, shown: true });
  const shownLabel = waited?.shown ? tracks.subtitles.find((row) => row.id === waited.id)?.label : undefined;
  const [saidSubtitle, setSaidSubtitle] = useState<string>();
  useEffect(() => setSaidSubtitle(waitingSubtitle), [waitingSubtitle]);
  const note = notLoadedNote(tracks) ?? (refusedSubtitle ? words["tracks.unavailable"]() : undefined);
  // Said after a choice, which has the focus: it stays in view.
  useLayoutEffect(() => clearOfNote(document.activeElement), [note]);
  return (
    <Popover name="tracks" label={words["heading.subtitlesAndAudio"]()} onClose={onClose} initialFocus={initialFocus} description={keptLine}>
      <div
        className="player-tracks"
        role="menu"
        aria-label={words["heading.subtitlesAndAudio"]()}
        onKeyDown={moveFocus}
      >
        {/* No subtitle to turn on leaves Off alone, which is no choice, unless it has a line to say. */}
        {(tracks.subtitles.length > 0 || unmet?.subtitles !== undefined) && (
          <Choices
            name="subtitles"
            heading={words["heading.subtitles"]()}
            unmet={unmet?.subtitles}
            options={subtitles}
            chosen={tracks.joinedSubtitleId ?? tracks.subtitleId ?? off}
            onChoose={(id) => onSubtitles(id === off ? undefined : id)}
          />
        )}
        {/* One sound is no choice, unless it has a line to say. */}
        {(sounds.length > 1 || unmet?.audio !== undefined) && (
          <Choices
            name="audio"
            heading={words["heading.audio"]()}
            unmet={unmet?.audio}
            options={sounds}
            chosen={playingSound ?? ""}
            onChoose={audio?.choose ?? onAudio}
          />
        )}
      </div>
      {/* Always there, so a choice that didn't load is read out when it is said. */}
      <p className="player-tracks__note" role="status">{note}</p>
      {/* A pick the server refused is said as well as shown under its row, where focus already is; inside the menu, as
          a modal sheet hides the rest of the page, and no status of its own, as the menu's one status is the note. */}
      <span className="visually-hidden" aria-live="polite">
        <span key={announced.about}>{announced.said}</span>
        {saidWaiting !== undefined && <span key={saidWaiting}>{words["player.loading"]()}</span>}
        {saidSubtitle !== undefined && <span key={`subtitle ${saidSubtitle}`}>{words["player.loading"]()}</span>}
        {shownLabel !== undefined && <span key={`shown ${waited?.id}`}>{words["player.lostSubtitles.showing"]({ track: shownLabel })}</span>}
      </span>
    </Popover>
  );
}
