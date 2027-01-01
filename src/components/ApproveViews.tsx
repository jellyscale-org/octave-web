import { useLayoutEffect, useRef, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { dayFormat } from "../data/accountLine.ts";
import { shortName } from "../data/untrusted.ts";
import { actionLabels, kindOf, notYet, outcomeWords, type Action, type Message, type Outcome } from "../pages/approveWords.ts";
import { devicesRoute } from "../signIn/arrival.ts";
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
      <h2 className="sign-in__message-title">{words["signIn.plainHttpTitle"]({ address: window.location.host })}</h2>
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

export function Page({ heading, viewKey, focusHeading = true, mainClassName, children }: { heading?: string; viewKey: string; focusHeading?: boolean; mainClassName?: string; children?: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null);

  // Each step and outcome is read as it appears: focus moves to its heading, so no single press answers. The
  // confirmation is the exception: nothing is focused when it opens.
  useLayoutEffect(() => {
    window.scrollTo({ top: 0, behavior: "instant" });
    if (focusHeading) title.current?.focus({ preventScroll: true });
  }, [viewKey, focusHeading]);

  return (
    <Frame>
      <main className={mainClassName !== undefined ? `sign-in__main ${mainClassName}` : "sign-in__main"} id="content" aria-busy={heading === undefined}>
        {heading !== undefined && <h1 className="who__title" tabIndex={-1} ref={title}>{heading}</h1>}
        {/* Nothing takes focus on this step, so a polite live region speaks its heading as it appears instead. */}
        {!focusHeading && heading !== undefined && <p className="visually-hidden" role="status">{heading}</p>}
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

// Whether Enter is held down, from the first press until it is lifted: a held key repeats, and each repeat would
// submit the code again. Tracked for the window, so a repeat landing after a re-render still counts as held.
let enterHeld = false;
window.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.repeat) enterHeld = true;
});
window.addEventListener("keyup", (event) => {
  if (event.key === "Enter") enterHeld = false;
});
window.addEventListener("blur", () => {
  enterHeld = false;
});

// Touch opens no keyboard it wasn't asked for; a keyboard or fine pointer gets the field back, text selected.
function coarsePointer(): boolean {
  return window.matchMedia("(pointer: coarse)").matches;
}

export function TypeCode({ tries, code, alert, onCode }: { tries: number; code: string; alert: { title: string; body: string } | null; onCode: (typed: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  // The field takes focus as the page opens, so typing and Enter are enough. Coming back with a refusal, a fine
  // pointer gets the field with its text selected; on touch focus stays put and the keyboard stays closed.
  useLayoutEffect(() => {
    if (alert !== null && coarsePointer()) return;
    field.current?.focus({ preventScroll: true });
    if (alert !== null) field.current?.select();
    // Mount only: a later refusal is the submit handler's to focus, not this effect's.
  }, []);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onCode(field.current?.value ?? "");
    // A refusal here keeps the field: a fine pointer gets it back selected, on touch focus does not move.
    if (coarsePointer()) return;
    field.current?.focus();
    field.current?.select();
  }
  function keys(event: { key: string; repeat: boolean; preventDefault: () => void }) {
    if (event.key !== "Enter") return;
    if (event.repeat || enterHeld) event.preventDefault();
  }
  const lead = alert === null || alert.title.endsWith(".") ? alert?.title : `${alert.title}.`;
  return (
    <Page heading={words["approve.typeCodeTitle"]()} viewKey="type-code">
      <p className="sign-in__address">{words["approve.typeCodeBody"]()}</p>
      <form className="approve__form" noValidate onSubmit={submit} onKeyDown={keys}>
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
          <p className="approve__hint" id="tv-code-hint" aria-live={tries > 0 ? undefined : "polite"} role={tries > 0 ? "alert" : undefined}>
            <span key={tries}>{words["approve.typeCodeHint"]()}</span>
          </p>
        )}
        <PlainPageWarning />
        <button className="button button--primary" type="submit">{words["action.continue"]()}</button>
      </form>
    </Page>
  );
}

export function Busy() {
  const status = useRef<HTMLParagraphElement>(null);
  // Looking a code up takes a moment: focus rests on the busy status until the answer moves it on.
  useLayoutEffect(() => {
    status.current?.focus({ preventScroll: true });
  }, []);
  return (
    <Page viewKey="busy">
      <p className="visually-hidden" role="status" tabIndex={-1} ref={status}>{words["state.loading"]()}</p>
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

// The account the device will be signed in to: its own name, when it has one, and when this browser signed in.
export interface ApprovalAccount {
  name: string | null;
  signedInAt: number | null;
}

function AccountValue({ name, signedInAt }: ApprovalAccount) {
  if (name === null) return <dd className="approve__value">{words["approve.accountValue"]()}</dd>;
  return (
    <dd>
      <span className="approve__value"><bdi>{name}</bdi></span>
      {signedInAt !== null && <span className="approve__hint">{words["approve.accountSignedIn"]({ date: dayFormat.format(signedInAt) })}</span>}
    </dd>
  );
}

interface QuestionProps {
  device: TvDevice;
  account: ApprovalAccount;
  // Shown again for the same proof: nothing was approved yet.
  again: boolean;
  approving: boolean;
  offline: boolean;
  onApprove: () => void;
  onDecline: () => void;
}

export function Question({ device, account, again, approving, offline, onApprove, onDecline }: QuestionProps) {
  const name = shortName(device.name);
  return (
    <Page heading={words["approve.title"]()} viewKey="question" focusHeading={false} mainClassName="approve__main">
      {again && <MessageBox message={notYet} />}
      <dl className="approve__facts">
        <div className="approve__fact">
          <dt>{words["approve.device"]()}</dt>
          <dd><span className="approve__value">{name !== null && <bdi>{name}</bdi>}{name !== null && ", "}{kindOf(device.app)}</span></dd>
        </div>
        <div className="approve__fact">
          <dt>{words["approve.server"]()}</dt>
          <dd className="approve__value" dir="ltr">{window.location.host}</dd>
        </div>
        <div className="approve__fact">
          <dt>{words["approve.account"]()}</dt>
          <AccountValue {...account} />
        </div>
      </dl>
      <div className="approve__match">
        <p className="approve__code-label">{words["approve.codeToMatch"]()}</p>
        <p className="approve__code">
          <span aria-hidden="true">{device.code}</span>
          <span className="visually-hidden">{spelled(device.code)}</span>
        </p>
      </div>
      <p className="error-line__words approve__warn">
        <Icon name="alert" />
        <span>{words["approve.warnOnly"]()}</span>
      </p>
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

// Where the device can be signed out again, with the section's name as the link there.
function SignOutLater({ onFollow }: { onFollow: () => void }) {
  const section = words["heading.signedInDevices"]();
  const [before, after] = words["approve.doneBody"]({ section }).split(section);
  return (
    <p className="sign-in__address">
      {before}
      <Link className="approve__link" to={devicesRoute} onClick={onFollow}>{section}</Link>
      {after}
    </p>
  );
}

interface OutcomeProps {
  outcome: Outcome;
  device: TvDevice;
  leaving: boolean;
  onAction: (action: Action) => void;
  onOpenDevices: () => void;
}

export function OutcomePage({ outcome, device, leaving, onAction, onOpenDevices }: OutcomeProps) {
  const said = outcomeWords(outcome, device);
  return (
    <Page heading={said.heading} viewKey={`outcome-${outcome.kind}`}>
      {said.body !== undefined && <p className="sign-in__address">{said.body}</p>}
      {outcome.kind === "done" && <SignOutLater onFollow={onOpenDevices} />}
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
