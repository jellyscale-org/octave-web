// The policy a server must send with every response; it is a header because `frame-ancestors` has no meta form.

// The one stylesheet React Aria injects on desktop and Android (usePress). An upgrade that changes it fails e2e.
const reactAriaPressStyle = "'sha256-38RhXrc7EdReTKsOm23ZPOCUgniTUUcjky8QOOrQx6o='";

export const contentSecurityPolicy = [
  "default-src 'none'",
  "script-src 'self'",
  `style-src 'self' ${reactAriaPressStyle}`,
  // The player hands the system's media controls its artwork as a blob: address of bytes the app fetched.
  "img-src 'self' blob:",
  "font-src 'self'",
  "manifest-src 'self'",
  "connect-src 'self'",
  // hls.js hands the picture to <video> through a MediaSource blob: address.
  "media-src 'self' blob:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
  "require-trusted-types-for 'script'",
  "trusted-types 'none'",
].join("; ");
