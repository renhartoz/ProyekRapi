/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_MODE?: string
  readonly VITE_API_BASE_URL?: string
  readonly VITE_AUTH_MODE?: string
  readonly VITE_CLERK_PUBLISHABLE_KEY?: string
  readonly VITE_SENTRY_DSN?: string
  readonly VITE_MAX_AUDIO_MB?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}
