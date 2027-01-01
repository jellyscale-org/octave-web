import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router";
import { ChoiceMenu } from "../components/ChoiceMenu.tsx";
import { Icon } from "../components/Icons.tsx";
import { ProfileSettings } from "../components/ProfileSettings.tsx";
import { ShortcutsDialog } from "../components/ShortcutsDialog.tsx";
import { SignedInDevices } from "../components/SignedInDevices.tsx";
import { useFocusOnNavigate } from "../components/focus.ts";
import { backWord, useGoBack } from "../components/goBack.ts";
import { useTabBar } from "../components/TabBar.tsx";
import { usePictureLimit } from "../components/usePictureLimit.ts";
import { decodeIdentity } from "../contract/answers.ts";
import type { SkipStep } from "../data/preferences.ts";
import { useViewer } from "../data/viewer.tsx";
import { callServer } from "../signIn/client.ts";
import { useSession } from "../signIn/session.ts";
import { words } from "../words.ts";

const skipSteps: readonly SkipStep[] = [5, 10, 30];

interface SwitchSettingProps {
  id: string;
  label: string;
  help?: string;
  checked: boolean;
  onChange: () => void;
}

// The setting's name, the word On or Off, and the switch drawn after it; it acts in place.
function SwitchSetting({ id, label, help, checked, onChange }: SwitchSettingProps) {
  return (
    <li className="setting">
      <div className="setting__words">
        <span className="setting__label" id={`${id}-label`}>{label}</span>
        {help && <p className="setting__help" id={`${id}-help`}>{help}</p>}
      </div>
      <button
        className="switch"
        type="button"
        role="switch"
        aria-checked={checked}
        aria-labelledby={`${id}-label`}
        aria-describedby={help ? `${id}-help` : undefined}
        onClick={onChange}
      >
        <span className="switch__word">{checked ? words["state.on"]() : words["state.off"]()}</span>
        <span className="switch__track" aria-hidden="true"><span className="switch__thumb" /></span>
      </button>
    </li>
  );
}

function SavingError() {
  const viewer = useViewer();
  if (!viewer.preferenceError) return null;
  return (
    <p className="settings__message" role="alert">
      <Icon name="alert" />
      <span>{viewer.preferenceError}</span>
    </p>
  );
}

function PictureLimitSetting() {
  const { current, choices, pick } = usePictureLimit();
  const label = words["limit.name"]();
  return (
    <div className="picture-limit">
      <div className="languages__row">
        <span className="setting__label">{label}</span>
        <ChoiceMenu
          name={label}
          buttonName={words["settings.rowValue"]({ name: label, value: current })}
          className="languages__select"
          button={<><span>{current}</span><Icon name="down" /></>}
          choices={choices}
          onPick={pick}
        />
      </div>
      <p className="setting__help">{words["limit.note"]()}</p>
    </div>
  );
}

function PlaybackSettings() {
  const viewer = useViewer();
  return (
    <section className="settings__section" aria-labelledby="settings-playback-heading">
      <h2 className="settings__section-heading" id="settings-playback-heading">{words["heading.playback"]()}</h2>
      <fieldset className="skip-step">
        <legend className="setting__label">{words["settings.skipStep"]()}</legend>
        <div className="skip-step__pills">
          {skipSteps.map((seconds) => (
            <label className="skip-pill" key={seconds} data-checked={viewer.preferences.skipStep === seconds || undefined}>
              <input
                className="skip-pill__input"
                type="radio"
                name="skip-step"
                value={seconds}
                checked={viewer.preferences.skipStep === seconds}
                onChange={() => viewer.setPreference("skipStep", seconds)}
              />
              <span>{words["format.waitSeconds"]({ count: seconds })}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <PictureLimitSetting />
    </section>
  );
}

function KeyboardSettings() {
  const viewer = useViewer();
  const [showShortcuts, setShowShortcuts] = useState(false);
  const everyShortcut = useRef<HTMLButtonElement>(null);
  return (
    <section className="settings__section settings__keyboard" aria-labelledby="settings-keyboard-heading">
      <h2 className="settings__section-heading" id="settings-keyboard-heading">{words["heading.keyboard"]()}</h2>
      <ul className="settings__list">
        <SwitchSetting
          id="single-key"
          label={words["settings.singleKey"]()}
          help={words["settings.singleKeyHelp"]()}
          checked={viewer.preferences.singleKeys}
          onChange={() => viewer.setPreference("singleKeys", !viewer.preferences.singleKeys)}
        />
      </ul>
      {/* The way in that still works with single keys off: the list itself says what still does. */}
      <button
        className="button button--quiet settings__every-shortcut"
        type="button"
        ref={everyShortcut}
        onClick={() => setShowShortcuts(true)}
      >
        {words["settings.everyShortcut"]()}
      </button>
      {showShortcuts && (
        <ShortcutsDialog
          singleKeysOn={viewer.preferences.singleKeys}
          skipSeconds={viewer.preferences.skipStep}
          onClose={() => {
            flushSync(() => setShowShortcuts(false));
            everyShortcut.current?.focus({ preventScroll: true });
          }}
        />
      )}
    </section>
  );
}

// The bundled libraries and their licenses, as their own files give them.
const licenses: readonly string[] = [
  "Octave — GNU General Public License 3.0",
  "React — MIT",
  "React DOM — MIT",
  "React Router — MIT",
  "React Aria Components — Apache License 2.0",
  "hls.js — Apache License 2.0",
];

interface AboutDetails {
  release: string;
  contract: string;
}

function AboutSettings() {
  const viewer = useViewer();
  const session = useSession();
  const [details, setDetails] = useState<AboutDetails | null>(null);

  // The server's identity, asked of the server itself. A sample build has no server: its rows stay Unknown.
  useEffect(() => {
    if (session.status !== "signed-in") return;
    let live = true;
    void callServer("identity").then((answer) => {
      if (!live || answer.kind !== "ok") return;
      try {
        const identity = decodeIdentity(answer.body);
        const served = identity.versions.find((version) => version.version === "v1") ?? identity.versions.at(0);
        setDetails({
          release: identity.release,
          contract: served ? words["settings.contractVersion"]({ version: served.version }) : words["settings.unknown"](),
        });
      } catch {
        // An answer Octave doesn't understand leaves the rows Unknown, never a guess.
      }
    });
    return () => {
      live = false;
    };
  }, [session.status]);

  const unknown = words["settings.unknown"]();
  const rows = [
    { term: words["settings.octave"](), value: __OCTAVE_VERSION__ },
    { term: words["settings.jellyscale"](), value: details?.release ?? unknown },
    { term: words["settings.contract"](), value: details?.contract ?? unknown },
  ];

  async function copyDetails() {
    const text = rows.map((row) => `${row.term}: ${row.value}`).join("\n");
    try {
      await navigator.clipboard.writeText(text);
      viewer.notify(words["settings.copied"]());
    } catch {
      viewer.notify(`${words["reason.octave.octave-failed.title"]()} ${words["reason.octave.octave-failed.body"]()}`);
    }
  }

  return (
    <section className="settings__section" aria-labelledby="settings-about-heading">
      <h2 className="settings__section-heading" id="settings-about-heading">{words["settings.about"]()}</h2>
      <dl className="about__rows">
        {rows.map((row) => (
          <div className="about__row" key={row.term}>
            <dt>{row.term}</dt>
            <dd dir="auto">{row.value}</dd>
          </div>
        ))}
      </dl>
      <details className="about__more">
        <summary>{words["settings.licenses"]()}</summary>
        <ul className="about__licenses">
          {licenses.map((license) => (
            <li key={license}>{license}</li>
          ))}
        </ul>
      </details>
      <details className="about__more">
        <summary>{words["settings.credits"]()}</summary>
        <p className="about__credit">{words["credits.tmdbNotice"]()}</p>
      </details>
      <button className="button button--secondary about__copy" type="button" onClick={() => void copyDetails()}>
        {words["action.copyDetails"]()}
      </button>
      <p className="setting__help">{words["settings.copyDetailsHelp"]()}</p>
    </section>
  );
}

// Under 600 px Settings is pushed from the person's page, with Back to it in a top bar beside the title.
function SettingsBack() {
  const goBack = useGoBack("/account");
  const name = backWord("account");
  return (
    <Link className="icon-button settings__back" to="/account" aria-label={name} title={name} onClick={goBack}>
      <Icon name="back" />
    </Link>
  );
}

// An address that asks for the devices section opens there, once: the request then leaves the address, so Back and
// reload keep the viewer's own place.
function useOpenAtDevices(): boolean {
  const navigate = useNavigate();
  const asked = useSearchParams()[0].get("section") === "devices";
  useLayoutEffect(() => {
    if (!asked) return;
    const section = document.getElementById("settings-devices-heading");
    section?.scrollIntoView({ block: "start" });
    section?.focus({ preventScroll: true });
    void navigate("/settings", { replace: true });
  }, [asked, navigate]);
  return asked;
}

export function Settings() {
  const heading = useFocusOnNavigate(false, useOpenAtDevices());
  const narrow = useTabBar();
  return (
    <div className="settings">
      <div className="settings__bar">
        {narrow && <SettingsBack />}
        <h1 className="settings__heading" tabIndex={-1} ref={heading}>{words["heading.settings"]()}</h1>
      </div>
      <SavingError />
      <ProfileSettings />
      <PlaybackSettings />
      <KeyboardSettings />
      <SignedInDevices />
      <AboutSettings />
    </div>
  );
}
