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

vi.mock('@clerk/react', () => ({
  ClerkProvider: ({ children }: { children: ReactNode }) => children,
  useAuth: () => ({
    ...clerkMock.state,
    getToken: () => Promise.resolve('clerk-token'),
  }),
  useClerk: () => ({ signOut: () => Promise.resolve() }),
  useUser: () => ({ isLoaded: true, isSignedIn: clerkMock.state.isSignedIn, user: null }),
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
    section_versions: { sec_1: 0 },
    section_audits: {},
    section_contexts: {},
    readme_draft: '# Proyek Server',
    readme_version: 0,
    metrics: null,
    business_metrics: null,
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

async function openTechnicalTab(host: HTMLElement): Promise<void> {
  const tab = Array.from(host.querySelectorAll('[role="tab"]')).find((element) =>
    element.textContent?.includes('Technical'),
  ) as HTMLElement | undefined
  if (!tab) throw new Error('Technical tab not found')
  await act(async () => {
    tab.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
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

  it('keeps cached rows as an extra page when the server reports more projects', async () => {
    const cache = createProjectCache('dev-user')
    const cachedSummary = makeSummary({ id: 'project-cached-page', title: 'Proyek Halaman Cache' })
    await cache.putProject(cachedSummary)
    await cache.putDetail(makeDetail(cachedSummary))

    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1&page_size=100')) {
        return Promise.resolve(
          jsonResponse({
            items: [makeSummary({ id: 'project-page-one', title: 'Proyek Halaman Satu' })],
            total: 2,
          }),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)

    expect(host.textContent).toContain('Proyek Halaman Satu')
    expect(host.textContent).toContain('Proyek Halaman Cache')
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

  it('hydrates non-null business metrics into the workspace card', async () => {
    const detail = makeDetail(
      makeSummary({ id: 'project-metrics-hydrate', title: 'Proyek Metrik' }),
      {
        business_metrics: {
          target_users: 'UMKM kuliner',
          problem: 'Stok masih manual.',
          solution: 'Aplikasi inventaris.',
          impact_metrics: [{ value: 25, unit: '%', source: 'asumsi' }],
          competitors: ['Stokku'],
          assumptions: ['Biaya server belum divalidasi.'],
        },
      },
    )
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(
          jsonResponse({
            items: [makeSummary({ id: 'project-metrics-hydrate', title: 'Proyek Metrik' })],
            total: 1,
          }),
        )
      }
      if (url.endsWith('/projects/project-metrics-hydrate')) {
        return Promise.resolve(jsonResponse(detail))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Metrik')
    await flush()

    const card = host.querySelector('.business-metrics-card')
    expect(card).not.toBeNull()
    expect(card?.textContent).toContain('UMKM kuliner')
    expect(card?.textContent).toContain('25 %')
    expect(card?.textContent).toContain('Asumsi')
  })

  it('polls a running history row after refresh, shows progress, then loads the detail', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({
      id: 'project-running',
      title: 'Proyek Jalan',
      status: 'RUNNING',
      job_id: 'job-running',
    })
    let jobCalls = 0
    let detailCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/jobs/job-running')) {
        jobCalls += 1
        const completed = jobCalls >= 2
        return Promise.resolve(
          jsonResponse({
            job_id: 'job-running',
            project_id: 'project-running',
            status: completed ? 'COMPLETED' : 'RUNNING',
            step: completed ? 'COMPLETED' : 'GENERATING_SECTIONS',
            progress: completed ? 100 : 60,
            error_code: null,
            message: null,
            result_available: completed,
          }),
        )
      }
      if (url.endsWith('/projects/project-running')) {
        detailCalls += 1
        return Promise.resolve(
          jsonResponse(
            makeDetail(summary, {
              section_drafts: { sec_1: 'Konten selesai' },
              readme_draft: '# README selesai',
            }),
          ),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Jalan')
    await flush()

    expect(host.querySelector('.generating-page')).not.toBeNull()
    expect(host.textContent).toContain('Menyusun bagian proposal')
    expect(host.textContent).not.toContain('Detail proyek gagal dimuat')

    await advance(1500)

    expect(jobCalls).toBe(2)
    expect(detailCalls).toBe(1)
    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Konten selesai',
    )
  })

  it('seeds persisted section versions on open so edit, reopen, and edit keeps saving', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({ id: 'project-loop', title: 'Proyek Loop' })
    let serverVersion = 1
    let serverContent = 'Isi awal'
    const patchBodies: Record<string, unknown>[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-loop')) {
        return Promise.resolve(
          jsonResponse(
            makeDetail(summary, {
              section_drafts: { sec_1: serverContent },
              section_versions: { sec_1: serverVersion },
            }),
          ),
        )
      }
      if (url.includes('/projects/project-loop/sections/sec_1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { content: string; version: number }
        patchBodies.push(body)
        serverVersion += 1
        serverContent = body.content
        return Promise.resolve(
          jsonResponse({ section_id: 'sec_1', content: body.content, version: serverVersion }),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Loop')
    await flush()

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Edit pertama',
      )
    })
    await advance(700)

    expect(patchBodies[0]).toEqual({ content: 'Edit pertama', version: 1 })

    await openHistory(host)
    await openProjectRow(host, 'Proyek Loop')
    await flush()

    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Edit pertama',
    )

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Edit kedua',
      )
    })
    await advance(700)

    expect(patchBodies[1]).toEqual({ content: 'Edit kedua', version: 2 })
  })

  it('keeps typed text and retries once with the latest version on conflict', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({ id: 'project-conflict', title: 'Proyek Konflik' })
    const initialDetail = makeDetail(summary, {
      section_drafts: { sec_1: 'Isi awal' },
      section_versions: { sec_1: 1 },
    })
    const latestDetail = makeDetail(summary, {
      section_drafts: { sec_1: 'Isi dari server lain' },
      section_versions: { sec_1: 2 },
    })

    const patchBodies: Record<string, unknown>[] = []
    let detailCalls = 0
    let patchCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-conflict')) {
        detailCalls += 1
        return Promise.resolve(jsonResponse(detailCalls === 1 ? initialDetail : latestDetail))
      }
      if (url.includes('/projects/project-conflict/sections/sec_1') && init?.method === 'PATCH') {
        patchCalls += 1
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        patchBodies.push(body)
        if (patchCalls === 1) {
          return Promise.resolve(
            jsonResponse({ error_code: 'CONFLICT', message: 'Versi draf sudah berubah.' }, 409),
          )
        }
        return Promise.resolve(
          jsonResponse({ section_id: 'sec_1', content: body.content, version: 3 }),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek Konflik')
    await flush()

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Teks pengguna',
      )
    })
    await advance(700)

    expect(patchBodies).toEqual([
      { content: 'Teks pengguna', version: 1 },
      { content: 'Teks pengguna', version: 2 },
    ])
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Teks pengguna',
    )
    expect(detailCalls).toBe(2)
    expect(host.querySelector('.toast')?.textContent ?? '').not.toContain(
      'Draf sudah diperbarui di server.',
    )

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Teks lanjutan',
      )
    })
    await advance(700)

    expect(patchBodies[2]).toEqual({ content: 'Teks lanjutan', version: 3 })
  })

  it('keeps typed text and shows a safe notice when the conflict retry also fails', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({ id: 'project-still-conflict', title: 'Proyek Tetap Konflik' })
    const latestDetail = makeDetail(summary, {
      section_drafts: { sec_1: 'Isi dari server lain' },
      section_versions: { sec_1: 2 },
    })
    const patchBodies: Record<string, unknown>[] = []
    let detailCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-still-conflict')) {
        detailCalls += 1
        return Promise.resolve(
          jsonResponse(
            detailCalls === 1
              ? makeDetail(summary, {
                  section_drafts: { sec_1: 'Isi awal' },
                  section_versions: { sec_1: 1 },
                })
              : latestDetail,
          ),
        )
      }
      if (
        url.includes('/projects/project-still-conflict/sections/sec_1') &&
        init?.method === 'PATCH'
      ) {
        patchBodies.push(JSON.parse(String(init.body)) as Record<string, unknown>)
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
    await openProjectRow(host, 'Proyek Tetap Konflik')
    await flush()

    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Teks yang harus dipertahankan',
      )
    })
    await advance(700)

    expect(patchBodies).toEqual([
      { content: 'Teks yang harus dipertahankan', version: 1 },
      { content: 'Teks yang harus dipertahankan', version: 2 },
    ])
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Teks yang harus dipertahankan',
    )
    expect(host.querySelector('.toast')?.textContent).toContain('Draf sudah diperbarui di server.')
    expect(host.querySelector('.toast')?.textContent).toContain('tetap tersimpan di editor')
  })

  it('autosaves the README with the current server version', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({ id: 'project-readme', title: 'Proyek README' })
    const readmeBodies: Array<{ content: string; version: number }> = []
    let serverVersion = 2
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-readme')) {
        return Promise.resolve(
          jsonResponse(
            makeDetail(summary, {
              readme_draft: '# README awal',
              readme_version: serverVersion,
            }),
          ),
        )
      }
      if (url.endsWith('/projects/project-readme/readme') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { content: string; version: number }
        readmeBodies.push(body)
        serverVersion += 1
        return Promise.resolve(jsonResponse({ content: body.content, version: serverVersion }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek README')
    await flush()
    await openTechnicalTab(host)

    const editor = host.querySelector(
      'textarea[aria-label="Editor README teknis"]',
    ) as HTMLTextAreaElement
    act(() => {
      setInputValue(editor, '# README pertama')
    })
    await advance(700)

    expect(readmeBodies).toEqual([{ content: '# README pertama', version: 2 }])

    act(() => {
      setInputValue(editor, '# README kedua')
    })
    await advance(700)

    expect(readmeBodies[1]).toEqual({ content: '# README kedua', version: 3 })
    expect(
      (host.querySelector('textarea[aria-label="Editor README teknis"]') as HTMLTextAreaElement)
        .value,
    ).toBe('# README kedua')
  })

  it('refreshes the README version once on conflict without losing text', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summary = makeSummary({ id: 'project-readme-conflict', title: 'README Konflik' })
    const readmeBodies: Array<{ content: string; version: number }> = []
    let detailCalls = 0
    let patchCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-readme-conflict')) {
        detailCalls += 1
        return Promise.resolve(
          jsonResponse(
            makeDetail(summary, {
              readme_draft: detailCalls === 1 ? '# README awal' : '# README server terbaru',
              readme_version: detailCalls === 1 ? 1 : 4,
            }),
          ),
        )
      }
      if (url.endsWith('/projects/project-readme-conflict/readme') && init?.method === 'PATCH') {
        patchCalls += 1
        const body = JSON.parse(String(init.body)) as { content: string; version: number }
        readmeBodies.push(body)
        if (patchCalls === 1) {
          return Promise.resolve(
            jsonResponse({ error_code: 'CONFLICT', message: 'Versi berubah.' }, 409),
          )
        }
        return Promise.resolve(jsonResponse({ content: body.content, version: body.version + 1 }))
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'README Konflik')
    await flush()
    await openTechnicalTab(host)

    act(() => {
      setInputValue(
        host.querySelector('textarea[aria-label="Editor README teknis"]') as HTMLTextAreaElement,
        '# Teks pengguna',
      )
    })
    await advance(700)

    expect(readmeBodies).toEqual([
      { content: '# Teks pengguna', version: 1 },
      { content: '# Teks pengguna', version: 4 },
    ])
    expect(
      (host.querySelector('textarea[aria-label="Editor README teknis"]') as HTMLTextAreaElement)
        .value,
    ).toBe('# Teks pengguna')
    expect(host.querySelector('.toast')?.textContent ?? '').not.toContain(
      'README sudah diperbarui di server.',
    )
  })

  it('keeps pending saves scoped to their own project when switching within the debounce window', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const summaryA = makeSummary({ id: 'project-a', title: 'Proyek A' })
    const summaryB = makeSummary({ id: 'project-b', title: 'Proyek B' })
    const slowPatchA = deferred<Response>()
    let versionB = 5
    let contentA = 'Awal A'
    let contentB = 'Awal B'
    const patchCalls: Array<{
      projectId: string
      body: { content: string; version: number }
    }> = []

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summaryA, summaryB], total: 2 }))
      }
      if (url.endsWith('/projects/project-a')) {
        return Promise.resolve(
          jsonResponse(
            makeDetail(summaryA, {
              section_drafts: { sec_1: contentA },
              section_versions: { sec_1: 1 },
            }),
          ),
        )
      }
      if (url.endsWith('/projects/project-b')) {
        return Promise.resolve(
          jsonResponse(
            makeDetail(summaryB, {
              section_drafts: { sec_1: contentB },
              section_versions: { sec_1: versionB },
            }),
          ),
        )
      }
      if (url.includes('/projects/project-a/sections/sec_1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { content: string; version: number }
        patchCalls.push({ projectId: 'project-a', body })
        contentA = body.content
        return slowPatchA.promise
      }
      if (url.includes('/projects/project-b/sections/sec_1') && init?.method === 'PATCH') {
        const body = JSON.parse(String(init.body)) as { content: string; version: number }
        patchCalls.push({ projectId: 'project-b', body })
        versionB += 1
        contentB = body.content
        return Promise.resolve(
          jsonResponse({ section_id: 'sec_1', content: body.content, version: versionB }),
        )
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)
    await openProjectRow(host, 'Proyek A')
    await flush()

    act(() => {
      setInputValue(host.querySelector('textarea.normal-editor') as HTMLTextAreaElement, 'Edit A')
    })

    await openHistory(host)
    await openProjectRow(host, 'Proyek B')
    await flush()

    act(() => {
      setInputValue(host.querySelector('textarea.normal-editor') as HTMLTextAreaElement, 'Edit B')
    })
    await advance(700)

    expect(patchCalls).toHaveLength(2)
    expect(patchCalls.find((call) => call.projectId === 'project-a')?.body).toEqual({
      content: 'Edit A',
      version: 1,
    })
    expect(patchCalls.find((call) => call.projectId === 'project-b')?.body).toEqual({
      content: 'Edit B',
      version: 5,
    })

    slowPatchA.resolve(jsonResponse({ section_id: 'sec_1', content: 'Edit A', version: 2 }))
    await flush()

    const nextVersionB = versionB
    act(() => {
      setInputValue(
        host.querySelector('textarea.normal-editor') as HTMLTextAreaElement,
        'Edit B kedua',
      )
    })
    await advance(700)

    const bCalls = patchCalls.filter((call) => call.projectId === 'project-b')
    expect(bCalls[1]?.body).toEqual({ content: 'Edit B kedua', version: nextVersionB })
  })

  it('ignores repeated history row clicks while a project detail is loading', async () => {
    const summary = makeSummary({ id: 'project-click', title: 'Proyek Klik' })
    const detailDeferred = deferred<Response>()
    let detailCalls = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.includes('/projects?page=1')) {
        return Promise.resolve(jsonResponse({ items: [summary], total: 1 }))
      }
      if (url.endsWith('/projects/project-click')) {
        detailCalls += 1
        return detailDeferred.promise
      }
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    await flush()
    await openHistory(host)

    await openProjectRow(host, 'Proyek Klik')
    await openProjectRow(host, 'Proyek Klik')

    expect(detailCalls).toBe(1)

    detailDeferred.resolve(jsonResponse(makeDetail(summary)))
    await flush()

    expect(host.querySelector('.workspace-page')).not.toBeNull()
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
