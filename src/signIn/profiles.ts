import { useSyncExternalStore } from "react";
import { decodeProfile, decodeProfileList } from "../contract/answers.ts";
import type { Profile, ProfileList } from "../contract/models.ts";
import { callServer, type Answer } from "./client.ts";

// The profiles of the account this browser is signed in to, as the server lists them, oldest first. The server keeps
// which one this browser acts as, for every tab at once, so nothing of it is stored here: another tab learns of a
// switch by asking again when it comes into view.

export interface ProfileState {
  readonly list: readonly Profile[];
  // The one this browser acts as; null while signed out, or when the server marks none and lists none.
  readonly current: Profile | null;
  // A new sign-in to an account with two or more profiles asks who's watching before anything else shows.
  readonly askWho: boolean;
}

const empty: ProfileState = { list: [], current: null, askWho: false };
let state = empty;
let newSignIn = false;
const listeners = new Set<() => void>();

function set(next: ProfileState) {
  state = next;
  listeners.forEach((listener) => listener());
}

export function subscribeProfiles(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function profileState(): ProfileState {
  return state;
}

export function useProfiles(): ProfileState {
  return useSyncExternalStore(subscribeProfiles, profileState);
}

// The server marks exactly one current, but a list is read defensively: with none marked, the first is the one
// acted as; with several, the first of them.
function currentOf(list: readonly Profile[]): Profile | null {
  return list.find((profile) => profile.current) ?? list[0] ?? null;
}

// The list as the server answered it, or null when the answer can't be read.
export function readProfiles(body: unknown): ProfileList | null {
  try {
    return decodeProfileList(body);
  } catch {
    return null;
  }
}

// The next list adopted follows a new sign-in, which asks who's watching when there are two or more.
export function noteNewSignIn(): void {
  newSignIn = true;
}

// Asked again after this page last knew, as when it comes back from the back-forward cache, the server may act as
// another profile now: then Home opens afresh as that one, as after a switch.
export function adoptProfiles(listed: ProfileList): void {
  const askWho = newSignIn && listed.profiles.length >= 2;
  newSignIn = false;
  const current = currentOf(listed.profiles);
  if (state.current !== null && current !== null && current.id !== state.current.id) {
    openHomeAfresh();
    return;
  }
  set({ list: listed.profiles, current, askWho });
}

export function forgetProfiles(): void {
  newSignIn = false;
  set(empty);
}

// Home, drawn afresh as the profile now acted as: nothing the page holds in memory of the one before survives.
function openHomeAfresh() {
  window.history.replaceState(null, "", `${window.location.pathname}${window.location.search}#/`);
  window.location.reload();
}

// Chosen here: only the server's yes changes anything, and then Home opens as that profile.
export async function selectProfile(profile: { id: string }): Promise<"failed" | "selected"> {
  const answer = await callServer("selectProfile", { body: { profileId: profile.id } });
  if (answer.kind !== "ok") return "failed";
  openHomeAfresh();
  return "selected";
}

export type ProfileChange =
  | { kind: "done"; profile: Profile }
  | { kind: "refused"; reason: string }
  | { kind: "failed" };

function changeOf(answer: Answer): ProfileChange {
  if (answer.kind === "refused") return { kind: "refused", reason: answer.refusal.reason };
  if (answer.kind !== "ok") return { kind: "failed" };
  try {
    return { kind: "done", profile: decodeProfile(answer.body) };
  } catch {
    return { kind: "failed" };
  }
}

// A new profile starts empty, and this browser stays the profile it was.
export async function addProfile(name: string): Promise<ProfileChange> {
  const change = changeOf(await callServer("createProfile", { body: { name } }));
  if (change.kind === "done") set({ ...state, list: [...state.list, { ...change.profile, current: false }] });
  return change;
}

export async function renameProfile(profile: Profile, name: string): Promise<ProfileChange> {
  const change = changeOf(await callServer("renameProfile", { profileId: profile.id, body: { name } }));
  if (change.kind !== "done") return change;
  const renamed = { ...profile, name: change.profile.name };
  const list = state.list.map((listed) => (listed.id === profile.id ? renamed : listed));
  set({ ...state, list, current: state.current?.id === profile.id ? renamed : state.current });
  return change;
}

// Asked again whenever this tab comes into view: another tab may have switched the whole browser to another profile.
// A playback in progress keeps its profile, so the player is left alone: leaving it asks again.
let asking = false;

function onPlayer(): boolean {
  return window.location.hash.startsWith("#/watch/");
}

export async function checkElsewhere(): Promise<void> {
  if (asking || state.current === null || document.visibilityState !== "visible" || onPlayer()) return;
  asking = true;
  const answer = await callServer("listProfiles");
  asking = false;
  const listed = answer.kind === "ok" ? readProfiles(answer.body) : null;
  if (listed === null || state.current === null) return;
  const current = currentOf(listed.profiles);
  if (current !== null && current.id !== state.current.id) {
    openHomeAfresh();
    return;
  }
  set({ ...state, list: listed.profiles, current });
}

export function watchForSwitchElsewhere(): void {
  const check = () => void checkElsewhere();
  document.addEventListener("visibilitychange", check);
  // A window beside another stays in view while the other is used: coming back to it is the moment to ask.
  window.addEventListener("focus", check);
}

// Who's watching is answered with the profile already in use: nothing to ask the server.
export function stopAskingWho(): void {
  if (state.askWho) set({ ...state, askWho: false });
}
