import { channels } from "./contrast.mjs";

// Björn Ottosson's OKLab, to and from linear sRGB.

export function toLinear(channel) {
  const value = channel / 255;
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

function toGamma(linear) {
  const value = Math.min(1, Math.max(0, linear));
  const gamma = value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055;
  return Math.round(gamma * 255);
}

export function oklchToLinear([lightness, chroma, hue]) {
  const radians = (hue * Math.PI) / 180;
  const axisA = chroma * Math.cos(radians);
  const axisB = chroma * Math.sin(radians);
  const long = (lightness + 0.3963377774 * axisA + 0.2158037573 * axisB) ** 3;
  const medium = (lightness - 0.1055613458 * axisA - 0.0638541728 * axisB) ** 3;
  const short = (lightness - 0.0894841775 * axisA - 1.291485548 * axisB) ** 3;
  return [
    4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
    -1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
    -0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short,
  ];
}

export function isInGamut(linear) {
  return linear.every((channel) => channel >= -1e-9 && channel <= 1 + 1e-9);
}

export function linearToHex(linear) {
  return `#${linear.map((channel) => toGamma(channel).toString(16).padStart(2, "0")).join("")}`;
}

export function hexToOklch(hex) {
  const [red, green, blue] = channels(hex).map(toLinear);
  const long = Math.cbrt(0.4122214708 * red + 0.5363325363 * green + 0.0514459929 * blue);
  const medium = Math.cbrt(0.2119034982 * red + 0.6806995451 * green + 0.1073969566 * blue);
  const short = Math.cbrt(0.0883024619 * red + 0.2817188376 * green + 0.6299787005 * blue);
  const lightness = 0.2104542553 * long + 0.793617785 * medium - 0.0040720468 * short;
  const axisA = 1.9779984951 * long - 2.428592205 * medium + 0.4505937099 * short;
  const axisB = 0.0259040371 * long + 0.7827717662 * medium - 0.808675766 * short;
  const degrees = (Math.atan2(axisB, axisA) * 180) / Math.PI;
  return [lightness, Math.hypot(axisA, axisB), (degrees + 360) % 360];
}

// The red share on linear values: red ÷ (red + green + blue). Black has none.
export function redShare(hex) {
  const [red, green, blue] = channels(hex).map(toLinear);
  const total = red + green + blue;
  return total === 0 ? 0 : red / total;
}
