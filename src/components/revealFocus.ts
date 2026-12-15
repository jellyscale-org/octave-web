// Keyboard focus brings the whole control into view. Firefox leaves a control that is partly below the
// window where it is, so part of it, and what it says, stays out of sight.
export function revealKeyboardFocus(): void {
  document.addEventListener("focusin", (event) => {
    const target = event.target;
    if (!(target instanceof HTMLElement) || !target.matches(":focus-visible")) return;
    const box = target.getBoundingClientRect();
    if (box.height > window.innerHeight) return;
    if (box.top >= 0 && box.bottom <= window.innerHeight) return;
    target.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
}
