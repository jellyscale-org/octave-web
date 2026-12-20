import { useRef, useState, type FormEvent } from "react";
import { personWords } from "../data/personWords.ts";
import { nameProblem } from "../data/profileNames.ts";
import { renameProfile, useProfiles } from "../signIn/profiles.ts";
import { useSession } from "../signIn/session.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { LanguageSettings } from "./LanguageSettings.tsx";
import { PersonDisc } from "./TabBar.tsx";

// The profile in use, by its disc and name, heads the settings that are its own: its name, which Rename changes. A
// refusal says its sentence beneath the field, the name typed stays, and Rename tries again.
export function ProfileSettings() {
  const { current } = useProfiles();
  const { accountName } = useSession();
  const [name, setName] = useState(current?.name ?? "");
  const [problem, setProblem] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  // One rename at a time, even for two presses before the page draws again.
  const asking = useRef(false);
  if (!current) return null;
  const profile = current;

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (asking.current) return;
    asking.current = true;
    setRenaming(true);
    // Said again if it fails again, so a failure tried again is never silent.
    setProblem(null);
    const change = await renameProfile(profile, name);
    asking.current = false;
    setRenaming(false);
    if (change.kind === "done") {
      setName(change.profile.name);
      return;
    }
    const reason = change.kind === "refused" ? change.reason : null;
    setProblem(nameProblem(reason, name, words["profile.renameFailed"]()));
  }

  return (
    <>
      <p className="settings__group">
        <PersonDisc person={profile} />
        <bdi>{personWords(profile, accountName).name}</bdi>
      </p>
      <LanguageSettings key={profile.id} name={personWords(profile, accountName).name} />
      <section className="settings__section" aria-labelledby="settings-name-heading">
        <h2 className="settings__section-heading" id="settings-name-heading">
          <label htmlFor="settings-name">{words["profile.name"]()}</label>
        </h2>
        <form className="settings__name" noValidate onSubmit={(event) => void rename(event)}>
          <input
            className="profile-field"
            id="settings-name"
            type="text"
            autoComplete="off"
            value={name}
            aria-invalid={problem !== null || undefined}
            aria-describedby={problem !== null ? "settings-name-problem" : undefined}
            onChange={(event) => setName(event.target.value)}
          />
          <button className="button button--secondary" type="submit" aria-disabled={renaming || undefined}>
            {words["action.rename"]()}
          </button>
        </form>
        {problem !== null && (
          <p className="settings__message" id="settings-name-problem" role="alert">
            <Icon name="alert" />
            <span>{problem}</span>
          </p>
        )}
      </section>
      <p className="settings__group">{words["settings.thisBrowser"]()}</p>
    </>
  );
}
