// The one forecast the server sends on a report's answer. An absent, unknown or malformed value is no notice.
export function forecastsStop(value: string | undefined): boolean {
  return value === "conversion-stopped";
}
