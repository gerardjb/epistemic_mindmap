/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_DB_NAME?: string;
  readonly VITE_DEFAULT_CARTRIDGE_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
