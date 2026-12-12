import { StrictMode } from 'react'
import * as Sentry from '@sentry/react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { ClerkAuthGate, DevAuthGate } from './features/auth/AuthGate'
import { authMode } from './lib/auth'
import './index.css'

const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY ?? ''
const sentryDsn = import.meta.env.VITE_SENTRY_DSN

if (sentryDsn) {
  Sentry.init({
    dsn: sentryDsn,
    environment: import.meta.env.MODE,
  })
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {authMode === 'clerk' ? (
      <ClerkAuthGate publishableKey={clerkPublishableKey}>
        <App />
      </ClerkAuthGate>
    ) : (
      <DevAuthGate>
        <App />
      </DevAuthGate>
    )}
  </StrictMode>,
)
