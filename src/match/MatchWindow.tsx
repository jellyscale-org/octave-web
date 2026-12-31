import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Sheet } from "../components/Sheet.tsx";
import type { MatchTitle } from "../components/useMatchWindow.tsx";
import { usePatience } from "../components/usePatience.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { cleanQuery } from "../data/search.ts";
import { searchNow, useSettledQuery } from "../data/searchResults.ts";
import { noteTitleChange } from "../data/titleChanges.ts";
import { cleanName } from "../data/untrusted.ts";
import { noteNotOperator } from "../signIn/session.ts";
import { words } from "../words.ts";
import { nameInSentence, onDisk, runningTime, seasonsAndEpisodes } from "./matchFacts.ts";
import { MatchField } from "./MatchField.tsx";
import { MatchMessage } from "./MatchMessage.tsx";
import { FailedState, PlainState, RowPlaceholders } from "./MatchStates.tsx";
import { ShownNow } from "./ShownNow.tsx";
import { answerSaid, Suggestions, type GoneRow } from "./Suggestions.tsx";
import { mayHaveChanged, type Choice } from "./titleMatch.ts";
import { useSuggestions, useTitleMatch } from "./useMatchAnswers.ts";
import { useMatchChange } from "./useMatchChange.ts";
import "./matchWindow.css";

interface MatchWindowProps {
  title: MatchTitle;
  onClose: () => void;
  // The title changed, in this window or after it closed: what it is shown as now.
  onChanged: (shownAs: { title?: string; year?: number }) => void;
}

// Told until the next step: above everything else in the window, or in the list where a row was.
type Notice =
  | { about: "changed" }
  // Focus goes to the row beside it.
  | { about: "gone"; row: GoneRow; besideId: string | undefined };

function refusedAs(answer: CatalogResult<unknown> | undefined, reason: string): boolean {
  return answer?.kind === "refused" && answer.reason === reason;
}

// The window an operator picks the right film or show in, for a title matched to the wrong one or to none.
export function MatchWindow({ title, onClose, onChanged }: MatchWindowProps) {
  const { kind } = title;
  const [text, setText] = useState("");
  const query = useSettledQuery(cleanQuery(text), true);
  const asked = useTitleMatch(title.id);
  const [openId, setOpenId] = useState<string>();
  const [goneIds, setGoneIds] = useState<readonly string[]>([]);
  const [notice, setNotice] = useState<Notice>();
  const [refusedChange, setRefusedChange] = useState(false);
  const patient = usePatience(asked.loading && !asked.answer && "match");
  const content = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const noticeLine = useRef<HTMLParagraphElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const lastFocused = useRef<Element>(null);

  const change = useMatchChange(title, {
    onDone: onClose,
    onChanged: (changed) => onChanged({ title: changed.currentMatch?.title ?? changed.name, year: changed.currentMatch?.year ?? changed.year ?? undefined }),
    onRead: asked.adopt,
    onRefused: refused,
  });
  // The one being changed to stays in view until what came of it has been dealt with, whatever a search finds.
  const held = change.busy || typeof change.attempt?.choice === "string" || notice?.about === "gone";
  const suggestions = useSuggestions(title.id, query, held);

  const match = asked.answer?.kind === "ok" ? asked.answer.value : undefined;
  const listed = suggestions.answered?.answer;
  const provider = cleanName(match?.providerName ?? "");
  const inUse = match?.currentMatch?.providerId;
  // The one in use is no suggestion, though a search that finds it says so.
  const rows = (listed?.kind === "ok" ? listed.value.suggestions : [])
    .filter(({ id }) => !goneIds.includes(id) && (suggestions.answered?.query !== "" || id !== inUse));

  function refused(reason: string, choice: Choice): boolean {
    if (reason === "operator-required") {
      setRefusedChange(true);
      return true;
    }
    if (reason === "match-changed") {
      startAgain();
      return true;
    }
    if (reason !== "match-not-found" || choice === null) return false;
    const at = rows.findIndex(({ id }) => id === choice);
    setGoneIds([...goneIds, choice]);
    setOpenId(undefined);
    const name = nameInSentence(rows[at]?.title, rows[at]?.year) ?? "";
    setNotice({ about: "gone", row: { id: choice, name, at }, besideId: (rows[at + 1] ?? rows[at - 1])?.id });
    return true;
  }

  // Someone else changed the title meanwhile: the match and the suggestions are both read again.
  function startAgain() {
    setText("");
    setOpenId(undefined);
    setNotice({ about: "changed" });
    asked.readAgain();
    suggestions.askAgain();
  }

  function type(typed: string) {
    setText(typed);
    setOpenId(undefined);
    setNotice(undefined);
    change.forget();
  }

  // Enter lets go of a choice that failed, to show what is typed.
  function searchTyped() {
    if (cleanQuery(text) !== suggestions.answered?.query) type(text);
    searchNow();
  }

  function toggle(id: string) {
    if (change.busy) return;
    setOpenId(openId === id ? undefined : id);
    setNotice(undefined);
    change.forget();
  }

  const blocked = refusedChange || refusedAs(asked.answer, "operator-required") || refusedAs(listed, "operator-required");
  const titleGone = refusedAs(asked.answer, "title-not-found") || refusedAs(listed, "title-not-found");
  const off = refusedAs(listed, "metadata-provider-not-configured");

  useLayoutEffect(() => {
    if (!blocked) return;
    noteNotOperator();
    closeButton.current?.focus();
  }, [blocked]);

  // The page behind says so itself.
  useEffect(() => {
    if (titleGone) noteTitleChange();
  }, [titleGone]);

  useLayoutEffect(() => {
    if (!notice) return;
    noticeLine.current?.scrollIntoView({ block: "nearest" });
    if (notice.about === "changed") return noticeLine.current?.focus();
    const beside = notice.besideId === undefined ? null : content.current?.querySelector<HTMLElement>(`[data-suggestion="${CSS.escape(notice.besideId)}"]`);
    const next = beside ?? field.current;
    // No further than it takes to show it, so what became of the row stays in view beside it.
    next?.focus({ preventScroll: true });
    next?.scrollIntoView({ block: "nearest" });
  }, [notice]);

  // What had focus went with an answer, as Try again does: focus stays in the window, on the first to choose.
  useLayoutEffect(() => {
    if (document.activeElement !== document.body || !lastFocused.current || lastFocused.current.isConnected) return;
    const dialog = content.current?.closest("dialog");
    (dialog?.querySelector<HTMLElement>("[data-suggestion]") ?? dialog?.querySelector("button"))?.focus();
  });

  const gone = notice?.about === "gone" ? notice.row : undefined;
  const close = <button className="button button--secondary" type="button" ref={closeButton} onClick={onClose}>{words["action.close"]()}</button>;

  function body(): ReactNode {
    if (blocked) {
      return (
        <>
          {match && <ShownNow kind={kind} match={match} suggested={suggestions.suggested} provider={provider} />}
          <div className="match__state">
            <MatchMessage lead={words["match.notAllowed"]()} rest={mayHaveChanged(title.id) ? words["match.unknown"]({ kind }) : words["match.notAllowedBody"]()} />
            {close}
          </div>
        </>
      );
    }
    if (!asked.answer) return patient && <RowPlaceholders />;
    if (!match) {
      return (
        <FailedState
          heading={words["match.notLoaded"]({ kind })}
          line={words["match.notLoadedBody"]()}
          saying={asked.answerId}
          asking={asked.loading}
          onRetry={asked.readAgain}
        />
      );
    }
    return (
      <>
        {notice?.about === "changed" && <MatchMessage lead={words["match.changedMeanwhile"]()} rest={words["match.changedMeanwhileBody"]()} messageRef={noticeLine} />}
        <ShownNow kind={kind} match={match} suggested={suggestions.suggested} provider={provider} change={change} noKey={off} />
        {off
          ? <PlainState heading={words["match.off"]()} line={words["match.offBody"]({ provider, address: window.location.host })}>{close}</PlainState>
          : (
            <>
              <MatchField text={text} fieldRef={field} waits={change.busy} onType={type} onSearch={searchTyped} onClose={onClose} />
              <Suggestions
                kind={kind}
                match={match}
                provider={provider}
                query={query}
                asked={suggestions}
                rows={rows}
                gone={gone}
                goneRef={noticeLine}
                openId={openId}
                change={change}
                onToggle={toggle}
              />
            </>
          )}
      </>
    );
  }

  const size = kind === "show" ? seasonsAndEpisodes(title.seasons, title.episodes) : runningTime(match?.runtimeMs);
  const name = match && onDisk(kind, match);
  const line = match && (
    <>
      {name}
      <span className="match__quiet">{name && size && " · "}{size && <span className="match__size">{size}</span>}</span>
    </>
  );
  const said = off ? words["match.off"]() : answerSaid(kind, suggestions, provider, rows.length + (gone ? 1 : 0));
  return (
    <Sheet title={words["match.choose"]({ kind })} place="window" line={line ?? null} onClose={onClose}>
      {() => (
        // Not a stop of its own for Tab, which some browsers make of all that scrolls: what is in it scrolls it.
        <div className="match" data-off={off ? "" : undefined} tabIndex={-1} ref={content} onFocus={(event) => { lastFocused.current = event.target; }}>
          <span className="visually-hidden" role="status">{match && !blocked && said}</span>
          {body()}
        </div>
      )}
    </Sheet>
  );
}
