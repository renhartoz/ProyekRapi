// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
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

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return asyncCreateResponse('job_live_42', 'project_live_42')
      }
      if (url.endsWith('/jobs/job_live_42')) {
        return asyncJobResponse('job_live_42', 'project_live_42')
      }
      if (url.endsWith('/projects/project_live_42')) {
        return asyncDetailResponse(sampleResponse, {
          projectId: 'project_live_42',
          title: 'demo-app',
          templateType: 'NASA_SPACE_APPS',
        })
      }
      if (url.endsWith('/projects/export')) {
        return new Response(
          JSON.stringify({
            download_urls: {
              pdf_url: 'http://localhost:8000/api/v1/downloads/job_live_42_proposal.pdf',
              readme_url: 'http://localhost:8000/api/v1/downloads/job_live_42_README.md',
            },
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }
      return new Response(new Blob(['file-bytes']), { status: 200 })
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
    expect(host.querySelector('.toast')?.textContent).toContain(
      'Selesaikan semua klarifikasi sebelum mengekspor dokumen.',
    )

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

    vi.useFakeTimers()
    try {
      await act(async () => {
        ;(host.querySelector('.export-button') as HTMLButtonElement).click()
        await Promise.resolve()
      })
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_300)
      })
    } finally {
      vi.useRealTimers()
    }

    const exportCall = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith('/projects/export'),
    )
    expect(exportCall).toBeDefined()
    const exportPayload = JSON.parse(String(exportCall?.[1]?.body))
    expect(exportPayload.template_type).toBe('NASA_SPACE_APPS')
    expect(exportPayload.project_title).toBe('demo-app')
    expect(exportPayload.business_sections[0].content).toBe(
      'Dampak proyek adalah percepatan dokumentasi tim.',
    )
    expect(clickedDownloads).toEqual(['Proposal.pdf', 'README.md'])
    expect(host.querySelector('.toast')?.textContent).toContain('Dokumen final siap diunduh.')
  })

  it('regenerates NEEDS_INPUT clarification via /projects/generate preserving active job context', async () => {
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

    const updatedResponse = {
      ...initialResponse,
      overall_confidence: 92,
      autonomy_mode: 'AUTOMATE',
      outputs: {
        technical_readme: '# Clarify Repo',
        business_sections: [
          {
            section_id: 'sec_1',
            title: '1. Executive Summary',
            content: 'Target pengguna adalah tim engineering internal.',
            confidence_score: 94,
            mode: 'AUTOMATE',
            review_note: null,
          },
        ],
      },
    }

    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return asyncCreateResponse('job_clarify_1', 'project_clarify_1')
      }
      if (url.endsWith('/jobs/job_clarify_1')) {
        return asyncJobResponse('job_clarify_1', 'project_clarify_1')
      }
      if (url.endsWith('/projects/project_clarify_1')) {
        return asyncDetailResponse(initialResponse, {
          projectId: 'project_clarify_1',
          title: 'app',
          repoUrl: 'https://github.com/org/app',
        })
      }
      if (url.endsWith('/projects/generate')) {
        return jsonResponse(updatedResponse)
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

    await act(async () => {
      ;(host.querySelector('.clarification-submit') as HTMLButtonElement).click()
      await Promise.resolve()
    })

    const generateCall = fetchMock.mock.calls.find(([input]) =>
      String(input).endsWith('/projects/generate'),
    )
    expect(generateCall).toBeDefined()
    const secondBody = generateCall?.[1]?.body as FormData
    expect(secondBody.get('repo_url')).toBe('https://github.com/org/app')
    expect(secondBody.get('allowed_folders')).toBe('src, app')
    expect(String(secondBody.get('text_notes'))).toContain('Konteks dasar.')
    expect(String(secondBody.get('text_notes'))).toContain(
      'Pengguna utama adalah tim engineering internal.',
    )
    expect(host.querySelector('.score-badge.automate')?.textContent).toContain(
      'Terverifikasi otomatis',
    )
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

  it('disables export-button while clarification is pending and disables clarification-submit while export is pending', async () => {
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
    const updatedResponse = createSampleProjectResult({
      job_id: 'job_mutual_2',
      outputs: {
        technical_readme: '# Mutual Repo',
        business_sections: [
          {
            section_id: 'sec_1',
            title: 'Bab 1: Ringkasan',
            content: 'Ringkasan awal perlu dilengkapi.',
            confidence_score: 65,
            mode: 'NEEDS_INPUT',
            review_note: 'Masih perlu sedikit tambahan.',
          },
        ],
      },
    })

    let resolveClarification!: (value: Response) => void
    let resolveExport!: (value: Response) => void
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        return Promise.resolve(asyncCreateResponse('job_mutual_1', 'project_mutual_1'))
      }
      if (url.endsWith('/jobs/job_mutual_1')) {
        return Promise.resolve(asyncJobResponse('job_mutual_1', 'project_mutual_1'))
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
      if (url.endsWith('/projects/generate')) {
        return new Promise<Response>((resolve) => {
          resolveClarification = resolve
        })
      }
      if (url.endsWith('/projects/export')) {
        return new Promise<Response>((resolve) => {
          resolveExport = resolve
        })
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
        host.querySelector('#clarification-sec_1') as HTMLTextAreaElement,
        'Klarifikasi pertama.',
      )
    })

    act(() => {
      ;(host.querySelector('.clarification-submit') as HTMLButtonElement).click()
    })

    expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(true)
    expect((host.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(true)

    await act(async () => {
      resolveClarification(
        new Response(JSON.stringify(updatedResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      await Promise.resolve()
    })

    act(() => {
      setInputValue(
        host.querySelector('textarea.augment-editor') as HTMLTextAreaElement,
        'Ringkasan sudah dilengkapi secara manual.',
      )
      setInputValue(
        host.querySelector('#clarification-sec_1') as HTMLTextAreaElement,
        'Klarifikasi siap kirim.',
      )
    })

    expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)
    expect((host.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(false)

    vi.useFakeTimers()
    try {
      act(() => {
        ;(host.querySelector('.export-button') as HTMLButtonElement).click()
      })

      expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(true)
      expect((host.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(true)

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
      await act(async () => {
        await vi.advanceTimersByTimeAsync(1_300)
      })
    } finally {
      vi.useRealTimers()
    }

    expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)
    expect((host.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(false)
  })

  it('discards stale clarification response when switching to another project from History', async () => {
    const projectAResponse = createSampleProjectResult({
      job_id: 'job_project_a',
      outputs: {
        technical_readme: '# Project A',
        business_sections: [
          {
            section_id: 'sec_a',
            title: 'Bab 1: Proyek A',
            content: 'Konten asli Proyek A.',
            confidence_score: 95,
            mode: 'AUTOMATE',
            review_note: null,
          },
        ],
      },
    })
    const projectBResponse = createSampleProjectResult({
      job_id: 'job_project_b',
      outputs: {
        technical_readme: '# Project B',
        business_sections: [
          {
            section_id: 'sec_b',
            title: 'Bab 1: Proyek B',
            content: 'Perlu klarifikasi Proyek B.',
            confidence_score: 55,
            mode: 'NEEDS_INPUT',
            review_note: 'Tambahkan info Proyek B.',
          },
        ],
      },
    })
    const staleBUpdateResponse = createSampleProjectResult({
      job_id: 'job_project_b',
      outputs: {
        technical_readme: '# Project B Updated',
        business_sections: [
          {
            section_id: 'sec_b',
            title: 'Bab 1: Proyek B',
            content: 'Konten usang dari klarifikasi B.',
            confidence_score: 96,
            mode: 'AUTOMATE',
            review_note: null,
          },
        ],
      },
    })

    let resolveStaleClarification!: (value: Response) => void
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects') && init?.method === 'POST') {
        const project = String(init.body).includes('project-b') ? 'b' : 'a'
        return Promise.resolve(
          asyncCreateResponse(`job_project_${project}`, `project_${project}_id`),
        )
      }
      if (url.endsWith('/jobs/job_project_a')) {
        return Promise.resolve(asyncJobResponse('job_project_a', 'project_a_id'))
      }
      if (url.endsWith('/jobs/job_project_b')) {
        return Promise.resolve(asyncJobResponse('job_project_b', 'project_b_id'))
      }
      if (url.endsWith('/projects/project_a_id')) {
        return Promise.resolve(
          asyncDetailResponse(projectAResponse, {
            projectId: 'project_a_id',
            title: 'project-a',
            repoUrl: 'https://github.com/org/project-a',
          }),
        )
      }
      if (url.endsWith('/projects/project_b_id')) {
        return Promise.resolve(
          asyncDetailResponse(projectBResponse, {
            projectId: 'project_b_id',
            title: 'project-b',
            repoUrl: 'https://github.com/org/project-b',
          }),
        )
      }
      return new Promise<Response>((resolve) => {
        resolveStaleClarification = resolve
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)
    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })

    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/project-a',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan A')
    })
    await submitGeneration(host)

    act(() => {
      findSidebarItem(host, 'Buat Dokumen').click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/project-b',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan B')
    })
    await submitGeneration(host)

    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Proyek B')

    act(() => {
      setInputValue(
        host.querySelector('#clarification-sec_b') as HTMLTextAreaElement,
        'Klarifikasi Proyek B.',
      )
    })
    act(() => {
      ;(host.querySelector('.clarification-submit') as HTMLButtonElement).click()
    })

    act(() => {
      findSidebarItem(host, 'Riwayat').click()
    })

    const projectARow = Array.from(host.querySelectorAll('[role="button"]')).find((element) =>
      element.getAttribute('aria-label')?.includes('project-a'),
    ) as HTMLElement
    act(() => {
      projectARow.click()
    })

    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Proyek A')
    expect((host.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)

    await act(async () => {
      resolveStaleClarification(
        new Response(JSON.stringify(staleBUpdateResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      await Promise.resolve()
    })

    expect(host.querySelector('.section-nav strong')?.textContent).toBe('Proyek A')
    expect((host.querySelector('textarea.normal-editor') as HTMLTextAreaElement).value).toBe(
      'Konten asli Proyek A.',
    )
    expect(host.querySelector('.toast')).toBeNull()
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
