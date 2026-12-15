import { resolveFor } from "./token-source.mjs";

const header = "// Generated from design/tokens/ by tools/generate.mjs. Do not edit.\n";

export function renderBreakpoints() {
  const tokens = resolveFor({ formFactor: "desktop", contrast: "standard", motion: "full" });
  const breakpoints = [...tokens]
    .filter(([path]) => path.startsWith("ref.breakpoint."))
    .sort(([first], [second]) => first.localeCompare(second));
  const lines = [header, "export const breakpoints = {"];
  for (const [path, value] of breakpoints) {
    lines.push(`  ${JSON.stringify(path)}: ${JSON.stringify(`${value.value}${value.unit}`)},`);
  }
  lines.push("} as const;", "");
  return { path: "src/breakpoints.generated.ts", content: lines.join("\n") };
}
