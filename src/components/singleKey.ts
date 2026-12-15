export function isPlainSingleKey(event: KeyboardEvent, key: string): boolean {
  if (event.key !== key || event.defaultPrevented || event.isComposing) return false;
  if (event.ctrlKey || event.metaKey || event.altKey || event.getModifierState("AltGraph")) return false;
  const target = event.target;
  if (!(target instanceof Element)) return true;
  if (target.closest("dialog[open], [role='dialog'], [role='alertdialog'], [role='menu'], [aria-modal='true']")) return false;
  return target.closest("input, textarea, select, [contenteditable]:not([contenteditable='false']), [role='textbox']") === null;
}
