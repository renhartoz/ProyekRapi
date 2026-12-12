export type AuthMode = 'dev' | 'clerk'

export const authMode: AuthMode = import.meta.env.VITE_AUTH_MODE === 'clerk' ? 'clerk' : 'dev'

type ClerkTokenProvider = () => Promise<string | null>

let clerkTokenProvider: ClerkTokenProvider | null = null

export function setClerkTokenProvider(provider: ClerkTokenProvider): void {
  clerkTokenProvider = provider
}

export async function getAuthToken(): Promise<string | null> {
  if (authMode === 'dev') return 'dev-token'
  if (!clerkTokenProvider) return null
  return clerkTokenProvider()
}
