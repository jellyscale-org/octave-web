export function channels(hex) {
  const digits = hex.replace("#", "");
  const expanded = digits.length === 3 ? digits.split("").map((digit) => digit + digit).join("") : digits;
  return [0, 2, 4].map((offset) => Number.parseInt(expanded.slice(offset, offset + 2), 16));
}

export function composite(foregroundHex, alpha, backdropHex) {
  if (alpha >= 1) return foregroundHex;
  const foreground = channels(foregroundHex);
  const backdrop = channels(backdropHex);
  const mixed = foreground.map((channel, index) => Math.round(channel * alpha + backdrop[index] * (1 - alpha)));
  return `#${mixed.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

export function relativeLuminance(hex) {
  const [red, green, blue] = channels(hex).map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.04045 ? normalized / 12.92 : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

export function contrastRatio(foregroundHex, backgroundHex) {
  const foreground = relativeLuminance(foregroundHex);
  const background = relativeLuminance(backgroundHex);
  const lighter = Math.max(foreground, background);
  const darker = Math.min(foreground, background);
  return (lighter + 0.05) / (darker + 0.05);
}

function colorAt(tokens, path) {
  const value = tokens.get(path);
  if (!value || typeof value.hex !== "string") {
    throw new Error(`Token ${path} is not a color`);
  }
  return { hex: value.hex, alpha: value.alpha ?? 1 };
}

export function checkColorPairs(pairs, configs) {
  const failures = [];
  for (const pair of pairs.pairs) {
    const threshold = pairs.thresholds[pair.kind];
    if (threshold === undefined) throw new Error(`Unknown contrast kind: ${pair.kind}`);
    if (threshold === 0) continue;
    const backdrops = pair.behind ?? ["#ffffff"];
    for (const config of configs) {
      if (pair.formFactors && !pair.formFactors.includes(config.formFactor)) continue;
      const foreground = colorAt(config.tokens, pair.foreground);
      const background = colorAt(config.tokens, pair.background);
      const ratios = backdrops.map((backdrop) => {
        const behind = composite(background.hex, background.alpha, backdrop);
        const inFront = composite(foreground.hex, foreground.alpha, behind);
        return contrastRatio(inFront, behind);
      });
      const ratio = Math.min(...ratios);
      if (ratio + 1e-9 < threshold) {
        failures.push(
          `${pair.kind} ${pair.foreground} on ${pair.background} (${config.label}): ` +
            `${ratio.toFixed(2)}:1 is below ${threshold}:1 — ${pair.where}`,
        );
      }
    }
  }
  return failures;
}
