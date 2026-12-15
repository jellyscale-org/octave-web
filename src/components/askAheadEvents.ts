import type { FocusEvent, PointerEvent, TouchEvent } from "react";
import { askAhead, askAheadPause, stopAskingAhead } from "../data/askAhead.ts";

// A link to a title's page names its title in `data-ask-ahead`. Resting the pointer or focus on one for a pause asks
// for its title ahead, and leaving it first, or before its turn comes, asks for nothing. A tap asks as the finger
// lifts; a touch that moves is a swipe, and asks for nothing.

interface Card {
  link: Element;
  titleId: string;
}

function cardAt(target: EventTarget | null): Card | undefined {
  if (!(target instanceof Element)) return undefined;
  const link = target.closest("[data-ask-ahead]");
  const titleId = link?.getAttribute("data-ask-ahead");
  if (!link || !titleId) return undefined;
  return { link, titleId };
}

// The card the pointer or focus is on, from the start of its pause until it is left.
let resting: (Card & { timer: number }) | undefined;

function rest(target: EventTarget | null): void {
  const card = cardAt(target);
  if (card?.link === resting?.link) return;
  stopResting();
  if (!card) return;
  const timer = window.setTimeout(() => {
    // A card gone, as when it was chosen, is no longer wanted ahead.
    if (card.link.isConnected) askAhead(card.titleId);
  }, askAheadPause);
  resting = { ...card, timer };
}

function stopResting(): void {
  if (!resting) return;
  window.clearTimeout(resting.timer);
  stopAskingAhead(resting.titleId);
  resting = undefined;
}

// Moving within the card being rested on is not leaving it.
function leave(from: EventTarget | null, to: EventTarget | null): void {
  const left = cardAt(from)?.link;
  if (left === undefined || left !== resting?.link || cardAt(to)?.link === left) return;
  stopResting();
}

// How far a finger may drift and still tap, as Android's touch slop of 8 dp, in CSS pixels.
const touchSlop = 10;

let touched: (Card & { x: number; y: number }) | undefined;

export const askAheadEvents = {
  onPointerOver(event: PointerEvent) {
    if (event.pointerType !== "touch") rest(event.target);
  },
  onPointerOut(event: PointerEvent) {
    if (event.pointerType !== "touch") leave(event.target, event.relatedTarget);
  },
  onFocus(event: FocusEvent) {
    rest(event.target);
  },
  onBlur(event: FocusEvent) {
    leave(event.target, event.relatedTarget);
  },
  onTouchStart(event: TouchEvent) {
    const card = cardAt(event.target);
    const touch = event.touches[0];
    touched = card && touch && event.touches.length === 1 ? { ...card, x: touch.clientX, y: touch.clientY } : undefined;
  },
  onTouchMove(event: TouchEvent) {
    const touch = event.touches[0];
    if (!touched || !touch) return;
    if (Math.hypot(touch.clientX - touched.x, touch.clientY - touched.y) > touchSlop) touched = undefined;
  },
  onTouchEnd() {
    if (touched) askAhead(touched.titleId);
    touched = undefined;
  },
  onTouchCancel() {
    touched = undefined;
  },
};
