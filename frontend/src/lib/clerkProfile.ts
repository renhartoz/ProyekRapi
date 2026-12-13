import { DEFAULT_AUTH_PROFILE, type AuthProfile } from './authSession'

export interface ClerkProfileSource {
  fullName?: string | null
  username?: string | null
  imageUrl?: string | null
  primaryEmailAddress?: { emailAddress?: string | null } | null
  emailAddresses?: Array<{ emailAddress?: string | null }>
}

function firstEmail(user: ClerkProfileSource): string {
  const primary = user.primaryEmailAddress?.emailAddress?.trim()
  if (primary) return primary
  for (const address of user.emailAddresses ?? []) {
    const email = address.emailAddress?.trim()
    if (email) return email
  }
  return ''
}

export function resolveClerkProfile(user: ClerkProfileSource | null | undefined): AuthProfile {
  if (!user) return DEFAULT_AUTH_PROFILE

  const email = firstEmail(user)
  const name =
    user.fullName?.trim() ||
    user.username?.trim() ||
    (email ? email.split('@')[0] : '') ||
    DEFAULT_AUTH_PROFILE.name

  return {
    name,
    email,
    imageUrl: user.imageUrl?.trim() ?? '',
  }
}
