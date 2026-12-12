import { createContext, useContext } from 'react'

export const DEFAULT_SESSION_USER_ID = 'dev-user'

export const AuthSessionContext = createContext<string>(DEFAULT_SESSION_USER_ID)

export const SignOutContext = createContext<() => void>(() => {})

export function useSessionUserId(): string {
  return useContext(AuthSessionContext)
}

export function useSignOut(): () => void {
  return useContext(SignOutContext)
}
