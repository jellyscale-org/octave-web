// Under 320 px tall the loader shrinks between the bands from its 80 px, to no less than 40, with 8 above and below.
const loaderMost = 80;
const loaderSmallest = 40;
const loaderClear = 8;
// The O's height in its own units, and the size below which its hairlines thicken to stay 1 px (brand.md).
const oUnits = 736;
const thickensBelow = 74;

function loaderHairline(size: number): number {
  return size < thickensBelow ? oUnits / size - 10 : 0;
}

// Under 320 px tall the loader stands in the clear middle between the bands. Where even its least won't fit there, it
// may take the episode line's place too, which gives way while it shows; hidden, the line keeps its room, so the
// choice never flips back.
export function placeLoader(container: HTMLElement, top: HTMLElement, panel: HTMLElement) {
  const frame = container.getBoundingClientRect();
  const floor = panel.getBoundingClientRect().top - frame.top;
  const title = top.querySelector("h1");
  const tight = title !== null && floor - (top.getBoundingClientRect().bottom - frame.top) < loaderSmallest + loaderClear * 2;
  container.toggleAttribute("data-loader-tight", tight);
  const ceiling = (tight ? title : top).getBoundingClientRect().bottom - frame.top;
  const size = Math.min(loaderMost, Math.max(loaderSmallest, floor - ceiling - loaderClear * 2));
  container.style.setProperty("--loader-top", `${ceiling}px`);
  container.style.setProperty("--loader-foot", `${frame.height - floor}px`);
  container.style.setProperty("--loader-short-size", `${size}px`);
  container.style.setProperty("--loader-short-hairline", String(loaderHairline(size)));
}
