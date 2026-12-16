/// <reference types="vite/client" />

declare const __OCTAVE_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_SAMPLE_DATA?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
