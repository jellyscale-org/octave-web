// Keyboard focus brings the whole control into view, clear of anything the page keeps at its top. Firefox leaves a
// control that is partly out of view, or partly under a bar the page's scroll padding keeps clear, where it is, so
// part of it, and what it says, stays out of sight.
export function revealKeyboardFocus(): void {
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
    const box = target.getBoundingClientRect();
    if (box.height > window.innerHeight) return;
    const clearTop = parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    if (box.top >= clearTop && box.bottom <= window.innerHeight) return;
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
