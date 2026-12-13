import { useLayoutEffect, useRef, useState } from "react";
import { noticeWords } from "../signIn/noticeWords.ts";
import { startSignIn, type SessionState } from "../signIn/session.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { FaintWordmark } from "./States.tsx";

// Nobody signed in: "Sign in" with this server's address beneath, what happened last, what happens next, then Sign in
// alone, which goes straight to the server's sign-in page. The server gives no name, so the address stands for it.
// Only a press leaves.
// The address typed for another server, as the origin to open: what was typed, with an https address
// assumed unless one was given. Null when it does not look like an address.
function addressOrigin(typed: string): string | null {
  const candidate = typed.trim();
  if (!candidate || /\s/.test(candidate)) return null;
  try {
    const parsed = new URL(candidate.includes("://") ? candidate : `https://${candidate}`);
    if (!parsed.hostname || (!parsed.hostname.includes(".") && parsed.hostname !== "localhost")) return null;
    return parsed.origin;
  } catch {
    return null;
  }
}

export function SignedOut({ session }: { session: SessionState }) {
  const signIn = useRef<HTMLButtonElement>(null);
  const addressField = useRef<HTMLInputElement>(null);
  const [typedAddress, setTypedAddress] = useState("");
  const [addressInvalid, setAddressInvalid] = useState(false);
  const busy = session.status === "leaving" || session.status === "finishing";
  const notice = session.notice ? noticeWords(session.notice) : null;
  const otherTab = session.otherTab && !busy;
  // Sign in is read with everything above it, in the order shown: on a page that opens with a notice, focus lands
  // on Sign in before a live region would speak.
  const describedBy = [
    "signed-out-address",
    notice && "signed-out-notice",
    otherTab && "signed-out-other-tab",
    !window.isSecureContext && "signed-out-plain-http",
    "signed-out-next",
  ]
    .filter(Boolean)
    .join(" ");

  // The one page that focuses a control as it opens, so Enter is enough: a stray press only starts signing in. The
  // ring waits for the keyboard.
  const addressStep = session.addressStep && !busy;

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    if (addressStep) addressField.current?.focus({ preventScroll: true });
    else signIn.current?.focus({ preventScroll: true, focusVisible: false });
  }, [addressStep]);

  function openTypedAddress() {
    const origin = addressOrigin(typedAddress);
    if (origin === null) {
      setAddressInvalid(true);
      addressField.current?.focus();
      return;
    }
    window.location.assign(`${origin}/`);
  }

  return (
    <div className="signed-out">
      <main className="signed-out__main" id="content">
        <h1 className="page-heading">{addressStep ? words["signIn.whereIsServer"]() : words["signIn.headingUnnamed"]()}</h1>
        {!addressStep && <p className="signed-out__address" id="signed-out-address" dir="ltr">{window.location.host}</p>}
        <div className="sign-in__notes signed-out__notes" role="status">
          {notice && (
            <div className="sign-in__message" id="signed-out-notice">
              <h2 className="sign-in__message-title signed-out__notice-line">
                <Icon name="alert" />
                {notice.title}
              </h2>
              <p>{notice.body}</p>
            </div>
          )}
          {otherTab && (
            <p className="sign-in__message signed-out__notice-line" id="signed-out-other-tab">
              <Icon name="alert" />
              {words["signIn.otherTab"]()}
            </p>
          )}
        </div>
        {!window.isSecureContext && (
          <div className="sign-in__message sign-in__message--warning signed-out__notes" id="signed-out-plain-http">
            <h2 className="sign-in__message-title signed-out__notice-line">
              <Icon name="alert" />
              {words["signIn.plainHttpTitle"]()}
            </h2>
            <p>{words["signIn.plainHttpBody"]()}</p>
          </div>
        )}
        {addressStep ? (
          <form
            className="signed-out__address-form"
            onSubmit={(event) => {
              event.preventDefault();
              openTypedAddress();
            }}
          >
            <label className="signed-out__address-label" htmlFor="signed-out-server-address">{words["signIn.addressLabel"]()}</label>
            <input
              className="signed-out__field"
              id="signed-out-server-address"
              ref={addressField}
              type="text"
              dir="ltr"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              value={typedAddress}
              aria-invalid={addressInvalid || undefined}
              aria-describedby={addressInvalid ? "signed-out-address-alert" : "signed-out-address-hint"}
              onChange={(event) => {
                setTypedAddress(event.target.value);
                setAddressInvalid(false);
              }}
            />
            {addressInvalid ? (
              <p className="sign-in__message signed-out__notice-line" id="signed-out-address-alert" role="alert">
                <Icon name="alert" />
                <span>{words["signIn.addressInvalid"]()}</span>
              </p>
            ) : (
              <p className="signed-out__address" id="signed-out-address-hint">{words["signIn.addressHint"]()}</p>
            )}
            <button className="button button--primary signed-out__button" type="submit">
              {words["action.continue"]()}
            </button>
          </form>
        ) : (
          <>
            <p className="signed-out__next" id="signed-out-next">{words["signIn.nobodyOnServerPage"]()}</p>
            <button
              className="button button--primary signed-out__button"
              type="button"
              ref={signIn}
              aria-disabled={busy}
              aria-describedby={describedBy}
              onClick={() => {
                if (!busy) void startSignIn();
              }}
            >
              {busy ? words["state.signingIn"]() : words["action.signIn"]()}
            </button>
          </>
        )}
      </main>
      <FaintWordmark />
    </div>
  );
}
