import { useEffect, type ReactNode } from 'react'
import { ClerkProvider, useAuth, useClerk } from '@clerk/clerk-react'
import { getAuthToken, setClerkTokenProvider } from '../../lib/auth'
import { configureAuth } from '../../services/projectApi'
import { SignInView } from './SignInView'

export function DevAuthGate({ children }: { children: ReactNode }) {
  useEffect(() => {
    configureAuth({
      getToken: getAuthToken,
      onUnauthorized: () => {},
    })
  }, [])

  return <>{children}</>
}

export function ClerkAuthGate({
  publishableKey,
  children,
}: {
  publishableKey: string
  children: ReactNode
}) {
  return (
    <ClerkProvider publishableKey={publishableKey}>
      <ClerkAuthBridge>{children}</ClerkAuthBridge>
    </ClerkProvider>
  )
}

function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken } = useAuth()
  const clerk = useClerk()

  useEffect(() => {
    setClerkTokenProvider(async () => (await getToken()) ?? null)
    configureAuth({
      getToken: getAuthToken,
      onUnauthorized: () => {
        void clerk.signOut()
      },
    })
  }, [getToken, clerk])

  if (!isLoaded) {
    return <div className="auth-gate__loading">Memuat sesi...</div>
  }

  if (!isSignedIn) {
    return <SignInView />
  }

  return <>{children}</>
}
