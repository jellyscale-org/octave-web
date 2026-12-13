import { useLayoutEffect, useRef, type FormEvent, type ReactNode } from "react";
import { shortName } from "../data/untrusted.ts";
import { actionLabels, kindOf, notYet, outcomeWords, type Action, type Message, type Outcome } from "../pages/approveWords.ts";
import type { TvDevice } from "../signIn/tvApproval.ts";
import { words } from "../words.ts";
import { Icon } from "./Icons.tsx";
import { Frame } from "./SignIn.tsx";

// The approval pages, one narrow column under the wordmark. What the device says of itself is untrusted text:
// cleaned, shortened, isolated and shown only as text.

function spelled(code: string): string {
  return Array.from(code.replace("-", "")).join(" ");
}

function PlainPageWarning() {
  if (window.isSecureContext) return null;
  return (
    <div className="sign-in__message sign-in__message--warning">
      <h2 className="sign-in__message-title">{words["signIn.plainHttpTitle"]()}</h2>
      <p>{words["signIn.plainHttpBody"]()}</p>
    </div>
  );
}

function MessageBox({ message }: { message: Message }) {
  return (
    <div className="sign-in__notes" role="status">
      <div className="sign-in__message">
        <h2 className="sign-in__message-title">{message.lead ?? message.title}</h2>
        {message.lead !== undefined && <p>{message.title}</p>}
        {message.body !== undefined && <p>{message.body}</p>}
      </div>
    </div>
  );
}

export function Page({ heading, viewKey, children }: { heading?: string; viewKey: string; children?: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);

  // Each step and outcome is read as it appears: focus moves to its heading, so no single press answers.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    title.current?.focus({ preventScroll: true });
  }, [viewKey]);

  return (
    <Frame>
      <main className="sign-in__main" id="content" aria-busy={heading === undefined}>
        {heading !== undefined && <h1 className="who__title" tabIndex={-1} ref={title}>{heading}</h1>}
        {children}
      </main>
    </Frame>
  );
}

function OneButton({ label, busy, onPress }: { label: string; busy: boolean; onPress: () => void }) {
  return (
    <button className="button button--primary sign-in__button" type="button" aria-disabled={busy} onClick={() => !busy && onPress()}>
      {busy ? words["state.signingIn"]() : label}
    </button>
  );
}

export function TypeCode({ tries, code, alert, onCode }: { tries: number; code: string; alert: { title: string; body: string } | null; onCode: (typed: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  // The field takes focus as the page opens, so typing and Enter are enough.
  useLayoutEffect(() => {
    field.current?.focus({ preventScroll: true });
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCode(field.current?.value ?? "");
    field.current?.focus();
  }
  const lead = alert === null || alert.title.endsWith(".") ? alert?.title : `${alert.title}.`;
  return (
    <Page heading={words["approve.typeCodeTitle"]()} viewKey="type-code">
      <p className="sign-in__address">{words["approve.typeCodeBody"]()}</p>
      <form className="approve__form" noValidate onSubmit={submit}>
        <label className="approve__label" htmlFor="tv-code">{words["approve.typeCodeLabel"]()}</label>
        <input
          className="approve__field"
          id="tv-code"
          ref={field}
          defaultValue={code}
          type="text"
          autoComplete="off"
          autoCapitalize="characters"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="go"
          aria-invalid={tries > 0 || alert !== null}
          aria-describedby={alert !== null ? "tv-code-alert" : "tv-code-hint"}
        />
        {alert !== null ? (
          // A code the server refused: the heading and field stay, and the alert sits beneath the field.
          <p className="error-line__words approve__alert" id="tv-code-alert" role="alert">
            <Icon name="alert" />
            <span>
              <strong>{lead}</strong> {alert.body}
            </span>
          </p>
        ) : (
          /* A code that isn't eight letters is refused here, and the hint is read again as its error. */
          <p className="approve__hint" id="tv-code-hint" aria-live="polite">
            <span key={tries}>{words["approve.typeCodeHint"]()}</span>
          </p>
        )}
        <PlainPageWarning />
        <button className="button button--primary" type="submit">{words["action.continue"]()}</button>
      </form>
    </Page>
  );
}

export function Leaving() {
  return (
    <Page viewKey="leaving">
      <p className="sign-in__hint" role="status">{words["approve.leaving"]()}</p>
    </Page>
  );
}

interface FallbackProps {
  message: Message;
  // After a sign-in that expired or ended: Sign in again.
  expired: boolean;
  leaving: boolean;
  signedIn: boolean;
  onSignIn: () => void;
}

export function Fallback({ message, expired, leaving, signedIn, onSignIn }: FallbackProps) {
  const line = signedIn && !expired ? words["approve.signInNextSignedIn"]() : words["approve.signInNext"]();
  const label = expired ? words["action.signInAgain"]() : words["action.signIn"]();
  return (
    <Page heading={words["approve.signInFirst"]()} viewKey="fallback">
      <p className="sign-in__address" dir="ltr">{window.location.host}</p>
      <MessageBox message={message} />
      <PlainPageWarning />
      <OneButton label={label} busy={leaving} onPress={onSignIn} />
      <p className="sign-in__hint">{line}</p>
    </Page>
  );
}

interface QuestionProps {
  device: TvDevice;
  // Shown again for the same proof: nothing was approved yet.
  again: boolean;
  approving: boolean;
  offline: boolean;
  onApprove: () => void;
  onDecline: () => void;
}

export function Question({ device, again, approving, offline, onApprove, onDecline }: QuestionProps) {
  const name = shortName(device.name);
  return (
    <Page heading={words["approve.title"]()} viewKey="question">
      <p className="sign-in__address" dir="ltr">{window.location.host}</p>
      {again && <MessageBox message={notYet} />}
      <dl className="approve__facts">
        <div className="approve__fact">
          <dt>{words["approve.code"]()}</dt>
          <dd>
            <span className="approve__code" aria-hidden="true">{device.code}</span>
            <span className="visually-hidden">{spelled(device.code)}</span>
          </dd>
        </div>
        <div className="approve__fact">
          <dt>{words["approve.device"]()}</dt>
          <dd>
            {name !== null && <bdi className="approve__name">{name}</bdi>}
            <span className="approve__kind">{kindOf(device.app)}</span>
          </dd>
        </div>
      </dl>
      <p className="sign-in__hint">{words["approve.check"]()}</p>
      <p className="approve__warn">{words["approve.warnThisAccount"]()}</p>
      <PlainPageWarning />
      {offline && <MessageBox message={{ title: words["approve.offlineTitle"](), body: words["approve.offlineBody"]() }} />}
      {/* Decline first and quieter, Approve last and filled: the same size, and Decline is never out of reach. */}
      <div className="approve__choices">
        <button className="button button--secondary" type="button" aria-disabled={approving} onClick={() => !approving && onDecline()}>
          {words["action.decline"]()}
        </button>
        <button className="button button--primary" type="button" aria-disabled={approving} onClick={() => !approving && onApprove()}>
          {approving ? words["state.approving"]() : words["action.approve"]()}
        </button>
      </div>
    </Page>
  );
}

interface OutcomeProps {
  outcome: Outcome;
  device: TvDevice;
  leaving: boolean;
  onAction: (action: Action) => void;
}

export function OutcomePage({ outcome, device, leaving, onAction }: OutcomeProps) {
  const said = outcomeWords(outcome, device);
  return (
    <Page heading={said.heading} viewKey={`outcome-${outcome.kind}`}>
      {said.body !== undefined && <p className="sign-in__address">{said.body}</p>}
      {said.refusal && (
        <div className="sign-in__message">
          <h2 className="sign-in__message-title">{said.refusal.title}</h2>
          <p>{said.refusal.body}</p>
        </div>
      )}
      <OneButton label={actionLabels[said.action]()} busy={leaving} onPress={() => onAction(said.action)} />
    </Page>
  );
}
