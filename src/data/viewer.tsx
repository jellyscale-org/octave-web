import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { loadPreferences, savePreferences, subscribePreferences, type Preferences } from "./preferences.ts";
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
  // For what the page already carries: used at once, kept on this device where storage allows, with no error when it can't be.
  rememberPreference: <Key extends keyof Preferences>(key: Key, value: Preferences[Key]) => void;
  singleKeys: boolean;
}

const ViewerContext = createContext<ViewerValue | null>(null);

// Only the fixed viewing preferences survive a reload; sample viewing stays in memory,
// each person's apart, and none of it reads while signed out.
export function ViewerProvider({ children }: { children: ReactNode }) {
  const historyOf = useCurrentPerson()?.id ?? null;
  const person = historyOf ?? "";
  const [preferences, setPreferences] = useState<Preferences>(loadPreferences);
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

  const value = useMemo<ViewerValue>(() => {
    const own = (key: string) => `${person}\n${key}`;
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
        if (!savePreferences(next)) {
          setPreferenceError(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
          return false;
        }
        setPreferences(next);
        setPreferenceError(null);
        return true;
      },
      rememberPreference: (key, value) => {
        const next = { ...loadPreferences(), [key]: value };
        savePreferences(next);
        setPreferences((current) => ({ ...current, [key]: value }));
      },
      singleKeys: preferences.singleKeys,
    };
  }, [person, historyOf, preferences, preferenceError, watched, removed, cleared, say]);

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
