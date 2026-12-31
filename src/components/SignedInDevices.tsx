import { useCallback, useEffect, useRef, useState, type ReactNode, type Ref } from "react";
import type { SignedInDevice } from "../contract/answers.ts";
import {
  deviceDatesLine,
  deviceName,
  deviceSignOutName,
  orderedDevices,
} from "../data/devices.ts";
import { sampleDevices } from "../data/sampleDevices.ts";
import { deviceAccount, fetchDeviceList, signOutDevice, subscribeDeviceAccount } from "../signIn/devices.ts";
import { useSession } from "../signIn/session.ts";
import { words } from "../words.ts";
import { DeviceSignOutDialog, type DeviceSignOutOutcome } from "./DeviceSignOutDialog.tsx";
import { Icon } from "./Icons.tsx";

// Vite replaces this at build time, so a release build drops the sample module entirely.
const useSample = import.meta.env.DEV || import.meta.env.VITE_SAMPLE_DATA === "true";

interface DevicesSectionProps {
  children: ReactNode;
  headingRef?: Ref<HTMLHeadingElement>;
}

function DevicesSection({ children, headingRef }: DevicesSectionProps) {
  return (
    <section className="settings__section" aria-labelledby="settings-devices-heading">
      <h2 className="settings__section-heading" id="settings-devices-heading" tabIndex={-1} ref={headingRef}>
        {words["heading.signedInDevices"]()}
      </h2>
      <p className="devices__intro">{words["devices.intro"]()}</p>
      {children}
    </section>
  );
}

interface DeviceListProps {
  devices: readonly SignedInDevice[];
  failures: ReadonlySet<string>;
  onSignOut: (device: SignedInDevice) => void;
  registerButton: (id: string, element: HTMLButtonElement | null) => void;
}

function DeviceList({ devices, failures, onSignOut, registerButton }: DeviceListProps) {
  const now = Date.now();
  return (
    <ul className="devices__list">
      {devices.map((device) => {
        const name = deviceName(device);
        const failed = failures.has(device.id);
        return (
          <li className="devices__row" key={device.id}>
            <div className="devices__words">
              {name !== undefined && <span className="devices__name">{name}</span>}
              {failed ? (
                <p className="error-line__words devices__failure" role="alert">
                  <Icon name="alert" />
                  <span>{words["devices.signOutFailed"]()}</span>
                </p>
              ) : (
                <p className="devices__dates">{deviceDatesLine(device, now)}</p>
              )}
            </div>
            {device.current ? (
              <span className="devices__this">{words["devices.thisDevice"]()}</span>
            ) : (
              <button
                className="button button--secondary devices__signout"
                type="button"
                aria-label={deviceSignOutName(device)}
                ref={(element) => registerButton(device.id, element)}
                onClick={() => onSignOut(device)}
              >
                {words["action.signOut"]()}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// The sample build keeps the invented devices the reference screen draws.
function SampleSignedInDevices() {
  const [devices, setDevices] = useState<readonly SignedInDevice[]>(() => orderedDevices(sampleDevices()));
  const [failures] = useState<ReadonlySet<string>>(() => new Set());
  const [confirming, setConfirming] = useState<SignedInDevice | null>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const heading = useRef<HTMLHeadingElement>(null);

  function registerButton(id: string, element: HTMLButtonElement | null) {
    if (element) buttons.current.set(id, element);
    else buttons.current.delete(id);
  }

  function focusAfter(id: string, removed: boolean) {
    const candidates = removed ? signOutCandidates(devices, id) : [id];
    const target = candidates.map((candidate) => buttons.current.get(candidate)).find((button) => button !== undefined);
    (target ?? heading.current)?.focus({ preventScroll: true });
  }

  return (
    <DevicesSection headingRef={heading}>
      <DeviceList devices={devices} failures={failures} onSignOut={setConfirming} registerButton={registerButton} />
      {confirming && (
        <DeviceSignOutDialog
          name={deviceName(confirming) ?? words["approve.device"]()}
          attempt={() => {
            const id = confirming.id;
            setDevices((current) => current.filter((device) => device.id !== id));
            window.requestAnimationFrame(() => focusAfter(id, true));
            return Promise.resolve({ kind: "removed" });
          }}
          onClose={(outcome) => {
            const id = confirming.id;
            setConfirming(null);
            if (outcome.kind === "canceled") window.requestAnimationFrame(() => focusAfter(id, false));
          }}
        />
      )}
    </DevicesSection>
  );
}

type Load =
  | { kind: "loading"; account: object }
  | { kind: "ready"; account: object; devices: readonly SignedInDevice[] }
  | { kind: "failed"; account: object };

type FocusTarget =
  | { kind: "id"; id: string }
  | { kind: "ids"; ids: readonly string[] }
  | { kind: "heading" };

function signOutCandidates(devices: readonly SignedInDevice[], removedId: string): string[] {
  const index = devices.findIndex((device) => device.id === removedId);
  if (index < 0) return [];
  const after = devices.slice(index + 1).filter((device) => !device.current && device.id !== removedId).map((device) => device.id);
  const before = devices.slice(0, index).filter((device) => !device.current).reverse().map((device) => device.id);
  return [...after, ...before];
}

function ServerSignedInDevices() {
  const session = useSession();
  const [load, setLoad] = useState<Load | null>(null);
  const [failures, setFailures] = useState<ReadonlySet<string>>(() => new Set());
  const [confirming, setConfirming] = useState<SignedInDevice | null>(null);
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  const [, setTick] = useState(0);
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const generation = useRef(0);
  const controller = useRef<AbortController | null>(null);
  const inFlight = useRef(new Set<string>());
  const loadRef = useRef(load);
  loadRef.current = load;

  // A key another tab writes, or a tab coming back to the front, checks whether the credential that fetched the
  // list is still this browser's own.
  useEffect(() => {
    const sync = () => setTick((count) => count + 1);
    const stop = subscribeDeviceAccount(sync);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      stop();
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, []);

  const fetchList = useCallback(async (account: object, showLoading: boolean): Promise<void> => {
    const mine = (generation.current += 1);
    controller.current?.abort();
    const ask = new AbortController();
    controller.current = ask;
    if (showLoading) setLoad({ kind: "loading", account });
    const result = await fetchDeviceList(ask.signal);
    if (mine !== generation.current || ask.signal.aborted) return;
    if (result.kind === "stale") {
      setTick((count) => count + 1);
      return;
    }
    if (result.kind === "ended") return;
    if (result.account !== account) {
      setTick((count) => count + 1);
      return;
    }
    if (result.kind === "failed") {
      setLoad({ kind: "failed", account });
      return;
    }
    setLoad({ kind: "ready", account, devices: orderedDevices(result.devices) });
  }, []);

  const account = deviceAccount();
  const signedIn = session.status === "signed-in";

  useEffect(() => {
    if (!signedIn || account === null) {
      generation.current += 1;
      controller.current?.abort();
      controller.current = null;
      setLoad(null);
      setConfirming(null);
      return;
    }
    setFailures(new Set());
    setConfirming(null);
    void fetchList(account, true);
    return () => controller.current?.abort();
  }, [signedIn, account, fetchList]);

  const shown = load !== null && account !== null && load.account === account ? load : null;
  const activeDialog = confirming !== null && shown?.kind === "ready" && shown.devices.some((device) => device.id === confirming.id)
    ? confirming
    : null;

  useEffect(() => {
    if (confirming === null || activeDialog !== null) return;
    setConfirming(null);
    // A cross-tab account change unmounts the dialog; keep focus in the section rather than on the page.
    setFocusTarget({ kind: "heading" });
  }, [confirming, activeDialog]);

  useEffect(() => {
    if (focusTarget === null || activeDialog !== null) return;
    if (focusTarget.kind === "heading") {
      heading.current?.focus({ preventScroll: true });
      setFocusTarget(null);
      return;
    }
    const ids = focusTarget.kind === "id" ? [focusTarget.id] : focusTarget.ids;
    for (const id of ids) {
      const button = buttons.current.get(id);
      if (button) {
        button.focus({ preventScroll: true });
        setFocusTarget(null);
        return;
      }
    }
    if (shown?.kind === "ready") {
      heading.current?.focus({ preventScroll: true });
      setFocusTarget(null);
    }
  }, [focusTarget, activeDialog, shown]);

  function registerButton(id: string, element: HTMLButtonElement | null) {
    if (element) buttons.current.set(id, element);
    else buttons.current.delete(id);
  }

  async function retryList() {
    if (retryingRef.current || account === null) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      await fetchList(account, false);
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  }

  function openDialog(device: SignedInDevice) {
    const bound = loadRef.current;
    if (bound?.kind !== "ready" || bound.account !== deviceAccount() || session.status !== "signed-in") {
      setTick((count) => count + 1);
      setConfirming(null);
      return;
    }
    setConfirming(device);
  }

  async function attemptSignOut(device: SignedInDevice, signal: AbortSignal): Promise<DeviceSignOutOutcome> {
    const bound = loadRef.current;
    if (bound?.kind !== "ready" || bound.account !== deviceAccount() || session.status !== "signed-in") {
      setTick((count) => count + 1);
      return { kind: "stale" };
    }
    if (inFlight.current.has(device.id)) return { kind: "busy" };
    inFlight.current.add(device.id);
    try {
      const outcome = await signOutDevice(bound.account, device.id, signal);
      if (signal.aborted) return { kind: "canceled" };
      if (outcome === "stale") {
        setTick((count) => count + 1);
        return { kind: "stale" };
      }
      if (outcome === "ended") return { kind: "ended" };
      const devices = bound.devices;
      if (outcome === "removed") {
        setLoad((current) => current?.kind === "ready" && current.account === bound.account
          ? { ...current, devices: current.devices.filter((item) => item.id !== device.id) }
          : current);
        setFailures((current) => {
          if (!current.has(device.id)) return current;
          const next = new Set(current);
          next.delete(device.id);
          return next;
        });
        setFocusTarget({ kind: "ids", ids: signOutCandidates(devices, device.id) });
        void fetchList(bound.account, false);
        return { kind: "removed" };
      }
      if (outcome === "refetched") {
        setFailures((current) => {
          if (!current.has(device.id)) return current;
          const next = new Set(current);
          next.delete(device.id);
          return next;
        });
        setFocusTarget({ kind: "ids", ids: signOutCandidates(devices, device.id) });
        void fetchList(bound.account, false);
        return { kind: "refetched" };
      }
      setFailures((current) => new Set(current).add(device.id));
      return { kind: "failed" };
    } finally {
      inFlight.current.delete(device.id);
    }
  }

  function body() {
    if (shown?.kind === "failed") {
      return (
        <div className="error-line devices__load-error">
          <p className="error-line__words" role="alert" tabIndex={-1}>
            <Icon name="alert" />
            <span>{words["error.loadDevices"]()}</span>
          </p>
          <button
            className="button button--secondary devices__retry"
            type="button"
            aria-disabled={retrying || undefined}
            onClick={retrying ? undefined : () => void retryList()}
          >
            {words["action.tryAgain"]()}
          </button>
        </div>
      );
    }
    if (shown?.kind !== "ready") {
      return <p className="visually-hidden" role="status">{words["state.loading"]()}</p>;
    }
    return (
      <DeviceList
        devices={shown.devices}
        failures={failures}
        onSignOut={openDialog}
        registerButton={registerButton}
      />
    );
  }

  return (
    <DevicesSection headingRef={heading}>
      {body()}
      {activeDialog && (
        <DeviceSignOutDialog
          name={deviceName(activeDialog) ?? words["approve.device"]()}
          attempt={(signal) => attemptSignOut(activeDialog, signal)}
          onClose={(outcome) => {
            const id = activeDialog.id;
            setConfirming(null);
            if (outcome.kind === "canceled" || outcome.kind === "failed" || outcome.kind === "busy") {
              setFocusTarget({ kind: "id", id });
            } else if (outcome.kind === "stale") {
              setFocusTarget({ kind: "heading" });
            }
          }}
        />
      )}
    </DevicesSection>
  );
}

export function SignedInDevices() {
  const session = useSession();
  if (useSample && session.status === "sample") return <SampleSignedInDevices />;
  if (session.status !== "signed-in") return <DevicesSection><p className="visually-hidden" role="status">{words["state.loading"]()}</p></DevicesSection>;
  return <ServerSignedInDevices />;
}
