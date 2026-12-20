import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  loadBrowseChoices,
  loadPreferences,
  saveBrowseChoices,
  savePreferences,
  subscribeBrowseChoices,
  subscribePreferences,
  type BrowseChoices,
  type Preferences,
} from "./preferences.ts";
import { withChoice, type HeldChoices } from "./heldChoices.ts";
import { useCurrentPerson } from "./people.ts";
import { words } from "../words.ts";

export interface ViewerValue {
  // Whose history shows: nobody's while signed out.
  historyOf: string | null;
  isWatched: (key: string, initial?: boolean) => boolean;
  hasPlace: (key: string, initial?: boolean) => boolean;
  isOnContinue: (key: string, initial: boolean) => boolean;
  mark: (key: string, watched: boolean) => void;
  remove: (key: string) => void;
  clear: (key: string) => void;
  notify: (message: string) => void;
  preferences: Readonly<Preferences>;
  preferenceError: string | null;
  setPreference: <Key extends keyof Preferences>(key: Key, value: Preferences[Key]) => boolean;
  // How Films and Shows are listed, for the profile showing: each profile's own, kept in this browser.
  choices: Readonly<BrowseChoices>;
  setChoice: <Key extends keyof BrowseChoices>(key: Key, value: BrowseChoices[Key]) => boolean;
  // For what the page already carries: used at once, kept on this device where storage allows, with no error when it can't be.
  rememberChoice: <Key extends keyof BrowseChoices>(key: Key, value: BrowseChoices[Key]) => void;
  singleKeys: boolean;
}

const ViewerContext = createContext<ViewerValue | null>(null);

// Only the fixed viewing preferences survive a reload; sample viewing stays in memory,
// each person's apart, and none of it reads while signed out.
export function ViewerProvider({ children }: { children: ReactNode }) {
  const historyOf = useCurrentPerson()?.id ?? null;
  const person = historyOf ?? "";
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);
  // The choices read for one profile: another profile showing reads its own, before anything draws them.
  const [held, setHeld] = useState<HeldChoices>(() => ({ profile: historyOf, choices: loadBrowseChoices(historyOf) }));
  let current = held;
  if (held.profile !== historyOf) {
    current = { profile: historyOf, choices: loadBrowseChoices(historyOf) };
    setHeld(current);
  }
  const choices = current.choices;
  const [preferenceError, setPreferenceError] = useState<string | null>(null);
  const [watched, setWatched] = useState<Record<string, boolean>>({});
  const [removed, setRemoved] = useState<Record<string, boolean>>({});
  const [cleared, setCleared] = useState<Record<string, boolean>>({});
  // Each toast is a new one, even with the same words as the last: it is said again and stays its full time.
  const [toast, setToast] = useState<{ message: string; id: number } | null>(null);
  const say = useCallback((message: string) => setToast((last) => ({ message, id: (last?.id ?? 0) + 1 })), []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => subscribePreferences((latest) => {
    setPreferences(latest);
    setPreferenceError(null);
  }), []);

  useEffect(() => subscribeBrowseChoices(() => {
    setHeld({ profile: historyOf, choices: loadBrowseChoices(historyOf) });
    setPreferenceError(null);
  }), [historyOf]);

  const value = useMemo<ViewerValue>(() => {
    const own = (key: string) => `${person}\n${key}`;
    const refuse = () => {
      setPreferenceError(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
      return false;
    };
    return {
      historyOf,
      isWatched: (key, initial) => (historyOf ? watched[own(key)] ?? initial ?? false : false),
      hasPlace: (key, initial) => (historyOf && !cleared[own(key)] ? initial ?? false : false),
      isOnContinue: (key, initial) => (historyOf && !removed[own(key)] ? initial : false),
      mark: (key, next) => {
        setWatched((current) => ({ ...current, [own(key)]: next }));
        say(next ? words["toast.markedWatched"]() : words["toast.markedNotWatched"]());
      },
      remove: (key) => {
        setRemoved((current) => ({ ...current, [own(key)]: true }));
        say(words["toast.removedFromContinue"]());
      },
      clear: (key) => {
        setCleared((current) => ({ ...current, [own(key)]: true }));
        say(words["toast.clearedPlace"]());
      },
      notify: say,
      preferences,
      preferenceError,
      setPreference: (key, value) => {
        const next = { ...loadPreferences(), [key]: value };
        if (!savePreferences(next)) return refuse();
        setPreferences(next);
        setPreferenceError(null);
        return true;
      },
      choices,
      setChoice: (key, value) => {
        const next = { ...loadBrowseChoices(historyOf), [key]: value };
        if (!saveBrowseChoices(historyOf, next)) return refuse();
        setHeld({ profile: historyOf, choices: next });
        setPreferenceError(null);
        return true;
      },
      rememberChoice: (key, value) => {
        saveBrowseChoices(historyOf, { ...loadBrowseChoices(historyOf), [key]: value });
        setHeld((latest) => withChoice(latest, historyOf, key, value));
      },
      singleKeys: preferences.singleKeys,
    };
  }, [person, historyOf, preferences, choices, preferenceError, watched, removed, cleared, say]);

  return (
    <ViewerContext.Provider value={value}>
      {children}
      {toast && <p className="toast" role="status" key={toast.id}>{toast.message}</p>}
    </ViewerContext.Provider>
  );
}

export function useViewer(): ViewerValue {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error("ViewerProvider is missing");
  return viewer;
}
