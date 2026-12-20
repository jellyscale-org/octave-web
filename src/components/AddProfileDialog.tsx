import { useEffect, useRef, useState, type FormEvent } from "react";
import type { Profile } from "../data/people.ts";
import { nameProblem } from "../data/profileNames.ts";
import { addProfile } from "../signIn/profiles.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";

interface AddProfileDialogProps {
  // The profile added, or null for Cancel; the viewer stays the profile they were either way.
  onClose: (added: Profile | null) => void;
}

// A name, and Add. A refusal says its sentence beneath the field, the name stays, and Add tries again.
export function AddProfileDialog({ onClose }: AddProfileDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // One add at a time, even for two presses before the page draws again.
  const asking = useRef(false);
  // Cancel while an add is out closes the dialog at once; the answer that comes after changes nothing here.
  const open = useRef(true);

  useEffect(() => {
    dialog.current?.showModal();
    field.current?.focus();
  }, []);

  function close(added: Profile | null) {
    if (!open.current) return;
    open.current = false;
    dialog.current?.close();
    onClose(added);
  }

  async function add(event: FormEvent) {
    event.preventDefault();
    if (asking.current) return;
    asking.current = true;
    setAdding(true);
    // Said again if it fails again, so a failure tried again is never silent.
    setProblem(null);
    const change = await addProfile(name);
    asking.current = false;
    if (!open.current) return;
    setAdding(false);
    if (change.kind === "done") {
      close(change.profile);
      return;
    }
    const reason = change.kind === "refused" ? change.reason : null;
    setProblem(nameProblem(reason, name, words["profile.addFailed"]()));
    field.current?.focus();
  }

  return (
    <dialog
      ref={dialog}
      className="sheet confirm"
      aria-labelledby="add-profile-title"
      aria-describedby="add-profile-body"
      onCancel={(event) => {
        event.preventDefault();
        close(null);
      }}
    >
      <form className="profile-form" noValidate onSubmit={(event) => void add(event)}>
        <h2 className="sheet__title" id="add-profile-title">{words["profile.add"]()}</h2>
        <p className="profile-form__body" id="add-profile-body">{words["profile.addBody"]()}</p>
        <label className="profile-form__label" htmlFor="add-profile-name">{words["profile.name"]()}</label>
        <input
          className="profile-field"
          id="add-profile-name"
          ref={field}
          type="text"
          autoComplete="off"
          value={name}
          aria-invalid={problem !== null || undefined}
          aria-describedby={problem !== null ? "add-profile-problem" : undefined}
          onChange={(event) => setName(event.target.value)}
        />
        {problem !== null && (
          <p className="confirm__problem" id="add-profile-problem" role="alert">
            <Icon name="alert" />
            <span>{problem}</span>
          </p>
        )}
        <div className="sheet__actions">
          <button className="button button--secondary" type="button" onClick={() => close(null)}>
            {words["action.cancel"]()}
          </button>
          <button className="button button--primary" type="submit" aria-disabled={adding || undefined}>
            {words["action.add"]()}
          </button>
        </div>
      </form>
    </dialog>
  );
}
