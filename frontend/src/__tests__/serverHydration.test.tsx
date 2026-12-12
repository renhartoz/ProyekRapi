// @vitest-environment jsdom
import 'fake-indexeddb/auto'
import { act, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { ClerkAuthGate } from '../features/auth/AuthGate'
import { createProjectCache } from '../lib/projectCache'
import type { ProjectDetail, ProjectResult, ProjectSummary } from '../types'

const clerkMock = vi.hoisted(() => ({
  state: {
    isLoaded: true,
    isSignedIn: true,
    userId: 'user_signout' as string | null,
  },
}))

vi.mock('@clerk/clerk-react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    ...clerkMock.state,
    getToken: () => Promise.resolve('clerk-token'),
  }),
  useClerk: () => ({ signOut: () => Promise.resolve() }),
  SignIn: () => null,
  SignUp: () => null,
}))

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: ReactElement): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root?.render(element)
  })
  return container
}

function setInputValue(input: HTMLInputElement | HTMLTextAreaElement, value: string): void {
  const prototype =
    input instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype
  const descriptor = Object.getOwnPropertyDescriptor(prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function findSidebarItem(host: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(host.querySelectorAll('.sidebar-nav-item')).find((candidate) =>
    candidate.textContent?.includes(text),
  ) as HTMLButtonElement | undefined
  if (!button) throw new Error(`Sidebar item not found: ${text}`)
  return button
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((resolver) => {
    resolve = resolver
  })
  return { promise, resolve }
}

function makeResult(overrides: Partial<ProjectResult> = {}): ProjectResult {
  return {
    job_id: 'job_server_1',
    status: 'COMPLETED',
    overall_confidence: 88,
    autonomy_mode: 'AUTOMATE',
    security_report: {
      scanned_files_count: 5,
      safe_files: ['src/main.ts'],
      blocked_sensitive_files: ['.env'],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '# Proyek Server',
      business_sections: [
        {
          section_id: 'sec_1',
          title: '1. Ringkasan',
          content: 'Isi awal',
          confidence_score: 90,
          mode: 'AUTOMATE',
          review_note: null,
        },
      ],
    },
    ...overrides,
  }
}

function makeSummary(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'project-cached',
    title: 'Proyek Cache',
    repo_url: 'https://github.com/user/proyek-cache',
    template_type: 'GEMASTIK',
    status: 'COMPLETED',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  }
}

function makeDetail(
  summary: ProjectSummary = makeSummary(),
  overrides: Partial<ProjectDetail> = {},
): ProjectDetail {
  return {
    summary,
    result: makeResult(),
    section_drafts: { sec_1: 'Isi awal' },
    readme_draft: '# Proyek Server',
    metrics: null,
    ...overrides,
  }
}

async function flush(): Promise<void> {
  await act(async () => {
    for (let turn = 0; turn < 6; turn += 1) {
      for (let index = 0; index < 6; index += 1) await Promise.resolve()
      await new Promise<void>((resolve) => {
        globalThis.setImmediate(resolve)
      })
    }
  })
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
  await flush()
}

async function openHistory(host: HTMLElement): Promise<void> {
  await act(async () => {
    findSidebarItem(host, 'Riwayat').click()
  })
}

async function openProjectRow(host: HTMLElement, title: string): Promise<void> {
  const row = Array.from(host.querySelectorAll('[role="button"]')).find((element) =>
    element.getAttribute('aria-label')?.includes(title),
  ) as HTMLElement | undefined
  if (!row) throw new Error(`Project row not found: ${title}`)
  await act(async () => {
    row.click()
  })
}

beforeEach(async () => {
  window.localStorage.clear()
  await createProjectCache('dev-user').clear()
  await createProjectCache('user_signout').clear()
  clerkMock.state = { isLoaded: true, isSignedIn: true, userId: 'user_signout' }
})

afterEach(() => {
  if (root) {
    act(() => {
      root?.unmount()
    })
    root = null
  }
  container?.remove()
  container = null
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

describe('server hydration', () => {
  it('hydrates from the cache first, then replaces rows with server summaries', async () => {
    const cache = createProjectCache('dev-user')
    const cachedSummary = makeSummary()
    await cache.putProject(cachedSummary)
    await cache.putDetail(makeDetail(cachedSummary))

    const serverList = deferred<Response>()
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) return serverList.promise
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()

    expect(fetchMock).toHaveBeenCalled()
    expect(host.textContent).toContain('Proyek Cache')

    serverList.resolve(
      jsonResponse({
        items: [makeSummary({ id: 'project-server', title: 'Proyek Server' })],
        total: 1,
      }),
    )
    await flush()

    expect(host.textContent).toContain('Proyek Server')
    expect(host.textContent).not.toContain('Proyek Cache')

    await openHistory(host)
    expect(host.textContent).toContain('Proyek Server')

    const cachedProjects = await cache.getProjects()
    expect(cachedProjects.map((project) => project.id)).toContain('project-server')
  })

  it('opens a server history row by project id and caches the detail', async () => {
    const detail = makeDetail(makeSummary({ id: 'project-open', title: 'Proyek Buka' }), {
      section_drafts: { sec_1: 'Konten server terbaru' },
    })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(
          jsonResponse({
            items: [makeSummary({ id: 'project-open', title: 'Proyek Buka' })],
            total: 1,
          }),
        )
      }
      if (url.endsWith('/projects/project-open')) return Promise.resolve(jsonResponse(detail))
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Buka')
    await flush()

    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Konten server terbaru',
    )
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith('/projects/project-open')),
    ).toBe(true)

    await expect(createProjectCache('dev-user').getDetail('project-open')).resolves.toMatchObject({
      summary: { title: 'Proyek Buka' },
      section_drafts: { sec_1: 'Konten server terbaru' },
    })
  })

  it('autosaves section drafts with the known version and reloads on conflict', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const initialDetail = makeDetail(makeSummary({ id: 'project-draft', title: 'Proyek Draf' }), {
      section_drafts: { sec_1: 'Isi awal' },
    })
    const reloadedDetail = makeDetail(makeSummary({ id: 'project-draft', title: 'Proyek Draf' }), {
      section_drafts: { sec_1: 'Isi dari server lain' },
    })

    const patchBodies: Record<string, unknown>[] = []
    let detailCalls = 0
    let patchCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(
          jsonResponse({
            items: [makeSummary({ id: 'project-draft', title: 'Proyek Draf' })],
            total: 1,
          }),
        )
      }
      if (url.endsWith('/projects/project-draft')) {
        detailCalls += 1
        return Promise.resolve(jsonResponse(detailCalls === 1 ? initialDetail : reloadedDetail))
      }
      if (url.includes('/projects/project-draft/sections/sec_1') && init?.method === 'PATCH') {
        patchCalls += 1
        patchBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
        if (patchCalls === 1) {
          return Promise.resolve(
            jsonResponse({ section_id: 'sec_1', content: 'Draf baru', version: 1 }),
          )
        }
        return Promise.resolve(
          jsonResponse({ error_code: 'CONFLICT', message: 'Versi draf sudah berubah.' }, 409),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Draf')
    await flush()

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Draf baru',
      )
    })
    await advance(700)

    expect(patchBodies[0]).toEqual({ content: 'Draf baru', version: 0 })

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Draf kedua',
      )
    })
    await advance(700)

    expect(patchBodies[1]).toEqual({ content: 'Draf kedua', version: 1 })
    expect(host.querySelector('.toast')?.textContent).toContain('Draf sudah diperbarui di server.')
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Isi dari server lain',
    )
    expect(detailCalls).toBe(2)
  })

  it('clears the signed-in user cache when Clerk reports sign-out', async () => {
    const cache = createProjectCache('user_signout')
    await cache.putProject(makeSummary({ id: 'project-signout', title: 'Proyek Signout' }))

    const host = mount(
      <ClerkAuthGate publishableKey="test_publishable_key">
        <div data-testid="signed-in">Ruang kerja</div>
      </ClerkAuthGate>,
    )
    await flush()
    expect(host.querySelector('[data-testid="signed-in"]')).not.toBeNull()

    clerkMock.state = { isLoaded: true, isSignedIn: false, userId: null }
    act(() => {
      root?.render(
        <ClerkAuthGate publishableKey="test_publishable_key">
          <div data-testid="signed-in">Ruang kerja</div>
        </ClerkAuthGate>,
      )
    })
    await flush()

    await expect(cache.getProjects()).resolves.toEqual([])
    expect(host.querySelector('[data-testid="signed-in"]')).toBeNull()
  })

  it('keeps the local demo history in mock mode without calling the project list', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    vi.resetModules()
    const { default: MockApp } = await import('../App')
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<MockApp />)
    await flush()
    expect(fetchMock).not.toHaveBeenCalled()

    await act(async () => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/user/demo-mock',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan demo')
    })
    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })
    await flush()

    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect(fetchMock).not.toHaveBeenCalled()

    await openHistory(host)
    expect(host.textContent).toContain('demo-mock')
  })
})
