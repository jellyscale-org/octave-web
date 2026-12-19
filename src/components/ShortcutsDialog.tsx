import { useEffect, useRef, type KeyboardEvent } from "react";
import { Link, useMatch } from "react-router";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

interface ShortcutRow {
  keys: readonly string[];
  // The keys are alternatives ("Space or K"), not a pair ("← →").
  orBetween?: boolean;
  word: string;
}

interface ShortcutGroup {
  name: string;
  rows: readonly ShortcutRow[];
}

// Every web shortcut in two groups, as the player and the pages share them.
function groupsFor(singleKeysOn: boolean, skipSeconds: number): ShortcutGroup[] {
  const anywhere: ShortcutRow[] = [];
  if (singleKeysOn) {
    anywhere.push({ keys: ["/"], word: words["nav.search"]() });
    anywhere.push({ keys: ["?"], word: words["shortcut.list"]() });
  }
  anywhere.push({ keys: ["Escape"], word: words["shortcut.escape"]() });

  const inPlayer: ShortcutRow[] = [
    { keys: singleKeysOn ? [words["action.space"](), "K"] : [words["action.space"]()], orBetween: singleKeysOn, word: words["shortcut.playPause"]() },
    { keys: ["←", "→"], word: words["shortcut.skip"]({ count: skipSeconds }) },
    { keys: ["↑", "↓"], word: words["shortcut.volume"]() },
  ];
  if (singleKeysOn) {
    inPlayer.push(
      { keys: ["M"], word: words["shortcut.mute"]() },
      { keys: ["F"], word: words["shortcut.fullScreen"]() },
      { keys: ["C"], word: words["shortcut.subtitles"]() },
      { keys: ["Shift+N"], word: words["action.nextEpisode"]() },
    );
  }

  return [
    { name: words["shortcut.anywhere"](), rows: anywhere },
    { name: words["shortcut.inPlayer"](), rows: inPlayer },
  ];
}

interface ShortcutsDialogProps {
  singleKeysOn: boolean;
  skipSeconds: number;
  onClose: () => void;
}

// The keyboard shortcuts dialog: centered on a scrim, Close focused, focus inside until it closes.
export function ShortcutsDialog({ singleKeysOn, skipSeconds, onClose }: ShortcutsDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  // Settings takes the player's place in history, so Back from Settings returns to where the player was opened.
  const fromPlayer = useMatch("/watch/:titleId") !== null;

  useEffect(() => {
    dialog.current?.showModal();
    closeButton.current?.focus();
  }, []);

  // Closing is synchronous: the closed state lands at once, never a task later, so a `?` pressed
  // right after Close opens the dialog again instead of being swallowed.
  function close() {
    onClose();
  }

  function keepTabInside(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") return;
    const stops = Array.from(dialog.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? []);
    const first = stops.at(0);
    const last = stops.at(-1);
    if (!first || !last) return;
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
      return;
    }
    if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={dialog}
      className="shortcuts-dialog"
      aria-labelledby="shortcuts-dialog-title"
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          close();
          return;
        }
        keepTabInside(event);
      }}
      onClick={(event) => {
        // A click on the dialog itself can only be on its backdrop.
        if (event.target === event.currentTarget) close();
      }}
    >
      <div className="shortcuts-dialog__head">
        <h2 className="sheet__title" id="shortcuts-dialog-title">{words["heading.shortcuts"]()}</h2>
        <button
          className="icon-button shortcuts-dialog__close"
          type="button"
          ref={closeButton}
          aria-label={words["action.close"]()}
          onClick={close}
        >
          <Icon name="close" />
        </button>
      </div>
      {groupsFor(singleKeysOn, skipSeconds).map((group) => (
        <div className="shortcuts-dialog__group" key={group.name}>
          <h3 className="shortcuts-dialog__group-name">{group.name}</h3>
          <dl className="shortcuts__list">
            {group.rows.map((row) => (
              <div key={row.word}>
                <dt>
                  {row.keys.map((key, index) => (
                    <span key={key}>
                      {index > 0 && row.orBetween && <span className="shortcuts-dialog__or"> or </span>}
                      <kbd>{key}</kbd>
                    </span>
                  ))}
                </dt>
                <dd>{row.word}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <p className="shortcuts-dialog__foot">
        {words["shortcut.singleKeyNoteLead"]()} <Link to="/settings" replace={fromPlayer} onClick={close}>{words["nav.settings"]()}</Link>.
      </p>
    </dialog>
  );
}
