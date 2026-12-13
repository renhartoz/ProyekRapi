import { createContext, useContext } from 'react'

export const DEFAULT_SESSION_USER_ID = 'dev-user'

export interface AuthProfile {
  name: string
  email: string
  imageUrl: string
}

export const DEFAULT_AUTH_PROFILE: AuthProfile = {
  name: 'Pengguna ProyekRapi',
  email: 'pengguna@email.com',
  imageUrl: '',
}

export const AuthSessionContext = createContext<string>(DEFAULT_SESSION_USER_ID)

export const AuthProfileContext = createContext<AuthProfile>(DEFAULT_AUTH_PROFILE)

export const SignOutContext = createContext<() => void>(() => {})

export function useSessionUserId(): string {
  return useContext(AuthSessionContext)
}

export function useAuthProfile(): AuthProfile {
  return useContext(AuthProfileContext)
}

export function useSignOut(): () => void {
  return useContext(SignOutContext)
}
