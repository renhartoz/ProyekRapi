import { describe, expect, it } from 'vitest'
import { resolveClerkProfile } from '../lib/clerkProfile'

describe('resolveClerkProfile', () => {
  it('uses the full name, primary email, and avatar', () => {
    expect(
      resolveClerkProfile({
        fullName: 'Budi Santoso',
        username: 'budi',
        imageUrl: 'https://img.clerk.com/budi.png',
        primaryEmailAddress: { emailAddress: 'budi@example.com' },
      }),
    ).toEqual({
      name: 'Budi Santoso',
      email: 'budi@example.com',
      imageUrl: 'https://img.clerk.com/budi.png',
    })
  })

  it('falls back to username when no full name is present', () => {
    expect(
      resolveClerkProfile({
        fullName: '',
        username: 'budi',
        primaryEmailAddress: { emailAddress: 'budi@example.com' },
      }),
    ).toMatchObject({ name: 'budi', email: 'budi@example.com' })
  })

  it('falls back to the email prefix when there is no name or username', () => {
    expect(
      resolveClerkProfile({
        emailAddresses: [{ emailAddress: 'andi@example.com' }],
      }),
    ).toMatchObject({ name: 'andi', email: 'andi@example.com' })
  })

  it('uses the first email address when the primary address is missing', () => {
    expect(
      resolveClerkProfile({
        fullName: 'Sari',
        emailAddresses: [{ emailAddress: 'sari@example.com' }],
      }),
    ).toMatchObject({ email: 'sari@example.com' })
  })

  it('returns the fallback profile when the Clerk user is unavailable', () => {
    expect(resolveClerkProfile(null)).toEqual({
      name: 'Pengguna ProyekRapi',
      email: 'pengguna@email.com',
      imageUrl: '',
    })
  })
})
