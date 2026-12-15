// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { AuthProfileContext } from '../lib/authSession'
import type { ProjectResult, TemplateType } from '../types'

function createSampleProjectResult(overrides: Partial<ProjectResult> = {}): ProjectResult {
  return {
    job_id: 'job_test_1',
    status: 'COMPLETED',
    overall_confidence: 86,
    autonomy_mode: 'NEEDS_INPUT',
    security_report: {
      scanned_files_count: 18,
      safe_files: [],
      blocked_sensitive_files: ['.env'],
    },
    audio_transcript: 'Ringkasan wawancara pengguna.',
    outputs: {
      technical_readme: '# Demo Repo',
      business_sections: [
        {
          section_id: 'sec_1',
          title: 'Bab 1: Ringkasan Eksekutif',
          content: 'Konten otomatis terverifikasi.',
          confidence_score: 95,
          mode: 'AUTOMATE',
          review_note: null,
        },
        {
          section_id: 'sec_2',
          title: '2. Arsitektur Solusi',
          content: 'Perlu pengecekan library deployment.',
          confidence_score: 82,
          mode: 'AUGMENT',
          review_note: 'Verifikasi layanan cloud yang dipakai.',
        },
        {
          section_id: 'sec_3',
          title: 'Bab 3: Target Pengguna',
          content: 'Informasi target pengguna masih kurang.',
          confidence_score: 60,
          mode: 'NEEDS_INPUT',
          review_note: 'Siapa pengguna utama sistem ini?',
        },
      ],
    },
    ...overrides,
  }
}

let container: HTMLDivElement | null = null
let root: Root | null = null

function mount(element: React.ReactElement): HTMLDivElement {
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

function asyncCreateResponse(jobId: string, projectId: string): Response {
  return jsonResponse({ job_id: jobId, project_id: projectId, status: 'QUEUED' }, 202)
}

function asyncJobResponse(jobId: string, projectId: string): Response {
  return jsonResponse({
    job_id: jobId,
    project_id: projectId,
    status: 'COMPLETED',
    step: 'COMPLETED',
    progress: 100,
    error_code: null,
    message: null,
    result_available: true,
  })
}

function asyncDetailResponse(
  result: ProjectResult,
  overrides: {
    projectId?: string
    title?: string
    repoUrl?: string
    templateType?: TemplateType
    sectionDrafts?: Record<string, string>
    readmeDraft?: string
  } = {},
): Response {
  return jsonResponse({
    summary: {
      id: overrides.projectId ?? `project_${result.job_id}`,
      title: overrides.title ?? 'Demo Repo',
      repo_url: overrides.repoUrl ?? 'https://github.com/user/demo-app',
      template_type: overrides.templateType ?? 'GEMASTIK',
      status: 'COMPLETED',
      updated_at: '2026-12-12T12:00:00Z',
    },
    result,
    section_drafts: overrides.sectionDrafts ?? {},
    readme_draft: overrides.readmeDraft ?? result.outputs.technical_readme,
    metrics: null,
  })
}

function auditResponse(
  sectionId: string,
  status: 'PASSED' | 'FAILED',
  score: number,
  findings: Array<{ code: string; severity: 'error' | 'warning'; message: string }> = [],
): Response {
  return jsonResponse({
    sections: [
      {
        section_id: sectionId,
        status,
        score,
        mode: status === 'PASSED' ? 'AUGMENT' : 'NEEDS_INPUT',
        review_note: '',
        findings,
        content_hash: 'sha256:audit',
        checked_at: '2026-12-13T06:00:00Z',
        fresh: true,
      },
    ],
  })
}

async function submitGeneration(host: HTMLDivElement): Promise<void> {
  await act(async () => {
    ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
  })
  await act(async () => {
    for (let index = 0; index < 12; index += 1) await Promise.resolve()
  })
}

beforeEach(() => {
  window.localStorage.clear()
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
})

describe('App boot', () => {
  it('opens directly on the Overview dashboard with no landing page or canvas', () => {
    const host = mount(<App />)

    expect(host.querySelector('.landing-page')).toBeNull()
    expect(host.querySelector('.landing-hero-plate')).toBeNull()
    expect(host.querySelector('canvas')).toBeNull()
    expect(host.querySelector('.portal-welcome')).toBeNull()
    expect(host.querySelector('aside svg')).not.toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe('Halo, Pengguna')
    expect(host.querySelector('[aria-current="page"]')?.textContent).toContain('Ringkasan')
    expect(host.textContent).toContain('Lihat contoh ruang kerja')
  })

  it('hydrates profile fields from the signed-in auth profile', () => {
    const host = mount(
      <AuthProfileContext.Provider
        value={{ name: 'Budi Santoso', email: 'budi@example.com', imageUrl: '' }}
      >
        <App />
      </AuthProfileContext.Provider>,
    )

    act(() => {
      findSidebarItem(host, 'Profil').click()
    })

    expect((host.querySelector('#profile-name') as HTMLInputElement).value).toBe('Budi Santoso')
    expect((host.querySelector('#profile-email') as HTMLInputElement).value).toBe(
      'budi@example.com',
    )
  })
})

describe('App end-to-end state coordination', () => {
  it('generates project, unlocks export after inline NEEDS_INPUT edit, isolates active job metadata, and records live history', async () => {
    const sampleResponse = createSampleProjectResult({
      job_id: 'job_live_42',
      status: 'COMPLETED',
      overall_confidence: 87,
      autonomy_mode: 'NEEDS_INPUT',
      security_report: {
        scanned_files_count: 14,
        safe_files: ['src/main.py'],
        blocked_sensitive_files: ['.env'],
      },
      audio_transcript: '',
      outputs: {
        technical_readme: '# Live Repo',
        business_sections: [
          {
            section_id: 'sec_3',
            title: '1. Project Summary',
            content: 'Butuh detail tambahan.',
            confidence_score: 62,
            mode: 'NEEDS_INPUT',
            review_note: 'Jelaskan dampak proyek.',
          },
        ],
      },
    })

    let liveDraft = 'Butuh detail tambahan.'
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return asyncCreateResponse('job_live_42', 'project_live_42')
      }
      if (url.endsWith('/jobs/job_live_42')) {
        return asyncJobResponse('job_live_42', 'project_live_42')
      }
      if (url.endsWith('/projects/project_live_42/sections/sec_3') && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as { content: string }
        liveDraft = payload.content
        return jsonResponse({ section_id: 'sec_3', content: liveDraft, version: 1 })
      }
      if (url.endsWith('/projects/project_live_42/audit') && init?.method === 'POST') {
        const passed = liveDraft.includes('Dampak proyek')
        return passed
          ? auditResponse('sec_3', 'PASSED', 84)
          : auditResponse('sec_3', 'FAILED', 62, [
              { code: 'TOO_SHORT', severity: 'error', message: 'Bagian terlalu pendek.' },
            ])
      }
      if (url.endsWith('/projects/project_live_42/readme') && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as { content: string }
        return jsonResponse({ content: payload.content, version: 1 })
      }
      if (url.endsWith('/projects/project_live_42/exports') && init?.method === 'POST') {
        return jsonResponse({
          download_urls: {
            pdf_url: 'http://localhost:8000/api/v1/downloads/job_live_42_proposal.pdf',
            readme_url: 'http://localhost:8000/api/v1/downloads/job_live_42_README.md',
          },
        })
      }
      if (url.endsWith('/projects/project_live_42')) {
        return asyncDetailResponse(sampleResponse, {
          projectId: 'project_live_42',
          title: 'demo-app',
          templateType: 'NASA_SPACE_APPS',
          sectionDrafts: { sec_3: liveDraft },
        })
      }
      return new Response('file-bytes', { status: 200 })
    })

    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValue('blob:download-item'),
      configurable: true,
      writable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloads.push(this.download)
    })

    const host = mount(<App />)

    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })

    const repoInput = host.querySelector('#repo') as HTMLInputElement
    const notesInput = host.querySelector('#notes') as HTMLTextAreaElement
    const nasaCard = Array.from(host.querySelectorAll('.template-card')).find((card) =>
      card.textContent?.includes('NASA Space Apps'),
    ) as HTMLButtonElement

    act(() => {
      setInputValue(repoInput, 'https://github.com/user/demo-app')
      setInputValue(notesInput, 'Catatan awal proyek')
      nasaCard.click()
    })

    await submitGeneration(host)

    expect(host.querySelector('.workspace-page')).not.toBeNull()
    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Project Summary')

    act(() => {
      ;(host.querySelector('.export-button') as HTMLButtonElement).click()
    })
    await act(async () => {
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })
    expect(document.querySelector('.export-warning-dialog')?.textContent).toContain(
      'Ekspor dokumen belum terverifikasi?',
    )
    const cancelExport = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Batal',
    )
    act(() => {
      cancelExport?.click()
    })

    const needsInputEditor = host.querySelector('textarea.augment-editor') as HTMLTextAreaElement
    act(() => {
      setInputValue(needsInputEditor, 'Dampak proyek adalah percepatan dokumentasi tim.')
    })

    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })
    act(() => {
      const nextRepoInput = host.querySelector('#repo') as HTMLInputElement
      setInputValue(nextRepoInput, 'https://github.com/user/other-repo')
      const clientCard = Array.from(host.querySelectorAll('.template-card')).find((card) =>
        card.textContent?.includes('Client Handover'),
      ) as HTMLButtonElement
      clientCard.click()
    })

    act(() => {
      findSidebarItem(host, 'Riwayat').click()
    })

    const row = Array.from(host.querySelectorAll('[role="button"]')).find((element) =>
      element.getAttribute('aria-label')?.includes('demo-app'),
    ) as HTMLElement
    expect(host.textContent).toContain('demo-app')
    expect(host.textContent).toContain('NASA Space Apps')
    expect(host.textContent).toContain('Terverifikasi')

    act(() => {
      row.click()
    })

    act(() => {
      ;(host.querySelector('.export-button') as HTMLButtonElement).click()
    })
    await vi.waitFor(
      () => {
        expect(host.querySelector('.toast')?.textContent).toContain('Dokumen final siap diunduh.')
      },
      { timeout: 3_000 },
    )
    expect(clickedDownloads).toEqual([])

    const auditCalls = fetchMock.mock.calls.filter(([url]) =>
      String(url).endsWith('/projects/project_live_42/audit'),
    )
    expect(auditCalls.length).toBeGreaterThanOrEqual(2)
    const exportCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/projects/project_live_42/exports'),
    )
    expect(exportCall).toBeDefined()
    const exportHeaders = (exportCall?.[1] as RequestInit | undefined)?.headers as
      Record<string, string> | undefined
    expect(exportHeaders?.['Idempotency-Key']).toBeTruthy()

    const pdfDownloadLink = Array.from(host.querySelectorAll('.toast-downloads a')).find(
      (link) => link.textContent === 'PDF',
    ) as HTMLAnchorElement | undefined
    const readmeDownloadLink = Array.from(host.querySelectorAll('.toast-downloads a')).find(
      (link) => link.textContent === 'README.md',
    ) as HTMLAnchorElement | undefined
    expect(pdfDownloadLink).toBeDefined()
    expect(readmeDownloadLink).toBeDefined()

    act(() => {
      pdfDownloadLink?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    })
    await vi.waitFor(() => {
      expect(clickedDownloads).toEqual(['Proposal.pdf'])
    })

    act(() => {
      readmeDownloadLink?.dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true }),
      )
    })
    await vi.waitFor(() => {
      expect(clickedDownloads).toEqual(['Proposal.pdf', 'README.md'])
    })

    act(() => {
      const editor = host.querySelector('textarea.augment-editor') as HTMLTextAreaElement | null
      if (editor) setInputValue(editor, 'Dampak proyek berubah setelah audit.')
    })
    expect(host.querySelector('.audit-stale')?.textContent).toContain('Audit kedaluwarsa')
  })

  it('applies Quick Fix, audits the section, and never calls the legacy generate route', async () => {
    const initialResponse = createSampleProjectResult({
      job_id: 'job_clarify_1',
      status: 'COMPLETED',
      overall_confidence: 70,
      autonomy_mode: 'NEEDS_INPUT',
      security_report: {
        scanned_files_count: 8,
        safe_files: [],
        blocked_sensitive_files: [],
      },
      audio_transcript: '',
      outputs: {
        technical_readme: '# Clarify Repo',
        business_sections: [
          {
            section_id: 'sec_1',
            title: '1. Executive Summary',
            content: 'Butuh klarifikasi target pengguna.',
            confidence_score: 60,
            mode: 'NEEDS_INPUT',
            review_note: 'Tambahkan target pengguna.',
          },
        ],
      },
    })

    let savedDraft = 'Butuh klarifikasi target pengguna.'
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return asyncCreateResponse('job_clarify_1', 'project_clarify_1')
      }
      if (url.endsWith('/jobs/job_clarify_1')) {
        return asyncJobResponse('job_clarify_1', 'project_clarify_1')
      }
      if (url.endsWith('/projects/project_clarify_1/sections/sec_1') && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as { content: string }
        savedDraft = payload.content
        return jsonResponse({ section_id: 'sec_1', content: savedDraft, version: 1 })
      }
      if (url.endsWith('/projects/project_clarify_1/audit') && init?.method === 'POST') {
        return auditResponse('sec_1', 'PASSED', 86)
      }
      if (url.endsWith('/projects/project_clarify_1')) {
        return asyncDetailResponse(initialResponse, {
          projectId: 'project_clarify_1',
          title: 'app',
          repoUrl: 'https://github.com/org/app',
        })
      }
      return new Response('{}', { status: 404 })
    })

    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)

    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })

    act(() => {
      setInputValue(host.querySelector('#repo') as HTMLInputElement, 'https://github.com/org/app')
      setInputValue(host.querySelector('#folders') as HTMLInputElement, 'src, app')
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Konteks dasar.')
    })

    await submitGeneration(host)

    const clarificationInput = host.querySelector('#clarification-sec_1') as HTMLTextAreaElement
    act(() => {
      setInputValue(clarificationInput, 'Pengguna utama adalah tim engineering internal.')
    })

    const submitButton = host.querySelector('.clarification-submit') as HTMLButtonElement
    expect(submitButton.disabled).toBe(false)
    expect(submitButton.textContent).toContain('Terapkan klarifikasi')

    await act(async () => {
      submitButton.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(savedDraft).toContain('### Klarifikasi')
    expect(savedDraft).toContain('Pengguna utama adalah tim engineering internal.')
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).endsWith('/projects/project_clarify_1/audit'),
      ),
    ).toBe(true)
    expect(
      fetchMock.mock.calls.some(([input]) => String(input).endsWith('/projects/generate')),
    ).toBe(false)
    expect(host.querySelector('.audit-passed')?.textContent).toContain('Bagian lulus audit')
  })

  it('shows mode-banner in CreateProjectView when VITE_API_MODE is mock', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    vi.resetModules()
    const { CreateProjectView: MockCreateView } =
      await import('../features/generator/CreateProjectView')

    const host = mount(
      <MockCreateView
        repoUrl=""
        allowedFolders=""
        template="GEMASTIK"
        audioFile={null}
        notes=""
        metrics={{
          target_users: '',
          problem: '',
          solution: '',
          impact_metrics: [],
          competitors: [],
          assumptions: [],
        }}
        notice=""
        isRecording={false}
        isPreparingRecording={false}
        isGenerating={false}
        unreadCount={0}
        profileImageUrl=""
        theme="light"
        onThemeChange={vi.fn()}
        plan="project"
        profileName="Pengguna"
        onRepoUrlChange={vi.fn()}
        onAllowedFoldersChange={vi.fn()}
        onTemplateChange={vi.fn()}
        onAudioFileSelect={vi.fn()}
        onNotesChange={vi.fn()}
        onMetricsChange={vi.fn()}
        onStartRecording={vi.fn()}
        onStopRecording={vi.fn()}
        onGenerate={vi.fn()}
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onSpotlight={vi.fn()}
      />,
    )

    expect(host.querySelector('.mode-banner')?.textContent).toContain('Mode Demo Aktif')
    vi.resetModules()
  })

  it('returns to CreateProjectView with a safe notice when project creation fails', async () => {
    let resolveCreate!: (value: Response) => void
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveCreate = resolve
    })
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(pendingFetch))

    const host = mount(<App />)
    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })

    act(() => {
      setInputValue(host.querySelector('#repo') as HTMLInputElement, 'https://github.com/org/fail')
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan uji')
    })

    act(() => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
    })

    expect(host.querySelector('.generating-page')).not.toBeNull()

    await act(async () => {
      resolveCreate(
        new Response(
          JSON.stringify({
            error_code: 'INVALID_REPO_URL',
            message: 'Repositori tidak ditemukan.',
          }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      await Promise.resolve()
    })

    expect(host.querySelector('.setup-page')).not.toBeNull()
    expect(host.querySelector('.form-error')?.textContent).toContain('Repositori tidak ditemukan.')
  })

  it('blocks export until the audit passes, then exports through the project route', async () => {
    const initialResponse = createSampleProjectResult({
      job_id: 'job_mutual_1',
      outputs: {
        technical_readme: '# Mutual Repo',
        business_sections: [
          {
            section_id: 'sec_1',
            title: 'Bab 1: Ringkasan',
            content: 'Butuh klarifikasi.',
            confidence_score: 58,
            mode: 'NEEDS_INPUT',
            review_note: 'Tambahkan ringkasan.',
          },
        ],
      },
    })

    let resolveExport!: (value: Response) => void
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return Promise.resolve(asyncCreateResponse('job_mutual_1', 'project_mutual_1'))
      }
      if (url.endsWith('/jobs/job_mutual_1')) {
        return Promise.resolve(asyncJobResponse('job_mutual_1', 'project_mutual_1'))
      }
      if (url.endsWith('/projects/project_mutual_1/sections/sec_1') && init?.method === 'PATCH') {
        return Promise.resolve(
          jsonResponse({ section_id: 'sec_1', content: 'Ringkasan manual.', version: 1 }),
        )
      }
      if (url.endsWith('/projects/project_mutual_1/audit') && init?.method === 'POST') {
        return Promise.resolve(auditResponse('sec_1', 'PASSED', 85))
      }
      if (url.endsWith('/projects/project_mutual_1/readme') && init?.method === 'PATCH') {
        const payload = JSON.parse(String(init.body)) as { content: string }
        return Promise.resolve(jsonResponse({ content: payload.content, version: 1 }))
      }
      if (url.endsWith('/projects/project_mutual_1/exports')) {
        return new Promise<Response>((resolve) => {
          resolveExport = resolve
        })
      }
      if (url.endsWith('/projects/project_mutual_1')) {
        return Promise.resolve(
          asyncDetailResponse(initialResponse, {
            projectId: 'project_mutual_1',
            title: 'mutual',
            repoUrl: 'https://github.com/org/mutual',
          }),
        )
      }
      return Promise.resolve(new Response(new Blob(['artifact']), { status: 200 }))
    })

    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValue('blob:mutual'),
      configurable: true,
      writable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const host = mount(<App />)
    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/mutual',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan awal')
    })

    await submitGeneration(host)

    act(() => {
      setInputValue(
        host.querySelector('textarea.augment-editor') as HTMLTextAreaElement,
        'Ringkasan sudah dilengkapi secara manual.',
      )
    })

    expect(host.querySelector('.clarification-form')).not.toBeNull()
    expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)

    const exportButton = host.querySelector('.export-button') as HTMLButtonElement
    await act(async () => {
      exportButton.click()
      exportButton.click()
      exportButton.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(exportButton.disabled).toBe(true)
    expect(exportButton.getAttribute('aria-busy')).toBe('true')
    expect(exportButton.querySelector('.export-spinner')).not.toBeNull()
    expect(exportButton.textContent).toContain('Menyiapkan ekspor...')

    await act(async () => {
      resolveExport(
        new Response(
          JSON.stringify({
            download_urls: {
              pdf_url: '/api/v1/downloads/job_mutual_2_proposal.pdf',
              readme_url: '/api/v1/downloads/job_mutual_2_README.md',
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      )
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    await vi.waitFor(() => {
      expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)
    })
    expect(host.querySelector('.export-spinner')).toBeNull()
    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).endsWith('/projects/project_mutual_1/audit'),
      ),
    ).toBe(true)
    const exportCalls = fetchMock.mock.calls.filter(
      ([input, init]) =>
        String(input).endsWith('/projects/project_mutual_1/exports') &&
        (init as RequestInit | undefined)?.method === 'POST',
    )
    expect(exportCalls).toHaveLength(1)
    const exportHeaders = (exportCalls[0]?.[1] as RequestInit | undefined)?.headers as
      Record<string, string> | undefined
    expect(exportHeaders?.['Idempotency-Key']).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('exports unverified sections after confirmation', async () => {
    const initialResponse = createSampleProjectResult({
      job_id: 'job_unverified_1',
      outputs: {
        technical_readme: '# Unverified Repo',
        business_sections: [
          {
            section_id: 'sec_1',
            title: 'Bab 1: Ringkasan',
            content: 'Butuh verifikasi.',
            confidence_score: 55,
            mode: 'NEEDS_INPUT',
            review_note: 'Tambahkan bukti.',
          },
        ],
      },
    })
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return Promise.resolve(asyncCreateResponse('job_unverified_1', 'project_unverified_1'))
      }
      if (url.endsWith('/jobs/job_unverified_1')) {
        return Promise.resolve(asyncJobResponse('job_unverified_1', 'project_unverified_1'))
      }
      if (
        url.endsWith('/projects/project_unverified_1/sections/sec_1') &&
        init?.method === 'PATCH'
      ) {
        return Promise.resolve(jsonResponse({ section_id: 'sec_1', content: 'Isi', version: 1 }))
      }
      if (url.endsWith('/projects/project_unverified_1/readme') && init?.method === 'PATCH') {
        return Promise.resolve(jsonResponse({ content: '# Unverified Repo', version: 1 }))
      }
      if (url.endsWith('/projects/project_unverified_1/audit') && init?.method === 'POST') {
        return Promise.resolve(auditResponse('sec_1', 'FAILED', 55))
      }
      if (url.includes('/projects/project_unverified_1/exports')) {
        return Promise.resolve(
          jsonResponse({
            download_urls: {
              pdf_url: 'http://localhost:8000/api/v1/downloads/job_unverified_1_proposal.pdf',
              readme_url: 'http://localhost:8000/api/v1/downloads/job_unverified_1_README.md',
            },
          }),
        )
      }
      if (url.endsWith('/projects/project_unverified_1')) {
        return Promise.resolve(
          asyncDetailResponse(initialResponse, {
            projectId: 'project_unverified_1',
            title: 'unverified',
            repoUrl: 'https://github.com/org/unverified',
          }),
        )
      }
      return Promise.resolve(new Response(new Blob(['artifact']), { status: 200 }))
    })
    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValue('blob:unverified'),
      configurable: true,
      writable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    const host = mount(<App />)
    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/unverified',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan')
    })

    await submitGeneration(host)

    await act(async () => {
      ;(host.querySelector('.export-button') as HTMLButtonElement).click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    const confirmButton = Array.from(document.querySelectorAll('button')).find(
      (button) => button.textContent === 'Tetap ekspor',
    ) as HTMLButtonElement | undefined
    expect(confirmButton).toBeDefined()

    await act(async () => {
      confirmButton?.click()
      await Promise.resolve()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(
      fetchMock.mock.calls.some(([input]) =>
        String(input).includes(
          '/projects/project_unverified_1/exports?acknowledge_unverified=true',
        ),
      ),
    ).toBe(true)
  })

  it('stops acquired MediaStream tracks when unmounted while getUserMedia is pending', async () => {
    const stopTrack = vi.fn()
    let resolveStream!: (stream: MediaStream) => void
    const getUserMediaMock = vi.fn(
      () =>
        new Promise<MediaStream>((resolve) => {
          resolveStream = resolve
        }),
    )
    const originalMediaDevicesDescriptor = Object.getOwnPropertyDescriptor(
      navigator,
      'mediaDevices',
    )
    Object.defineProperty(navigator, 'mediaDevices', {
      value: { getUserMedia: getUserMediaMock },
      configurable: true,
    })
    vi.stubGlobal('MediaRecorder', class {})

    try {
      const host = mount(<App />)
      act(() => {
        findSidebarItem(host, 'Buat Dokumen').click()
      })

      act(() => {
        ;(host.querySelector('.record-audio-button') as HTMLButtonElement).click()
      })
      expect(getUserMediaMock).toHaveBeenCalledTimes(1)

      act(() => {
        root?.unmount()
      })
      root = null

      await act(async () => {
        resolveStream({
          getTracks: () => [{ stop: stopTrack }],
        } as unknown as MediaStream)
        await Promise.resolve()
      })

      expect(stopTrack).toHaveBeenCalledTimes(1)
    } finally {
      if (originalMediaDevicesDescriptor) {
        Object.defineProperty(navigator, 'mediaDevices', originalMediaDevicesDescriptor)
      } else {
        delete (navigator as unknown as { mediaDevices?: MediaDevices }).mediaDevices
      }
    }
  })
})
