import type { Plugin } from "vite";
import { breakpoints } from "./src/breakpoints.generated.ts";

const values: Readonly<Record<string, string>> = breakpoints;

function lookUp(path: string): string {
  const value = values[path];
  if (!value) throw new Error(`Unknown breakpoint token: ${path}`);
  return value;
}

// @breakpoint-rem(token) is the token at the browser's default text size, in rem, so a layout switch follows the text size.
function replaceBreakpoints(code: string) {
  return code
    .replace(/@breakpoint-rem\(([^)]+)\)/g, (_match, path: string) => `${Number.parseFloat(lookUp(path)) / 16}rem`)
    .replace(/@breakpoint\(([^)]+)\)/g, (_match, path: string) => lookUp(path));
}

export function breakpointConditions(): Plugin {
  return {
    name: "octave-breakpoint-conditions",
    enforce: "pre",
    transform(code, id) {
      if (!id.endsWith(".css")) return null;
      return { code: replaceBreakpoints(code), map: null };
    },
  };
}
