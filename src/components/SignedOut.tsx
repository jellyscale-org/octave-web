import { useLayoutEffect, useRef } from "react";
import { noticeWords } from "../signIn/noticeWords.ts";
import { startSignIn, type SessionState } from "../signIn/session.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { FaintWordmark } from "./States.tsx";

// Nobody signed in: "Sign in" with this server's address beneath, what happened last, what happens next, then Sign in
// alone, which goes straight to the server's sign-in page. The server gives no name, so the address stands for it.
// Only a press leaves.
export function SignedOut({ session }: { session: SessionState }) {
  const signIn = useRef<HTMLButtonElement>(null);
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
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    signIn.current?.focus({ preventScroll: true, focusVisible: false });
  }, []);

  return (
    <div className="signed-out">
      <main className="signed-out__main" id="content">
        <h1 className="signed-out__title">{words["signIn.headingUnnamed"]()}</h1>
        <p className="signed-out__address" id="signed-out-address" dir="ltr">{window.location.host}</p>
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
      </main>
      <FaintWordmark />
    </div>
  );
}
