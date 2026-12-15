// The address the server sends the browser back to after sign-in, by jellyscale's own rule
// (validReturnAddress, internal/contract/web_checks.go): RFC 3986 unreserved or reserved bytes other than #,
// valid percent-escapes, one leading slash, no // or encoded slash in the path, at most 1,024 bytes, and never
// /api or under it. A query that fails is left out; a path that fails gives the root.

const maxReturnBytes = 1024;
const returnBytes = /^[A-Za-z0-9\-._~:/?[\]@!$&'()*+,;=%]*$/;
const badEscape = /%(?![0-9A-Fa-f]{2})/;

function decodedPath(path: string): string | null {
  try {
    return decodeURIComponent(path);
  } catch {
    return null;
  }
}

// As Go's path.Clean, for the one question the rule asks of it: is this /api or under it?
function underApi(path: string): boolean {
  const segments: string[] = [];
  for (const segment of path.split("/")) {
    if (segment === "" || segment === ".") continue;
    if (segment === "..") segments.pop();
    else segments.push(segment);
  }
  return segments[0]?.toLowerCase() === "api";
}

function isValidReturn(raw: string): boolean {
  if (raw.length === 0 || new TextEncoder().encode(raw).length > maxReturnBytes || !raw.startsWith("/")) return false;
  if (raw[1] === "/" || raw[1] === "\\") return false;
  if (!returnBytes.test(raw) || badEscape.test(raw)) return false;
  const [path = ""] = raw.split("?");
  if (path.includes("//") || /%(2f|5c)/i.test(path)) return false;
  const decoded = decodedPath(path);
  return decoded !== null && !underApi(decoded);
}

export function returnAddress(pathname: string, search: string): string {
  const whole = `${pathname}${search}`;
  if (isValidReturn(whole)) return whole;
  return isValidReturn(pathname) ? pathname : "/";
}
