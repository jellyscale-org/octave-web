import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { words } from "../words.ts";
import { cantPlayWhy } from "./cantPlayVersions.ts";
import { Icon } from "./Icons.tsx";
import { useDismissOnOutsidePress } from "./menuDismiss.ts";
import { closeSheet, MenuPanel } from "./MenuPanel.tsx";
import { pointAround, type MenuPoint } from "./menuPlacement.ts";
import { useMenuSheet } from "./useMedia.ts";

interface CantPlayPillProps {
  // The title's name, heard before the pill's words as it is before Play's.
  title: string;
  // On a show's page, the episode Play would play: the server was asked about it alone, so the pill and its menu say so.
  episode?: string;
  reason: string | undefined;
}

// Stands in Play's place where no version can play here, and opens the reason.
export function CantPlayPill({ title, episode, reason }: CantPlayPillProps) {
  const asSheet = useMenuSheet();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  function close() {
    closeSheet(menu.current);
    setOpen(false);
    button.current?.focus({ preventScroll: true });
  }

  return (
    <>
      <button
        className="play-button play-button--cannot"
        type="button"
        ref={button}
        data-focus-key="title/primary"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        <Icon name="alert" />
        <span className="play-button__words">
          <span className="play-button__action">
            <span className="visually-hidden">{title}, </span>
            {words["title.cantPlay"]()}
            {episode && <span className="play-button__pause">,</span>}
          </span>
          {episode && <span className="play-button__detail">{episode}</span>}
        </span>
      </button>
      {open && (
        <ReasonMenu
          heading={episode ? words["title.cantPlayEpisode"]({ episode }) : words["title.cantPlay"]()}
          why={cantPlayWhy(reason)}
          menu={menu}
          asSheet={asSheet}
          anchor={() => pointAround(button.current)}
          onClose={close}
        />
      )}
    </>
  );
}

interface ReasonMenuProps {
  heading: string;
  why: string | undefined;
  menu: RefObject<HTMLDivElement | null>;
  asSheet: boolean;
  anchor: () => MenuPoint;
  onClose: () => void;
}

function ReasonMenu({ heading, why, menu, asSheet, anchor, onClose }: ReasonMenuProps) {
  const text = useRef<HTMLDivElement>(null);
  const reasonId = useId();

  // A sheet takes focus itself; the small panel is given it, so its words are read.
  useLayoutEffect(() => {
    if (!asSheet) text.current?.focus({ preventScroll: true });
  }, [asSheet]);
  useDismissOnOutsidePress(menu, asSheet, onClose);

  // A sheet closes on Escape and keeps Tab inside itself; the panel does neither on its own.
  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (asSheet || (event.key !== "Escape" && event.key !== "Tab")) return;
    event.preventDefault();
    onClose();
  }

  return (
    <MenuPanel menu={menu} asSheet={asSheet} name={heading} textId={reasonId} anchor={anchor} onKeyDown={onKeyDown} onClose={onClose}>
      <div className="menu__text" ref={text} tabIndex={-1}>
        {!asSheet && <h2>{heading}</h2>}
        <div id={reasonId}>
          {why && <p>{why}</p>}
          <p>{why ? words["title.cantPlayGoesBy"]() : words["title.cantPlayElsewhere"]()}</p>
        </div>
      </div>
    </MenuPanel>
  );
}
