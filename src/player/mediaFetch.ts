import { isInScope, type MediaScope } from "./linkGuard.ts";

// The player's one way to ask for media: inside the link, never redirected, never cached, and without the
// account's cookie (media links carry their own permission, as on Android). A 3xx rejects like a lost connection.
export function mediaRequest(scope: MediaScope, address: string, init: RequestInit = {}): Request | undefined {
  if (!isInScope(scope, address)) return undefined;
  return new Request(new URL(address, scope.link), {
    ...init,
    redirect: "error",
    cache: "no-store",
    credentials: "omit",
    referrerPolicy: "no-referrer",
  });
}

// Cancels work when its owner closes or the time runs out.
export function withTimeout(parent: AbortSignal, limitMs: number): { signal: AbortSignal; stop: () => void } {
  const controller = new AbortController();
  const cancel = () => controller.abort();
  if (parent.aborted) {
    controller.abort();
    return { signal: controller.signal, stop: () => undefined };
  }
  parent.addEventListener("abort", cancel, { once: true });
  const timer = window.setTimeout(cancel, limitMs);
  return {
    signal: controller.signal,
    stop: () => {
      window.clearTimeout(timer);
      parent.removeEventListener("abort", cancel);
      controller.abort();
    },
  };
}

// Whether the link itself answers, with nothing of the account sent: a file to a HEAD; a stream's playlist, which
// is served only to a GET, to that.
export async function linkAnswers(scope: MediaScope, method: "HEAD" | "GET" = "HEAD"): Promise<boolean> {
  const request = mediaRequest(scope, scope.link, { method });
  if (!request) return false;
  try {
    const response = await fetch(request);
    void response.body?.cancel().catch(() => undefined);
    return response.ok;
  } catch {
    return false;
  }
}

// The server's answer, whatever its status. Rejects on a refused address, a redirect, an abort or a lost
// connection; the error never carries the address.
export async function fetchMedia(scope: MediaScope, address: string, signal?: AbortSignal): Promise<Response> {
  const request = mediaRequest(scope, address, signal ? { signal } : {});
  if (!request) throw new Error("refused");
  return fetch(request).catch(() => {
    throw new Error("failed");
  });
}

// The body as text, or undefined when the server answers without it. Rejects as fetchMedia does.
export async function fetchMediaText(scope: MediaScope, address: string, signal?: AbortSignal): Promise<string | undefined> {
  const response = await fetchMedia(scope, address, signal);
  if (!response.ok) return undefined;
  return response.text().catch(() => {
    throw new Error("failed");
  });
}
