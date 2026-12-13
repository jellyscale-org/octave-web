/// <reference types="vite/client" />

declare const __OCTAVE_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SAMPLE_DATA?: string;
  // "s2" builds the fallback film start, the light drawing Play; anything else opens the film through the O.
  readonly VITE_FILM_START?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
