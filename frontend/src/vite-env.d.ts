/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Where the Loud1d server is. Defaults to /api, which the dev server proxies. */
  readonly VITE_API_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
