import { useLayoutEffect, useRef } from "react";
import { noticeWords } from "../signIn/noticeWords.ts";
import { startSignIn, type SessionState } from "../signIn/session.ts";
import { words } from "../words.ts";
import { FaintWordmark } from "./States.tsx";

// Nobody signed in: "Sign in" with this server's address beneath, what happens next, what happened last, then Sign in
// alone, which goes straight to the server's sign-in page. The server gives no name, so the address stands for it.
// Only a press leaves.
export function SignedOut({ session }: { session: SessionState }) {
  const signIn = useRef<HTMLButtonElement>(null);
  const busy = session.status === "leaving" || session.status === "finishing";
  const notice = session.notice ? noticeWords(session.notice) : null;
  // What happened last and any warning are read with Sign in too: on a page that opens with them, focus lands on it
  // before a live region would speak.
  const describedBy = [notice && "signed-out-notice", !window.isSecureContext && "signed-out-plain-http", "signed-out-address", "signed-out-next"]
    .filter(Boolean)
    .join(" ");

  // The one page that focuses a control as it opens, so Enter is enough: a stray press only starts signing in.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    signIn.current?.focus({ preventScroll: true });
  }, []);

  return (
    <div className="signed-out">
      <main className="signed-out__main" id="content">
        <h1 className="signed-out__title">{words["signIn.headingUnnamed"]()}</h1>
        <p className="signed-out__address" id="signed-out-address" dir="ltr">{window.location.host}</p>
        <p className="signed-out__next" id="signed-out-next">{words["signIn.nobodyOnServerPage"]()}</p>
        <div className="sign-in__notes signed-out__notes" role="status">
          {notice && (
            <div className="sign-in__message" id="signed-out-notice">
              <h2 className="sign-in__message-title">{notice.title}</h2>
              <p>{notice.body}</p>
            </div>
          )}
          {session.otherTab && !busy && <p className="sign-in__message">{words["signIn.otherTab"]()}</p>}
        </div>
        {!window.isSecureContext && (
          <div className="sign-in__message sign-in__message--warning signed-out__notes" id="signed-out-plain-http">
            <h2 className="sign-in__message-title">{words["signIn.plainHttpTitle"]()}</h2>
            <p>{words["signIn.plainHttpBody"]()}</p>
          </div>
        )}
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
