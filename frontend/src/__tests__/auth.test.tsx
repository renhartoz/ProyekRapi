// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactNode } from 'react'
import { ClerkAuthGate, DevAuthGate } from '../features/auth/AuthGate'
import { getAuthToken } from '../lib/auth'
import {
  ApiClientError,
  configureAuth,
  exportProject,
  generateProject,
} from '../services/projectApi'

vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    isLoaded: true,
    isSignedIn: false,
    getToken: () => Promise.resolve('clerk-token'),
  }),
  useClerk: () => ({ signOut: () => Promise.resolve() }),
  useUser: () => ({ isLoaded: true, isSignedIn: false, user: null }),
  SignIn: () => null,
  SignUp: () => null,
}))

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: ReactNode): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root?.render(element)
  })
  return container
}

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount()
    })
    root = null
  }
  container?.remove()
  container = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  configureAuth({ getToken: () => Promise.resolve(null), onUnauthorized: () => {} })
})

describe('auth token resolution', () => {
  it('returns a dev token by default', async () => {
    vi.stubEnv('VITE_AUTH_MODE', 'dev')
    await expect(getAuthToken()).resolves.toBe('dev-token')
  })
})

describe('DevAuthGate', () => {
  it('renders children directly without a Clerk key', () => {
    const host = mount(
      <DevAuthGate>
        <div data-testid="dev-child">Konten aplikasi</div>
      </DevAuthGate>,
    )

    expect(host.querySelector('[data-testid="dev-child"]')?.textContent).toBe('Konten aplikasi')
  })
})

describe('projectApi auth integration', () => {
  it('injects the Authorization header when a token is available', async () => {
    configureAuth({
      getToken: () => Promise.resolve('test-token'),
      onUnauthorized: () => {},
    })
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          job_id: 'job_auth_1',
          status: 'COMPLETED',
          overall_confidence: 90,
          autonomy_mode: 'AUTOMATE',
          security_report: { scanned_files_count: 0, safe_files: [], blocked_sensitive_files: [] },
          audio_transcript: '',
          outputs: { technical_readme: '# Auth', business_sections: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await generateProject({
      repoUrl: 'https://github.com/user/repo',
      templateType: 'GEMASTIK',
      audioFile: null,
      textNotes: 'Catatan',
      allowedFolders: '',
    })

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = requestInit.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-token')
  })

  it('preserves the JSON Content-Type header on export when a token is present', async () => {
    configureAuth({
      getToken: () => Promise.resolve('test-token'),
      onUnauthorized: () => {},
    })
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          download_urls: {
            pdf_url: 'http://localhost:8000/api/v1/downloads/job_auth_1_proposal.pdf',
            readme_url: 'http://localhost:8000/api/v1/downloads/job_auth_1_README.md',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await exportProject({
      jobId: 'job_auth_1',
      templateType: 'GEMASTIK',
      projectTitle: 'Repo',
      technicalReadme: '# Readme',
      businessSections: [{ section_id: 'sec_1', title: 'Bab 1', content: 'Isi' }],
    })

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = requestInit.headers as Record<string, string>
    expect(headers.Authorization).toBe('Bearer test-token')
    expect(headers['Content-Type']).toBe('application/json')
  })

  it('omits the Authorization header when no token is available', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          job_id: 'job_auth_2',
          status: 'COMPLETED',
          overall_confidence: 90,
          autonomy_mode: 'AUTOMATE',
          security_report: { scanned_files_count: 0, safe_files: [], blocked_sensitive_files: [] },
          audio_transcript: '',
          outputs: { technical_readme: '# Auth', business_sections: [] },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await generateProject({
      repoUrl: 'https://github.com/user/repo',
      templateType: 'GEMASTIK',
      audioFile: null,
      textNotes: 'Catatan',
      allowedFolders: '',
    })

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    const headers = requestInit.headers as Record<string, string> | undefined
    expect(headers?.Authorization).toBeUndefined()
  })

  it('invokes the unauthorized handler and throws on a 401 response', async () => {
    const onUnauthorized = vi.fn()
    configureAuth({
      getToken: () => Promise.resolve('expired-token'),
      onUnauthorized,
    })
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error_code: 'UNAUTHORIZED', message: 'Token expired.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(
      generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      }),
    ).rejects.toBeInstanceOf(ApiClientError)

    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })
})

describe('ClerkAuthGate', () => {
  it('shows the sign-in view when the user is not signed in', () => {
    const host = mount(
      <ClerkAuthGate publishableKey="test_publishable_key">
        <div data-testid="protected-app">Aplikasi terlindungi</div>
      </ClerkAuthGate>,
    )

    expect(host.querySelector('[data-testid="protected-app"]')).toBeNull()
    expect(host.textContent).toContain('Masuk ke ProyekRapi')
  })
})
