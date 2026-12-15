const header = `// Generated from design/words/ by tools/generate.mjs. Do not edit.
`;

const helpers = `function formatNumber(value: number): string {
  return new Intl.NumberFormat().format(value);
}

function plural(value: number, forms: Record<string, () => string>): string {
  const exact = forms[\`=\${value}\`];
  if (exact) return exact();
  const rule = new Intl.PluralRules().select(value);
  const chosen = forms[rule] ?? forms["other"];
  if (!chosen) throw new Error(\`No plural form for \${value}\`);
  return chosen();
}

function select(value: string | number, forms: Record<string, () => string>): string {
  const chosen = forms[String(value)] ?? forms["other"];
  if (!chosen) throw new Error(\`No select form for \${String(value)}\`);
  return chosen();
}
`;

function escapeText(text) {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/`/g, "\\`")
    .replace(/\$\{/g, "\\${")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n");
}

function branches(node, compile) {
  return [...node.cases]
    .map(([name, body]) => `${JSON.stringify(name)}: () => ${compile(body, node.type === "plural" ? node.name : null)}`)
    .join(", ");
}

export function renderWebWords(entries) {
  const lines = [header, helpers, "export const words = {"];
  for (const entry of entries) {
    const compile = (nodes, enclosingPlural) =>
      `\`${
        nodes
          .map((node) => {
            if (node.type === "text") return escapeText(node.value);
            if (node.type === "argument") return `\${${node.name}}`;
            if (node.type === "hash") return `\${formatNumber(${enclosingPlural})}`;
            if (node.type === "select") return `\${select(${node.name}, { ${branches(node, compile)} })}`;
            return `\${plural(${node.name}, { ${branches(node, compile)} })}`;
          })
          .join("")
      }\``;
    const names = [...entry.arguments.keys()].sort();
    const type = names.map((name) => `${name}: ${entry.arguments.get(name) === "number" ? "number" : "string | number"}`).join("; ");
    const signature = names.length === 0 ? "()" : `({ ${names.join(", ")} }: { ${type} })`;
    lines.push(`  ${JSON.stringify(entry.key)}: ${signature} => ${compile(entry.nodes, null)},`);
  }
  lines.push("} as const;", "", "export type WordKey = keyof typeof words;", "");
  return lines.join("\n");
}
