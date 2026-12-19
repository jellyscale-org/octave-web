// How much of the card at the window's edge shows.
const peek = 0.4;

// Sizes cards from their token size so that, from the row's start, the window's edge cuts one.
export function fitCards(track: HTMLElement) {
  const style = getComputedStyle(track);
  // A row whose cards keep one width leaves the edge to cut wherever it falls.
  const fixed = style.getPropertyValue("--card-fixed").trim();
  if (fixed) {
    track.style.setProperty("--card-width", fixed);
    return;
  }
  const scale = Number.parseFloat(style.getPropertyValue("--card-scale")) || 1;
  const token = Number.parseFloat(style.getPropertyValue("--card-token")) * scale;
  const gap = Number.parseFloat(style.columnGap);
  const room = track.clientWidth - Number.parseFloat(style.paddingInlineStart);
  const minimum = Number.parseFloat(style.getPropertyValue("--cards-min")) || 1;
  // Whole pixels keep pictures sharp and edges where they are measured.
  const widthFor = (whole: number) => Math.floor((room - whole * gap) / (whole + peek));
  const whole = Math.max(minimum, Math.round((room - peek * token) / (token + gap)));
  // A row with bounds takes one more card rather than grow past its widest, and keeps within them where no count fits.
  const least = Number.parseFloat(style.getPropertyValue("--card-least")) || 0;
  const most = Number.parseFloat(style.getPropertyValue("--card-most")) || Infinity;
  const width = widthFor(whole) > most ? widthFor(whole + 1) : widthFor(whole);
  track.style.setProperty("--card-width", `${Math.min(most, Math.max(least, width))}px`);
}
