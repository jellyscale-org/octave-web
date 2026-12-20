import { useCallback, useEffect, useRef, useState } from "react";
import { languageChoices, startLanguage } from "../data/languageChoices.ts";
import {
  keptOf,
  sameLanguages,
  subtitleModes,
  languagesOf,
  withAudio,
  withSubtitleLanguage,
  withSubtitles,
  type Languages,
  type SubtitleMode,
} from "../data/languagePreferences.ts";
import { languagesOffered, loadLanguages, saveLanguages } from "../signIn/languages.ts";
import { words } from "../words.ts";
import { ChoiceMenu, type Choice, type ChoiceFilter } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { ErrorLine, Placeholder } from "./States.tsx";

type Row = "audio" | "subtitles" | "subtitleLanguage";

// Where the film's own audio is chosen, in the one menu that lists languages.
const filmsDefaultId = "films-default";

type Load =
  // Asking whether this server keeps languages: nothing is drawn until it says.
  | { kind: "checking" }
  | { kind: "loading" }
  | { kind: "failed" }
  // This server keeps no languages: there is no section.
  | { kind: "not-offered" }
  | { kind: "ready" };

interface Pick {
  row: Row;
  next: Languages;
}

function subtitleWords(mode: SubtitleMode, language: string): string {
  if (mode === "off") return words["tracks.off"]();
  if (mode === "always") return words["settings.subtitlesAlways"]();
  return words["settings.subtitlesWhenNeeded"]({ language });
}

interface LanguageRowProps {
  label: string;
  menuName: string;
  value: string;
  choices: readonly Choice[];
  onPick: (id: string) => void;
  filter?: ChoiceFilter;
  failed: boolean;
}

// One row: its name at the start and a button naming the choice in use, which opens the menu of the others. A refused
// save says so beneath, and the row shows its earlier choice.
function LanguageRow({ label, menuName, value, choices, onPick, filter, failed }: LanguageRowProps) {
  return (
    <li className="languages__row">
      <span className="setting__label">{label}</span>
      <ChoiceMenu
        name={menuName}
        buttonName={words["settings.rowValue"]({ name: menuName, value })}
        className="languages__select"
        button={<><span>{value}</span><Icon name="down" /></>}
        choices={choices}
        onPick={onPick}
        filter={filter}
      />
      {failed && (
        <p className="settings__message languages__failure" role="alert">
          <Icon name="alert" />
          <span>{words["settings.languagesNotSaved"]()}</span>
        </p>
      )}
    </li>
  );
}

function languageFilter(name: string): ChoiceFilter {
  return { name, placeholder: words["settings.findLanguage"](), none: (text) => words["settings.noLanguageCalled"]({ text }) };
}

// Only the values are loading: the rows' names are there, with a block where each choice will be.
function LanguageSkeleton() {
  return (
    <ul className="languages" aria-hidden="true">
      {[words["settings.audio"](), words["settings.subtitles"]()].map((label) => (
        <li className="languages__row" key={label}>
          <span className="setting__label">{label}</span>
          <Placeholder className="languages__skeleton-row" />
        </li>
      ))}
    </ul>
  );
}

interface LanguageRowsProps {
  shown: Languages;
  failedRow: Row | null;
  onChange: (row: Row, next: Languages) => void;
}

function LanguageRows({ shown, failedRow, onChange }: LanguageRowsProps) {
  const start = startLanguage();
  const languages = languageChoices([shown.audio, shown.subtitleLanguage]);
  const labelOf = (code: string) => languages.find((language) => language.code === code)?.label ?? code;
  const subtitleLanguage = shown.subtitleLanguage ?? start;
  const audio = shown.audio === null ? words["settings.filmsDefault"]() : labelOf(shown.audio);
  return (
    <ul className="languages">
      <LanguageRow
        label={words["settings.audio"]()}
        menuName={words["settings.audioLanguage"]()}
        value={audio}
        choices={[
          { id: filmsDefaultId, label: words["settings.filmsDefault"](), selected: shown.audio === null, pinned: true },
          ...languages.map(({ code, label }) => ({ id: code, label, selected: code === shown.audio })),
        ]}
        onPick={(id) => onChange("audio", withAudio(shown, id === filmsDefaultId ? null : id))}
        filter={languageFilter(words["settings.findAudioLanguage"]())}
        failed={failedRow === "audio"}
      />
      <LanguageRow
        label={words["settings.subtitles"]()}
        menuName={words["settings.subtitles"]()}
        value={subtitleWords(shown.subtitles, labelOf(subtitleLanguage))}
        choices={subtitleModes.map((mode) => ({
          id: mode,
          label: subtitleWords(mode, labelOf(subtitleLanguage)),
          selected: mode === shown.subtitles,
        }))}
        onPick={(id) => onChange("subtitles", withSubtitles(shown, id as SubtitleMode, start))}
        failed={failedRow === "subtitles"}
      />
      {shown.subtitles !== "off" && (
        <LanguageRow
          label={words["settings.subtitleLanguage"]()}
          menuName={words["settings.subtitleLanguage"]()}
          value={labelOf(subtitleLanguage)}
          choices={languages.map(({ code, label }) => ({ id: code, label, selected: code === subtitleLanguage }))}
          onPick={(id) => onChange("subtitleLanguage", withSubtitleLanguage(shown, id))}
          filter={languageFilter(words["settings.findSubtitleLanguage"]())}
          failed={failedRow === "subtitleLanguage"}
        />
      )}
    </ul>
  );
}

// The profile's audio and subtitle languages, kept by the server for the profile on every device. A change is shown
// at once and saved; a save that fails puts the row back and says so.
export function LanguageSettings({ name }: { name: string }) {
  const [load, setLoad] = useState<Load>({ kind: "checking" });
  const [shown, setShown] = useState<Languages | null>(null);
  const [failedRow, setFailedRow] = useState<Row | null>(null);
  // How many times a load failed, so a failure tried again is said again.
  const [failures, setFailures] = useState(0);
  const [retrying, setRetrying] = useState(false);
  // What the server last confirmed, which a failed save returns the row to.
  const saved = useRef<Languages | null>(null);
  // One save at a time; a pick made while one is out waits, and only the latest waiting pick is sent.
  const saving = useRef(false);
  const waiting = useRef<Pick | null>(null);
  const asking = useRef<AbortController | null>(null);

  const ask = useCallback(async (first: boolean) => {
    asking.current?.abort();
    const { signal } = (asking.current = new AbortController());
    const offer = await languagesOffered(signal);
    if (signal.aborted) return;
    if (offer === "not-offered") return setLoad({ kind: "not-offered" });
    if (offer === "failed") return fail();
    // A retry keeps the error and its button in place until the answer comes.
    if (first) setLoad({ kind: "loading" });
    const kept = await loadLanguages(signal);
    if (signal.aborted) return;
    if (kept === null) return fail();
    const confirmed = languagesOf(kept, startLanguage());
    saved.current = confirmed;
    setShown(confirmed);
    setLoad({ kind: "ready" });

    function fail() {
      setFailures((count) => count + 1);
      setLoad({ kind: "failed" });
    }
  }, []);

  useEffect(() => {
    void ask(true);
    return () => asking.current?.abort();
  }, [ask]);

  if (load.kind === "checking" || load.kind === "not-offered") return null;

  async function retry() {
    if (retrying) return;
    setRetrying(true);
    await ask(false);
    setRetrying(false);
  }

  async function change(row: Row, next: Languages) {
    if (saved.current === null) return;
    if (shown !== null && sameLanguages(shown, next)) return;
    setFailedRow(null);
    setShown(next);
    if (saving.current) {
      waiting.current = { row, next };
      return;
    }
    saving.current = true;
    let pick: Pick | null = { row, next };
    while (pick) {
      const kept = await saveLanguages(keptOf(pick.next));
      if (kept === null) {
        waiting.current = null;
        saving.current = false;
        setShown(saved.current);
        setFailedRow(pick.row);
        return;
      }
      saved.current = languagesOf(kept, startLanguage());
      pick = waiting.current;
      waiting.current = null;
      if (pick === null) setShown(saved.current);
    }
    saving.current = false;
  }

  return (
    <section className="settings__section" aria-labelledby="settings-languages-heading" aria-busy={load.kind === "loading"}>
      <h2 className="settings__section-heading" id="settings-languages-heading">{words["settings.languages"]()}</h2>
      {load.kind === "loading" && <LanguageSkeleton />}
      {load.kind === "failed" && (
        <ErrorLine line={words["error.loadLanguages"]()} saying={failures}>
          <button
            className="button button--secondary"
            type="button"
            aria-disabled={retrying || undefined}
            onClick={() => void retry()}
          >
            {words["action.tryAgain"]()}
          </button>
        </ErrorLine>
      )}
      {load.kind === "ready" && shown !== null && (
        <>
          <LanguageRows shown={shown} failedRow={failedRow} onChange={(row, next) => void change(row, next)} />
          <p className="setting__help">{words["settings.languagesOwn"]({ name })}</p>
        </>
      )}
    </section>
  );
}
