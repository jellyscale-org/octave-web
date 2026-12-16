import { useEffect, useRef, useState } from "react";
import { words } from "../words.ts";

export type DeviceSignOutOutcome =
  | { kind: "canceled" }
  | { kind: "removed" }
  | { kind: "refetched" }
  | { kind: "failed" }
  | { kind: "stale" }
  | { kind: "ended" }
  | { kind: "busy" };

interface DeviceSignOutDialogProps {
  // The device's cleaned, isolated name.
  name: string;
  attempt: (signal: AbortSignal) => Promise<DeviceSignOutOutcome>;
  onClose: (outcome: DeviceSignOutOutcome) => void;
}

// The small confirmation for signing one device out: the approved words, Cancel first and focused, then Sign out
// in the text tone. While the request is out it stays open and a second press starts nothing.
export function DeviceSignOutDialog({ name, attempt, onClose }: DeviceSignOutDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const cancelButton = useRef<HTMLButtonElement>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);
  const controller = useRef<AbortController | null>(null);
  const running = useRef(false);
  const [waiting, setWaiting] = useState(false);

  useEffect(() => {
    dialog.current?.showModal();
    cancelButton.current?.focus();
    return () => controller.current?.abort();
  }, []);

  useEffect(() => {
    if (waiting) confirmButton.current?.focus({ preventScroll: true });
  }, [waiting]);

  function close(outcome: DeviceSignOutOutcome) {
    dialog.current?.close();
    onClose(outcome);
  }

  function cancel() {
    controller.current?.abort();
    controller.current = null;
    close({ kind: "canceled" });
  }

  async function confirm() {
    if (running.current) return;
    running.current = true;
    const ask = new AbortController();
    controller.current = ask;
    setWaiting(true);
    const outcome = await attempt(ask.signal);
    if (controller.current !== ask || ask.signal.aborted) return;
    controller.current = null;
    running.current = false;
    setWaiting(false);
    close(outcome);
  }

  return (
    <dialog
      ref={dialog}
      className="sheet confirm"
      aria-labelledby="device-sign-out-title"
      aria-describedby="device-sign-out-body"
      onCancel={(event) => {
        event.preventDefault();
        cancel();
      }}
    >
      <h2 className="sheet__title" id="device-sign-out-title">{words["devices.confirmTitle"]({ name })}</h2>
      <div className="confirm__body" id="device-sign-out-body">
        <p>{words["devices.confirmBody"]()}</p>
      </div>
      <div className="sheet__actions">
        <button className="button button--secondary" type="button" ref={cancelButton} onClick={cancel}>
          {words["action.cancel"]()}
        </button>
        <button
          className="button button--primary"
          type="button"
          ref={confirmButton}
          aria-disabled={waiting || undefined}
          onClick={() => {
            if (!waiting) void confirm();
          }}
        >
          {words["action.signOut"]()}
        </button>
      </div>
    </dialog>
  );
}
