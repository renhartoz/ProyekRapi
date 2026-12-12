export type AuthMode = 'dev' | 'clerk'

export function currentAuthMode(): AuthMode {
  return import.meta.env.VITE_AUTH_MODE === 'clerk' ? 'clerk' : 'dev'
}

export const authMode: AuthMode = currentAuthMode()

type ClerkTokenProvider = () => Promise<string | null>

let clerkTokenProvider: ClerkTokenProvider | null = null

export function setClerkTokenProvider(provider: ClerkTokenProvider): void {
  clerkTokenProvider = provider
}

export async function getAuthToken(): Promise<string | null> {
  if (currentAuthMode() === 'dev') return 'dev-token'
  if (!clerkTokenProvider) return null
  return clerkTokenProvider()
}
