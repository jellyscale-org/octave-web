import { useCallback, useEffect, useRef, useState } from "react";
import { languageChoices, startLanguage } from "../data/languageChoices.ts";
import {
  keptOf,
  subtitleModes,
  languagesOf,
  withAudio,
  withSubtitleLanguage,
  withSubtitles,
  type Languages,
  type SubtitleMode,
} from "../data/languagePreferences.ts";
import { loadLanguages, saveLanguages } from "../signIn/languages.ts";
import { words } from "../words.ts";
import { ChoiceMenu, type Choice, type ChoiceFilter } from "./ChoiceMenu.tsx";
import { Icon } from "./Icons.tsx";
import { ErrorLine, Placeholder } from "./States.tsx";

type Row = "audio" | "subtitles" | "subtitleLanguage";

// Where the film's own audio is chosen, in the one menu that lists languages.
const filmsDefaultId = "films-default";

type Load =
  | { kind: "loading" }
  | { kind: "failed" }
  // This server keeps no languages: there is no section.
  | { kind: "not-offered" }
  | { kind: "ready" };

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
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [saved, setSaved] = useState<Languages | null>(null);
  const [shown, setShown] = useState<Languages | null>(null);
  const [failedRow, setFailedRow] = useState<Row | null>(null);
  // One save at a time: a pick made while one is out is not taken.
  const saving = useRef(false);
  const controller = useRef<AbortController | null>(null);

  const ask = useCallback(() => {
    controller.current?.abort();
    const { signal } = (controller.current = new AbortController());
    setLoad({ kind: "loading" });
    void loadLanguages(signal).then((answer) => {
      if (signal.aborted) return;
      if (answer.kind !== "ok") {
        setLoad({ kind: answer.kind });
        return;
      }
      const kept = languagesOf(answer.kept, startLanguage());
      setSaved(kept);
      setShown(kept);
      setLoad({ kind: "ready" });
    });
  }, []);

  useEffect(() => {
    ask();
    return () => controller.current?.abort();
  }, [ask]);

  if (load.kind === "not-offered") return null;

  async function change(row: Row, next: Languages) {
    if (saving.current || saved === null) return;
    saving.current = true;
    setFailedRow(null);
    setShown(next);
    const kept = await saveLanguages(keptOf(next));
    saving.current = false;
    if (kept === null) {
      setShown(saved);
      setFailedRow(row);
      return;
    }
    const confirmed = languagesOf(kept, startLanguage());
    setSaved(confirmed);
    setShown(confirmed);
  }

  return (
    <section className="settings__section" aria-labelledby="settings-languages-heading" aria-busy={load.kind === "loading"}>
      <h2 className="settings__section-heading" id="settings-languages-heading">{words["settings.languages"]()}</h2>
      {load.kind === "loading" && (
        <LanguageSkeleton />
      )}
      {load.kind === "failed" && (
        <ErrorLine line={words["error.loadLanguages"]()}>
          <button className="button button--secondary" type="button" onClick={ask}>{words["action.tryAgain"]()}</button>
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
