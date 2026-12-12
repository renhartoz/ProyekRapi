import { useEffect, useRef, type ReactNode } from 'react'
import { ClerkProvider, useAuth, useClerk } from '@clerk/clerk-react'
import { getAuthToken, setClerkTokenProvider } from '../../lib/auth'
import { AuthSessionContext, DEFAULT_SESSION_USER_ID } from '../../lib/authSession'
import { createProjectCache } from '../../lib/projectCache'
import { configureAuth } from '../../services/projectApi'
import { SignInView } from './SignInView'

export function DevAuthGate({ children }: { children: ReactNode }) {
  useEffect(() => {
    configureAuth({
      getToken: getAuthToken,
      onUnauthorized: () => {},
    })
  }, [])

  return (
    <AuthSessionContext.Provider value={DEFAULT_SESSION_USER_ID}>
      {children}
    </AuthSessionContext.Provider>
  )
}

export function ClerkAuthGate({
  publishableKey,
  children,
}: {
  publishableKey: string
  children: ReactNode
}) {
  return (
    <ClerkProvider
      publishableKey={publishableKey}
      appearance={{
        layout: { logoPlacement: 'none' },
        variables: {
          colorPrimary: 'var(--primary)',
          colorPrimaryForeground: 'var(--primary-foreground)',
          colorBackground: 'var(--card)',
          colorForeground: 'var(--card-foreground)',
          colorMutedForeground: 'var(--muted-foreground)',
          colorInput: 'var(--background)',
          colorInputForeground: 'var(--foreground)',
          colorDanger: 'var(--destructive)',
          colorSuccess: 'var(--success)',
          borderRadius: 'var(--radius)',
          fontFamily: 'var(--font-sans)',
        },
        elements: {
          rootBox: { width: '100%', borderWidth: 0, boxShadow: 'none' },
          cardBox: {
            width: '100%',
            borderWidth: 0,
            boxShadow: 'none',
            backgroundColor: 'transparent',
          },
          card: {
            width: '100%',
            padding: 0,
            borderWidth: 0,
            borderStyle: 'none',
            boxShadow: 'none',
            backgroundColor: 'transparent',
          },
          header: { display: 'none' },
          footerAction: { display: 'none' },
          socialButtonsBlockButton: { borderColor: 'var(--border)' },
          formFieldInput: { backgroundColor: 'var(--background)' },
          dividerLine: { backgroundColor: 'var(--border)' },
          dividerText: { color: 'var(--muted-foreground)' },
        },
      }}
    >
      <ClerkAuthBridge>{children}</ClerkAuthBridge>
    </ClerkProvider>
  )
}

function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken, userId } = useAuth()
  const clerk = useClerk()
  const previousUserIdRef = useRef<string | null>(null)
  const sessionUserId = userId?.trim() ? userId : DEFAULT_SESSION_USER_ID

  useEffect(() => {
    setClerkTokenProvider(async () => (await getToken()) ?? null)
    configureAuth({
      getToken: getAuthToken,
      onUnauthorized: () => {
        void clerk.signOut()
      },
    })
  }, [getToken, clerk])

  useEffect(() => {
    const previousUserId = previousUserIdRef.current
    const currentUserId = isSignedIn ? sessionUserId : null
    if (previousUserId && previousUserId !== currentUserId) {
      void createProjectCache(previousUserId).clear()
    }
    previousUserIdRef.current = currentUserId
  }, [isSignedIn, sessionUserId])

  if (!isLoaded) {
    return <div className="auth-gate__loading">Memuat sesi...</div>
  }

  if (!isSignedIn) {
    return <SignInView />
  }

  return <AuthSessionContext.Provider value={sessionUserId}>{children}</AuthSessionContext.Provider>
}
