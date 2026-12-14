import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { useLocation } from "react-router";
import { approvalRoute } from "../signIn/arrival.ts";
import { unreachableWords } from "../signIn/noticeWords.ts";
import { checkAfterRestore, hideForCache, holdRetries, signOutUnreachable, tryAgain, useSession, type SessionState } from "../signIn/session.ts";
import { words } from "../words.ts";
import { DeviceQuestion } from "./DeviceQuestion.tsx";
import { Icon } from "./Icons.tsx";
import { PlainHttp, SignedOut } from "./SignedOut.tsx";
import { SignOutConfirm } from "./SignOutConfirm.tsx";
import { FaintWordmark, WholeScreenError } from "./States.tsx";

// The browser's back-forward cache keeps a picture of the page: it is cleared before, and checked with the server after.
function useCheckOnRestore() {
  useEffect(() => {
    const onPageHide = () => flushSync(hideForCache);
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) flushSync(checkAfterRestore);
    };
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);
}

export function Frame({ children, className }: { children?: ReactNode; className?: string }) {
  return (
    <div className={className ? `who sign-in ${className}` : "who sign-in"}>
      <span className="who__brand" role="img" aria-label="Octave" />
      {children}
    </div>
  );
}

// Signed in here, but the server didn't answer as it should: the whole screen says so, with the wordmark alone above
// it and nothing of the person showing. The reason is read out as it appears, and Try again takes focus, so the way
// forward is one press away.
function CantCheck({ session }: { session: SessionState }) {
  const button = useRef<HTMLButtonElement>(null);
  const retrySignOutButton = useRef<HTMLButtonElement>(null);
  const [confirmingSignOut, setConfirmingSignOut] = useState(false);
  const notice = unreachableWords(session.notice ?? { kind: "no-answer" });

  useLayoutEffect(() => {
    button.current?.focus({ preventScroll: true });
  }, []);

  // An unconfirmed sign-out is said where it was tried, with its own Try again taking focus.
  useEffect(() => {
    if (session.signOutFailed) retrySignOutButton.current?.focus({ preventScroll: true });
  }, [session.signOutFailed]);

  // While the viewer is deciding whether to sign out, the screen stays as it is.
  useEffect(() => {
    holdRetries(confirmingSignOut);
    return () => holdRetries(false);
  }, [confirmingSignOut]);

  return (
    <Frame className="sign-in--error">
      <main className="sign-in__main sign-in__main--error" id="content">
        <FaintWordmark />
        <WholeScreenError title={notice.title} body={notice.body}>
          <button className="button button--primary" type="button" ref={button} onClick={tryAgain}>
            {words["action.tryAgain"]()}
          </button>
          <button className="button button--secondary" type="button" onClick={() => setConfirmingSignOut(true)}>
            {words["action.signOut"]()}
          </button>
        </WholeScreenError>
        {session.signOutFailed && (
          <div className="sign-in__message" role="alert">
            <p className="signed-out__notice-line">
              <Icon name="alert" />
              <span>{words["reason.octave.octave-failed.title"]()} {words["reason.octave.octave-failed.body"]()}</span>
            </p>
            <button className="button button--secondary" type="button" ref={retrySignOutButton} onClick={() => void signOutUnreachable()}>
              {words["action.tryAgain"]()}
            </button>
          </div>
        )}
      </main>
      {confirmingSignOut && (
        <SignOutConfirm
          shared={false}
          onCancel={() => setConfirmingSignOut(false)}
          onConfirm={() => {
            setConfirmingSignOut(false);
            void signOutUnreachable();
          }}
        />
      )}
    </Frame>
  );
}

// Nothing of anyone's shows until this browser is signed in, and asked whose device it is right after.
// Approving a TV signs in on its own page, shows nothing of the person, and asks whose device this is after its outcome.
export function SignInGate({ children }: { children: ReactNode }) {
  const session = useSession();
  const approving = useLocation().pathname === approvalRoute;
  useCheckOnRestore();

  if (session.status === "sample") return children;
  if (session.status === "signed-in") return session.askDevice && !approving ? <DeviceQuestion /> : children;
  if (session.status === "checking") return <Frame />;
  if (session.status === "unreachable") return <CantCheck session={session} />;
  if (approving) return session.status === "finishing" ? <Frame /> : children;
  if (!window.isSecureContext) return <PlainHttp />;
  return <SignedOut session={session} />;
}
