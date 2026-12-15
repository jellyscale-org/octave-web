// The one way Octave's tabs in this browser tell each other anything: that history must hide,
// or that the question must come back. The message carries nothing else, so nothing personal travels.
export type TabMessage = "hide" | "ask";

const channel = typeof BroadcastChannel === "function" ? new BroadcastChannel("octave.web.who") : null;

export function tellOtherTabs(message: TabMessage): void {
  channel?.postMessage(message);
}

export function hearOtherTabs(onMessage: (message: TabMessage) => void): () => void {
  if (!channel) return () => undefined;
  const listen = (event: MessageEvent<unknown>) => {
    if (event.data === "hide" || event.data === "ask") onMessage(event.data);
  };
  channel.addEventListener("message", listen);
  return () => channel.removeEventListener("message", listen);
}
