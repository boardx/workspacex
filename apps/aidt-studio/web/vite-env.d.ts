/// <reference types="vite/client" />

declare const __AIDT_ENTRY_MODE__: 'embedded' | 'standalone';

interface ImportMetaEnv {
  readonly VITE_AIDT_API_BASE?: string;
  readonly VITE_AIDT_MEDIA_BASE?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

interface Window {
  __AIDT_API_BASE__?: string;
  __AIDT_MEDIA_BASE__?: string;
}
