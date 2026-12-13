import { useEffect, useRef } from "react";
import { Link } from "react-router";
import { searchOffered } from "../data/search.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

interface ShortcutRow {
  keys: readonly string[];
  // The keys are alternatives ("Space or K"), not a pair ("← →").
  orBetween?: boolean;
  word: string;
  // A key that types a character: hidden while single-key shortcuts are off.
  singleKey: boolean;
}

interface ShortcutGroup {
  name: string;
  rows: readonly ShortcutRow[];
}

// Every web shortcut in two groups, as the player and the pages share them.
function groupsFor(singleKeysOn: boolean, skipSeconds: number): ShortcutGroup[] {
  const anywhere: ShortcutRow[] = [];
  if (singleKeysOn && searchOffered) {
    anywhere.push({ keys: ["/"], word: words["search.fieldLabel"](), singleKey: true });
  }
  if (singleKeysOn) {
    anywhere.push({ keys: ["?"], word: words["shortcut.list"](), singleKey: true });
  }
  anywhere.push({ keys: ["Escape"], word: words["shortcut.escape"](), singleKey: false });

  const inPlayer: ShortcutRow[] = [
    { keys: singleKeysOn ? [words["action.space"](), "K"] : [words["action.space"]()], orBetween: singleKeysOn, word: words["shortcut.playPause"](), singleKey: false },
    { keys: singleKeysOn ? ["←", "→", "J", "L"] : ["←", "→"], word: words["shortcut.skip"]({ count: skipSeconds }), singleKey: false },
    { keys: ["↑", "↓"], word: words["shortcut.volume"](), singleKey: false },
  ];
  if (singleKeysOn) {
    inPlayer.push(
      { keys: ["M"], word: words["shortcut.mute"](), singleKey: true },
      { keys: ["F"], word: words["shortcut.fullScreen"](), singleKey: true },
      { keys: ["C"], word: words["shortcut.subtitles"](), singleKey: true },
      { keys: ["Shift+N"], word: words["action.nextEpisode"](), singleKey: true },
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

  useEffect(() => {
    dialog.current?.showModal();
    closeButton.current?.focus();
  }, []);

  return (
    <dialog
      ref={dialog}
      className="shortcuts-dialog"
      aria-labelledby="shortcuts-dialog-title"
      onClose={onClose}
      onClick={(event) => {
        // A click on the dialog itself can only be on its backdrop.
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
    >
      <div className="shortcuts-dialog__head">
        <h2 className="sheet__title" id="shortcuts-dialog-title">{words["heading.shortcuts"]()}</h2>
        <button
          className="icon-button shortcuts-dialog__close"
          type="button"
          ref={closeButton}
          aria-label={words["action.close"]()}
          onClick={() => dialog.current?.close()}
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
        {words["shortcut.singleKeyNoteLead"]()} <Link to="/settings" onClick={() => dialog.current?.close()}>{words["nav.settings"]()}</Link>.
      </p>
    </dialog>
  );
}
