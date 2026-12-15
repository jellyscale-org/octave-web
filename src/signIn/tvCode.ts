// A TV's code as the TV shows it, XXXX-XXXX: letters in any case, with spaces and the dash optional.
// Anything else is no code; the server judges the letters it actually uses.
export function normalizeTvCode(typed: string): string | null {
  const letters = typed.replace(/[\s-]/g, "").toUpperCase();
  if (!/^[A-Z]{8}$/.test(letters)) return null;
  return `${letters.slice(0, 4)}-${letters.slice(4)}`;
}
