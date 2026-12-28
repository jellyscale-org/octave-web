import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Sheet } from "../components/Sheet.tsx";
import type { MatchTitle } from "../components/useMatchWindow.tsx";
import { usePatience } from "../components/usePatience.ts";
import type { CatalogResult } from "../data/catalog.ts";
import { cleanQuery } from "../data/search.ts";
import { useSettledQuery } from "../data/searchResults.ts";
import { noteTitleChange } from "../data/titleChanges.ts";
import { cleanName } from "../data/untrusted.ts";
import { noteNotOperator } from "../signIn/session.ts";
import { words } from "../words.ts";
import { nameInSentence, onDisk, runningTime, seasonsAndEpisodes } from "./matchFacts.ts";
import { MatchField } from "./MatchField.tsx";
import { MatchMessage } from "./MatchMessage.tsx";
import { FailedState, PlainState, RowPlaceholders } from "./MatchStates.tsx";
import { ShownNow } from "./ShownNow.tsx";
import { answerSaid, Suggestions } from "./Suggestions.tsx";
import type { Choice } from "./titleMatch.ts";
import { useSuggestions, useTitleMatch } from "./useMatchAnswers.ts";
import { useMatchChange } from "./useMatchChange.ts";
import "./matchWindow.css";

interface MatchWindowProps {
  title: MatchTitle;
  onClose: () => void;
  // The title changed, in this window or after it closed: what it is shown as now.
  onChanged: (shownAs: { title?: string; year?: number }) => void;
}

// What stands above everything else in the window until the next step.
type Banner =
  | { about: "changed" }
  // The provider has this one no longer; focus goes to the row after it.
  | { about: "gone"; name: string; nextId: string | undefined };

function refusedAs(answer: CatalogResult<unknown> | undefined, reason: string): boolean {
  return answer?.kind === "refused" && answer.reason === reason;
}

// The window an operator picks the right film or show in, for a title matched to the wrong one or to none.
export function MatchWindow({ title, onClose, onChanged }: MatchWindowProps) {
  const { kind } = title;
  const [text, setText] = useState("");
  const query = useSettledQuery(cleanQuery(text), true);
  const asked = useTitleMatch(title.id);
  const suggestions = useSuggestions(title.id, query);
  const [openId, setOpenId] = useState<string>();
  const [goneIds, setGoneIds] = useState<readonly string[]>([]);
  const [banner, setBanner] = useState<Banner>();
  const [refusedChange, setRefusedChange] = useState(false);
  const patient = usePatience(asked.loading && !asked.answer && "match");
  const content = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const bannerLine = useRef<HTMLParagraphElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const lastFocused = useRef<Element>(null);

  const match = asked.answer?.kind === "ok" ? asked.answer.value : undefined;
  const listed = suggestions.answered?.answer;
  const provider = cleanName(match?.providerName ?? "");
  const inUse = match?.currentMatch?.providerId;
  // The one in use is no suggestion, though a search that finds it says so.
  const rows = (listed?.kind === "ok" ? listed.value.suggestions : [])
    .filter(({ id }) => !goneIds.includes(id) && (suggestions.answered?.query !== "" || id !== inUse));

  const change = useMatchChange(title, {
    onChanged: (changed) => {
      onClose();
      onChanged({ title: changed.currentMatch?.title ?? changed.name, year: changed.currentMatch?.year ?? changed.year ?? undefined });
    },
    onRead: asked.adopt,
    onRefused: refused,
  });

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
    setBanner({ about: "gone", name: nameInSentence(rows[at]?.title, rows[at]?.year) ?? "", nextId: rows[at + 1]?.id });
    return true;
  }

  // Someone else changed the title meanwhile: the match and the suggestions are both read again.
  function startAgain() {
    setText("");
    setOpenId(undefined);
    setBanner({ about: "changed" });
    asked.readAgain();
    suggestions.askAgain();
  }

  function type(typed: string) {
    setText(typed);
    setOpenId(undefined);
    setBanner(undefined);
    change.forget();
  }

  function toggle(id: string) {
    if (change.busy) return;
    setOpenId(openId === id ? undefined : id);
    setBanner(undefined);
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
    if (!banner) return;
    bannerLine.current?.scrollIntoView({ block: "nearest" });
    if (banner.about === "changed") return bannerLine.current?.focus();
    const next = banner.nextId === undefined ? null : content.current?.querySelector<HTMLElement>(`[data-suggestion="${CSS.escape(banner.nextId)}"]`);
    (next ?? field.current)?.focus();
  }, [banner]);

  // What had focus went with an answer, as Try again does: focus stays in the window, on the first to choose.
  useLayoutEffect(() => {
    if (document.activeElement !== document.body || !lastFocused.current || lastFocused.current.isConnected) return;
    const dialog = content.current?.closest("dialog");
    (dialog?.querySelector<HTMLElement>("[data-suggestion]") ?? dialog?.querySelector("button"))?.focus();
  });

  function bannerWords(): ReactNode {
    if (!banner) return null;
    if (banner.about === "changed") return <MatchMessage lead={words["match.changedMeanwhile"]()} rest={words["match.changedMeanwhileBody"]()} messageRef={bannerLine} />;
    return <MatchMessage key={banner.name} lead={words["match.gone"]({ provider, name: banner.name })} rest={words["match.goneBody"]()} messageRef={bannerLine} />;
  }

  const close = <button className="button button--secondary" type="button" ref={closeButton} onClick={onClose}>{words["action.close"]()}</button>;

  function body(): ReactNode {
    if (blocked) {
      return (
        <>
          {match && <ShownNow kind={kind} match={match} suggested={suggestions.suggested} provider={provider} />}
          <div className="match__state">
            <MatchMessage lead={words["match.notAllowed"]()} rest={words["match.notAllowedBody"]()} />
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
        {bannerWords()}
        <ShownNow kind={kind} match={match} suggested={suggestions.suggested} provider={provider} change={change} />
        {off
          ? <PlainState heading={words["match.off"]()} line={words["match.offBody"]({ provider, address: window.location.host })}>{close}</PlainState>
          : (
            <>
              <MatchField text={text} fieldRef={field} waits={change.busy} onType={type} onClose={onClose} />
              <Suggestions
                kind={kind}
                match={match}
                provider={provider}
                query={query}
                asked={suggestions}
                rows={rows}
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
  const said = off ? words["match.off"]() : answerSaid(suggestions, provider, rows.length);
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
