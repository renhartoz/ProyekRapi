// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import type { JobStep, ProjectResult, TemplateType } from '../types'

function buildResult(overrides: Partial<ProjectResult> = {}): ProjectResult {
  return {
    job_id: 'job_async_1',
    status: 'COMPLETED',
    overall_confidence: 91,
    autonomy_mode: 'AUTOMATE',
    security_report: {
      scanned_files_count: 12,
      safe_files: ['src/main.ts'],
      blocked_sensitive_files: ['.env'],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '# README awal',
      business_sections: [
        {
          section_id: 'sec_1',
          title: '1. Project Summary',
          content: 'Konten awal dari pipeline.',
          confidence_score: 93,
          mode: 'AUTOMATE',
          review_note: null,
        },
      ],
    },
    ...overrides,
  }
}

function buildDetail(
  result: ProjectResult,
  overrides: {
    projectId?: string
    title?: string
    repoUrl?: string
    templateType?: TemplateType
    sectionDrafts?: Record<string, string>
    readmeDraft?: string
  } = {},
): Record<string, unknown> {
  return {
    summary: {
      id: overrides.projectId ?? 'project_async_1',
      title: overrides.title ?? 'demo-app',
      repo_url: overrides.repoUrl ?? 'https://github.com/user/demo-app',
      template_type: overrides.templateType ?? 'GEMASTIK',
      status: 'COMPLETED',
      updated_at: '2026-12-12T12:00:00Z',
    },
    result,
    section_drafts: overrides.sectionDrafts ?? {},
    readme_draft: overrides.readmeDraft ?? result.outputs.technical_readme,
    metrics: null,
  }
}

function jobStatus(
  jobId: string,
  projectId: string,
  overrides: {
    status?: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED'
    step?: JobStep
    progress?: number
    errorCode?: string | null
    message?: string | null
    resultAvailable?: boolean
  } = {},
): Record<string, unknown> {
  return {
    job_id: jobId,
    project_id: projectId,
    status: overrides.status ?? 'RUNNING',
    step: overrides.step ?? 'GENERATING_SECTIONS',
    progress: overrides.progress ?? 50,
    error_code: overrides.errorCode ?? null,
    message: overrides.message ?? null,
    result_available: overrides.resultAvailable ?? false,
  }
}

function createAccepted(jobId: string, projectId: string): Response {
  return jsonResponse({ job_id: jobId, project_id: projectId, status: 'QUEUED' }, 202)
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

function headerValue(init: RequestInit | undefined, name: string): string {
  const headers = init?.headers
  if (headers instanceof Headers) return headers.get(name) ?? ''
  if (Array.isArray(headers)) {
    const match = headers.find(([key]) => key.toLowerCase() === name.toLowerCase())
    return match ? String(match[1]) : ''
  }
  if (headers && typeof headers === 'object') {
    const record = headers as Record<string, string>
    const key = Object.keys(record).find(
      (candidate) => candidate.toLowerCase() === name.toLowerCase(),
    )
    return key ? record[key] : ''
  }
  return ''
}

function createRequestBody(init: RequestInit | undefined): Record<string, unknown> {
  return JSON.parse(String(init?.body)) as Record<string, unknown>
}

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(): HTMLDivElement {
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  act(() => {
    root?.render(<App />)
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

function openCreatePage(host: HTMLElement): void {
  act(() => {
    findSidebarItem(host, 'Buat Dokumen').click()
  })
}

function fillForm(host: HTMLElement, repoUrl: string, notes: string): void {
  act(() => {
    setInputValue(host.querySelector('#repo') as HTMLInputElement, repoUrl)
    setInputValue(host.querySelector('#folders') as HTMLInputElement, 'src')
    setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, notes)
  })
}

async function startGeneration(host: HTMLElement): Promise<void> {
  await act(async () => {
    ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
  })
  await flushMicrotasks()
}

function attachAudioMemo(host: HTMLElement): File {
  const input = host.querySelector('input[type="file"]') as HTMLInputElement
  const file = new File(['audio-bytes'], 'memo.wav', { type: 'audio/wav' })
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  act(() => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  return file
}

async function flushMicrotasks(): Promise<void> {
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve()
  })
}

async function advance(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

function progressValue(host: HTMLElement): string | null {
  return host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow') ?? null
}

function activeStepText(host: HTMLElement): string {
  return host.querySelector('.generation-step[aria-current="step"]')?.textContent ?? ''
}

function formError(host: HTMLElement): string {
  return host.querySelector('.form-error')?.textContent ?? ''
}

beforeEach(() => {
  window.localStorage.clear()
  vi.useFakeTimers()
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
})

describe('App async generation lifecycle', () => {
  it('creates a job, renders server progress, then hydrates the workspace from the project detail', async () => {
    const result = buildResult()
    let jobCall = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return createAccepted('job_async_1', 'project_async_1')
      }
      if (url.endsWith('/jobs/job_async_1')) {
        jobCall += 1
        if (jobCall === 1) {
          return jsonResponse(
            jobStatus('job_async_1', 'project_async_1', {
              step: 'GENERATING_SECTIONS',
              progress: 60,
            }),
          )
        }
        if (jobCall === 2) {
          return jsonResponse(
            jobStatus('job_async_1', 'project_async_1', {
              step: 'VERIFYING',
              progress: 75,
            }),
          )
        }
        return jsonResponse(
          jobStatus('job_async_1', 'project_async_1', {
            status: 'COMPLETED',
            step: 'COMPLETED',
            progress: 100,
            resultAvailable: true,
          }),
        )
      }
      if (url.endsWith('/projects/project_async_1')) {
        return jsonResponse(
          buildDetail(result, {
            sectionDrafts: { sec_1: 'Draf final dari server.' },
            readmeDraft: '# README dari server',
          }),
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/demo-app', 'Catatan rinci')
    await startGeneration(host)

    const createInit = fetchMock.mock.calls[0]?.[1]
    expect(headerValue(createInit, 'Idempotency-Key')).toMatch(/^[0-9a-f-]{36}$/)
    expect(createRequestBody(createInit)).toEqual({
      repo_url: 'https://github.com/user/demo-app',
      template_type: 'GEMASTIK',
      text_notes: 'Catatan rinci',
      allowed_folders: 'src',
      metrics: null,
    })

    expect(host.querySelector('.generating-page')).not.toBeNull()
    expect(progressValue(host)).toBe('60')
    expect(activeStepText(host)).toContain('Menyusun bagian proposal')

    await advance(1_000)
    expect(progressValue(host)).toBe('60')
    expect(activeStepText(host)).toContain('Menyusun bagian proposal')

    await advance(500)
    expect(progressValue(host)).toBe('75')
    expect(activeStepText(host)).toContain('Memverifikasi kualitas dokumen')

    await advance(1_500)
    expect(host.querySelector('.generating-page')).toBeNull()
    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Project Summary')
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Draf final dari server.',
    )

    const technicalTab = Array.from(host.querySelectorAll('[role="tab"]'))[0] as
      HTMLElement | undefined
    act(() => {
      technicalTab?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
    })
    expect(
      (host.querySelector('textarea[aria-label="Editor README teknis"]') as HTMLTextAreaElement)
        .value,
    ).toBe('# README dari server')

    act(() => {
      findSidebarItem(host, 'Riwayat').click()
    })
    expect(host.textContent).toContain('demo-app')
    expect(host.textContent).toContain('Terverifikasi')
  })

  it('returns to the create view with a safe notice when the job fails', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return createAccepted('job_failed_1', 'project_failed_1')
      }
      if (url.endsWith('/jobs/job_failed_1')) {
        return jsonResponse(
          jobStatus('job_failed_1', 'project_failed_1', {
            status: 'FAILED',
            step: 'FAILED',
            progress: 35,
            errorCode: 'INTERNAL_SERVER_ERROR',
            message: 'Traceback: password=secret di postgres://internal',
          }),
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/gagal', 'Catatan gagal')
    await startGeneration(host)
    await flushMicrotasks()

    expect(host.querySelector('.generating-page')).toBeNull()
    expect(host.querySelector('.setup-page')).not.toBeNull()
    expect(formError(host)).toContain('Proses pembuatan dokumen gagal di server.')
    expect(formError(host)).not.toContain('Traceback')
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/projects/project_failed_1')),
    ).toBe(false)
  })

  it('aborts polling on navigation and ignores the late create response', async () => {
    let resolveCreate!: (value: Response) => void
    const pendingCreate = new Promise<Response>((resolve) => {
      resolveCreate = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      if (String(input).endsWith('/projects')) return pendingCreate
      return Promise.resolve(jsonResponse(jobStatus('job_abort_1', 'project_abort_1')))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/abort', 'Catatan abort')
    await startGeneration(host)

    expect(host.querySelector('.generating-page')).not.toBeNull()
    expect(progressValue(host)).toBe('0')
    await advance(5_000)
    expect(progressValue(host)).toBe('0')
    expect(host.querySelector('.generation-step[aria-current="step"]')).toBeNull()

    act(() => {
      findSidebarItem(host, 'Riwayat').click()
    })
    expect(host.querySelector('.generating-page')).toBeNull()
    expect(host.textContent).toContain('Riwayat proyek')

    await act(async () => {
      resolveCreate(createAccepted('job_abort_1', 'project_abort_1'))
    })
    await flushMicrotasks()
    await advance(3_000)

    expect(host.textContent).toContain('Riwayat proyek')
    expect(host.querySelector('.workspace-page')).toBeNull()
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/jobs/'))).toBe(false)
  })

  it('ignores a stale job from a previous generation when a newer session completes', async () => {
    let resolveJobA!: (value: Response) => void
    const pendingJobA = new Promise<Response>((resolve) => {
      resolveJobA = resolve
    })
    const resultA = buildResult({ job_id: 'job_stale_a' })
    const resultB = buildResult({
      job_id: 'job_stale_b',
      outputs: {
        technical_readme: '# README B',
        business_sections: [
          {
            section_id: 'sec_b',
            title: '1. Proyek B',
            content: 'Konten proyek B.',
            confidence_score: 90,
            mode: 'AUTOMATE',
            review_note: null,
          },
        ],
      },
    })

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        const body = createRequestBody(init)
        return String(body.repo_url).includes('stale-a')
          ? createAccepted('job_stale_a', 'project_stale_a')
          : createAccepted('job_stale_b', 'project_stale_b')
      }
      if (url.endsWith('/jobs/job_stale_a')) return pendingJobA
      if (url.endsWith('/jobs/job_stale_b')) {
        return jsonResponse(
          jobStatus('job_stale_b', 'project_stale_b', {
            status: 'COMPLETED',
            step: 'COMPLETED',
            progress: 100,
            resultAvailable: true,
          }),
        )
      }
      if (url.endsWith('/projects/project_stale_b')) {
        return jsonResponse(
          buildDetail(resultB, {
            projectId: 'project_stale_b',
            title: 'Proyek B',
            repoUrl: 'https://github.com/user/stale-b',
          }),
        )
      }
      if (url.endsWith('/projects/project_stale_a')) {
        return jsonResponse(
          buildDetail(resultA, {
            projectId: 'project_stale_a',
            title: 'Proyek A',
            repoUrl: 'https://github.com/user/stale-a',
          }),
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/stale-a', 'Catatan A')
    await startGeneration(host)
    await flushMicrotasks()
    expect(host.querySelector('.generating-page')).not.toBeNull()

    openCreatePage(host)
    expect(host.querySelector('.generating-page')).toBeNull()

    fillForm(host, 'https://github.com/user/stale-b', 'Catatan B')
    await startGeneration(host)
    await flushMicrotasks()
    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Proyek B')

    await act(async () => {
      resolveJobA(
        jsonResponse(
          jobStatus('job_stale_a', 'project_stale_a', {
            status: 'COMPLETED',
            step: 'COMPLETED',
            progress: 100,
            resultAvailable: true,
          }),
        ),
      )
    })
    await flushMicrotasks()
    await advance(3_000)

    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Proyek B')
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Konten proyek B.',
    )
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).includes('/projects/project_stale_a')),
    ).toBe(false)
  })

  it('returns to create with a session notice when creation is unauthorized', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return jsonResponse(
          { error_code: 'UNAUTHORIZED', message: 'Token Clerk tidak valid.' },
          401,
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/unauthorized', 'Catatan sesi')
    await startGeneration(host)

    expect(host.querySelector('.setup-page')).not.toBeNull()
    expect(formError(host)).toContain(
      'Sesi Anda berakhir. Silakan masuk kembali untuk melanjutkan.',
    )
    expect(formError(host)).not.toContain('Token Clerk tidak valid.')
  })

  it('reuses the idempotency key when the same submission is retried and rotates it for new inputs', async () => {
    const keys: string[] = []
    let createCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        createCalls += 1
        keys.push(headerValue(init, 'Idempotency-Key'))
        if (createCalls === 1) throw new TypeError('Failed to fetch')
        return createAccepted('job_retry_1', 'project_retry_1')
      }
      if (url.endsWith('/jobs/job_retry_1')) {
        return jsonResponse(
          jobStatus('job_retry_1', 'project_retry_1', {
            status: 'COMPLETED',
            step: 'COMPLETED',
            progress: 100,
            resultAvailable: true,
          }),
        )
      }
      if (url.endsWith('/projects/project_retry_1')) {
        return jsonResponse(buildDetail(buildResult({ job_id: 'job_retry_1' })))
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/retry', 'Catatan retry')
    await startGeneration(host)
    expect(formError(host)).toContain('Backend tidak dapat dihubungi')

    await startGeneration(host)
    await flushMicrotasks()
    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect(keys[0]).toBe(keys[1])

    openCreatePage(host)
    fillForm(host, 'https://github.com/user/retry', 'Catatan retry berubah')
    await startGeneration(host)
    await flushMicrotasks()

    expect(keys[2]).toBeDefined()
    expect(keys[2]).not.toBe(keys[0])
  })

  it('processes audio submissions through the legacy synchronous path without creating an async project', async () => {
    const legacyResult = buildResult({ job_id: 'job_audio_1' })
    let resolveGenerate!: (value: Response) => void
    const pendingGenerate = new Promise<Response>((resolve) => {
      resolveGenerate = resolve
    })
    const fetchMock = vi.fn((input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).endsWith('/projects/generate')) return pendingGenerate
      return Promise.resolve(new Response('{}', { status: 404 }))
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/audio', 'Catatan dengan audio')
    attachAudioMemo(host)
    await startGeneration(host)

    expect(host.querySelector('.generating-page')).not.toBeNull()
    expect(host.textContent).toContain('Memo suara masih diproses melalui alur sinkron')
    expect(host.querySelector('.generation-step')).toBeNull()
    expect(host.querySelector('[role="progressbar"]')).toBeNull()

    await act(async () => {
      resolveGenerate(jsonResponse(legacyResult))
    })
    await flushMicrotasks()

    expect(host.querySelector('.workspace-page')).not.toBeNull()
    const generateCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/projects/generate'),
    )
    expect(generateCall).toBeDefined()
    const body = generateCall?.[1]?.body as FormData
    expect((body.get('audio_file') as File).name).toBe('memo.wav')
    expect(fetchMock.mock.calls.some(([url]) => String(url).endsWith('/projects'))).toBe(false)
  })

  it('returns to create and keeps the idempotency key when the completed project detail fails to load', async () => {
    const keys: string[] = []
    let detailCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        keys.push(headerValue(init, 'Idempotency-Key'))
        return createAccepted('job_detail_1', 'project_detail_1')
      }
      if (url.endsWith('/jobs/job_detail_1')) {
        return jsonResponse(
          jobStatus('job_detail_1', 'project_detail_1', {
            status: 'COMPLETED',
            step: 'COMPLETED',
            progress: 100,
            resultAvailable: true,
          }),
        )
      }
      if (url.endsWith('/projects/project_detail_1')) {
        detailCalls += 1
        if (detailCalls === 1) {
          return jsonResponse(
            { error_code: 'INTERNAL_SERVER_ERROR', message: 'Kolom draft rusak di database.' },
            500,
          )
        }
        return jsonResponse(buildDetail(buildResult({ job_id: 'job_detail_1' })))
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/detail', 'Catatan detail')
    await startGeneration(host)

    expect(host.querySelector('.setup-page')).not.toBeNull()
    expect(formError(host)).toContain('detail proyek gagal dimuat')
    expect(formError(host)).not.toContain('Kolom draft rusak')
    expect(keys).toHaveLength(1)

    await startGeneration(host)
    await flushMicrotasks()

    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect(keys).toHaveLength(2)
    expect(keys[1]).toBe(keys[0])
  })

  it('maps non-401 job status errors to a fixed Indonesian notice', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return createAccepted('job_missing_1', 'project_missing_1')
      }
      if (url.endsWith('/jobs/job_missing_1')) {
        return jsonResponse(
          { error_code: 'NOT_FOUND', message: 'Job internal tidak ditemukan.' },
          404,
        )
      }
      return new Response('{}', { status: 404 })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount()
    openCreatePage(host)
    fillForm(host, 'https://github.com/user/missing', 'Catatan hilang')
    await startGeneration(host)

    expect(host.querySelector('.setup-page')).not.toBeNull()
    expect(formError(host)).toContain('Status pekerjaan tidak dapat dipantau saat ini.')
    expect(formError(host)).not.toContain('Job internal tidak ditemukan.')
  })
})
