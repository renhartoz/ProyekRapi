import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiClientError,
  configureAuth,
  createExport,
  createProject,
  exportProject,
  generateProject,
  getJob,
  getProject,
  isMockApi,
  listProjects,
  saveReadmeDraft,
  saveSectionDraft,
} from '../services/projectApi'
import type { ApiErrorCode } from '../types'

function createValidProjectResponse(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    job_id: 'job_98765abc',
    status: 'COMPLETED',
    overall_confidence: 88.5,
    autonomy_mode: 'AUGMENT',
    security_report: {
      scanned_files_count: 12,
      blocked_sensitive_files: ['.env'],
    },
    audio_transcript: 'Transkrip demo.',
    outputs: {
      technical_readme: '# ProyekRapi AI',
      business_sections: [
        {
          section_id: 'sec_1',
          title: 'Bab 1: Latar Belakang',
          content: 'Konten awal.',
          confidence_score: 94,
          mode: 'AUTOMATE',
          review_note: null,
        },
      ],
    },
    ...overrides,
  }
}

describe('projectApi', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('defaults isMockApi to false when VITE_API_MODE is not mock', () => {
    expect(isMockApi).toBe(false)
  })

  it('enables mock mode only when VITE_API_MODE is mock', async () => {
    vi.stubEnv('VITE_API_MODE', 'mock')
    vi.resetModules()
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    const mockApiModule = await import('../services/projectApi')
    expect(mockApiModule.isMockApi).toBe(true)

    const result = await mockApiModule.generateProject({
      repoUrl: 'https://github.com/user/repo',
      templateType: 'GEMASTIK',
      audioFile: null,
      textNotes: 'Catatan proyek',
      allowedFolders: '',
    })

    expect(fetchMock).not.toHaveBeenCalled()
    expect(result.job_id).toBe('job_98765abc')
    expect(
      result.outputs.business_sections.find((section) => section.mode === 'NEEDS_INPUT')
        ?.review_note,
    ).toBeTruthy()
  })

  it('sends exact FormData keys on generateProject and normalizes response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(createValidProjectResponse()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const audioFile = new File(['audio-bytes'], 'memo.wav', { type: 'audio/wav' })
    const result = await generateProject({
      repoUrl: 'https://github.com/user/repo',
      templateType: 'GEMASTIK',
      audioFile,
      textNotes: 'Catatan tambahan',
      allowedFolders: 'src,app',
    })

    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/generate')
    expect(requestInit.method).toBe('POST')
    expect(requestInit.body).toBeInstanceOf(FormData)

    const body = requestInit.body as FormData
    expect(body.get('repo_url')).toBe('https://github.com/user/repo')
    expect(body.get('template_type')).toBe('GEMASTIK')
    expect(body.get('audio_file')).toBeInstanceOf(File)
    expect(body.get('text_notes')).toBe('Catatan tambahan')
    expect(body.get('allowed_folders')).toBe('src,app')

    expect(result.security_report.safe_files).toEqual([])
  })

  it('omits optional FormData fields when empty', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(createValidProjectResponse()), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    await generateProject({
      repoUrl: 'https://github.com/user/repo',
      templateType: 'NASA_SPACE_APPS',
      audioFile: null,
      textNotes: '',
      allowedFolders: '',
    })

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    const body = requestInit.body as FormData
    expect(body.has('audio_file')).toBe(false)
    expect(body.has('text_notes')).toBe(false)
    expect(body.has('allowed_folders')).toBe(false)
  })

  it.each<[number, ApiErrorCode, string]>([
    [400, 'INVALID_REPO_URL', 'Repositori tidak ditemukan atau bersifat privat tanpa token akses.'],
    [400, 'MISSING_CONTEXT', 'Harap unggah audio atau isi catatan teks.'],
    [400, 'INVALID_INPUT', 'Format input tidak valid.'],
    [404, 'NOT_FOUND', 'Berkas tidak ditemukan.'],
    [429, 'RATE_LIMIT_EXCEEDED', 'Batas permintaan API tercapai.'],
    [500, 'INTERNAL_SERVER_ERROR', 'Terjadi kesalahan pada server.'],
  ])(
    'throws ApiClientError preserving status %i and error_code %s',
    async (status, errorCode, message) => {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error_code: errorCode, message }), {
            status,
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )

      try {
        await generateProject({
          repoUrl: 'https://github.com/user/repo',
          templateType: 'GEMASTIK',
          audioFile: null,
          textNotes: 'Catatan',
          allowedFolders: '',
        })
        expect.unreachable()
      } catch (error) {
        expect(error).toBeInstanceOf(ApiClientError)
        if (error instanceof ApiClientError) {
          expect(error.status).toBe(status)
          expect(error.errorCode).toBe(errorCode)
          expect(error.message).toBe(message)
        }
      }
    },
  )

  it('normalizes whitespace-only error_code to undefined and trims surrounding whitespace', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error_code: '   ', message: 'Gagal diproses.' }), {
          status: 400,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    try {
      await generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError)
      if (error instanceof ApiClientError) {
        expect(error.errorCode).toBeUndefined()
        expect(error.message).toBe('Gagal diproses.')
      }
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error_code: '  INVALID_INPUT  ', message: 'Input tidak valid.' }),
          {
            status: 400,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      ),
    )

    try {
      await generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError)
      if (error instanceof ApiClientError) {
        expect(error.errorCode).toBe('INVALID_INPUT')
      }
    }
  })

  it('throws ApiClientError on network failure or non-JSON backend response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')))

    await expect(
      generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      }),
    ).rejects.toBeInstanceOf(ApiClientError)

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>502 Bad Gateway</html>', { status: 502 })),
    )

    await expect(
      generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      }),
    ).rejects.toMatchObject({
      status: 502,
      message: 'Backend mengembalikan respons yang tidak valid.',
    })
  })

  it('maps non-JSON 413 and 504 edge responses to localized ApiClientError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('FUNCTION_PAYLOAD_TOO_LARGE', { status: 413 })),
    )

    try {
      await generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError)
      if (error instanceof ApiClientError) {
        expect(error.status).toBe(413)
        expect(error.errorCode).toBe('PAYLOAD_TOO_LARGE')
        expect(error.message).toBe(
          'Ukuran berkas atau payload melebihi batas server. Gunakan berkas audio yang lebih kecil.',
        )
      }
    }

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('FUNCTION_INVOCATION_TIMEOUT', { status: 504 })),
    )

    try {
      await generateProject({
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        audioFile: null,
        textNotes: 'Catatan',
        allowedFolders: '',
      })
      expect.unreachable()
    } catch (error) {
      expect(error).toBeInstanceOf(ApiClientError)
      if (error instanceof ApiClientError) {
        expect(error.status).toBe(504)
        expect(error.errorCode).toBe('GATEWAY_TIMEOUT')
        expect(error.message).toBe(
          'Waktu proses server habis (timeout). Coba lagi atau batasi folder repositori yang dipindai.',
        )
      }
    }
  })

  it('rejects malformed 200 OK generateProject payloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ job_id: 'job_1' }), {
          status: 200,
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
    ).rejects.toThrow()
  })

  it('sends exact JSON payload on exportProject and validates download_urls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          download_urls: {
            pdf_url: 'http://localhost:8000/api/v1/downloads/job_98765abc_proposal.pdf',
            readme_url: 'http://localhost:8000/api/v1/downloads/job_98765abc_README.md',
          },
        }),
        {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await exportProject({
      jobId: 'job_98765abc',
      templateType: 'CLIENT_HANDOVER',
      projectTitle: 'ProyekRapi AI',
      technicalReadme: '# ProyekRapi AI',
      businessSections: [
        {
          section_id: 'sec_1',
          title: '1. Ringkasan Proyek',
          content: 'Final content.',
        },
      ],
    })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/export')
    expect(requestInit.method).toBe('POST')
    expect(requestInit.headers).toEqual({ 'Content-Type': 'application/json' })
    expect(JSON.parse(String(requestInit.body))).toEqual({
      job_id: 'job_98765abc',
      template_type: 'CLIENT_HANDOVER',
      project_title: 'ProyekRapi AI',
      technical_readme: '# ProyekRapi AI',
      business_sections: [
        {
          section_id: 'sec_1',
          title: '1. Ringkasan Proyek',
          content: 'Final content.',
        },
      ],
    })

    expect(result.download_urls.pdf_url).toContain('proposal.pdf')
    expect(result.download_urls.readme_url).toContain('README.md')
  })

  it('throws ApiClientError on exportProject failure and rejects malformed export payloads', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error_code: 'INTERNAL_SERVER_ERROR',
            message: 'PDF rendering failed.',
          }),
          {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          },
        ),
      ),
    )

    await expect(
      exportProject({
        jobId: 'job_1',
        templateType: 'GEMASTIK',
        projectTitle: 'Repo',
        technicalReadme: '# Readme',
        businessSections: [{ section_id: 'sec_1', title: 'Bab 1', content: 'Isi' }],
      }),
    ).rejects.toMatchObject({
      status: 500,
      errorCode: 'INTERNAL_SERVER_ERROR',
      message: 'PDF rendering failed.',
    })

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ download_urls: { pdf_url: 'only-pdf' } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    await expect(
      exportProject({
        jobId: 'job_1',
        templateType: 'GEMASTIK',
        projectTitle: 'Repo',
        technicalReadme: '# Readme',
        businessSections: [{ section_id: 'sec_1', title: 'Bab 1', content: 'Isi' }],
      }),
    ).rejects.toThrow()
  })
})

describe('projectApi async flow', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
    vi.resetModules()
    configureAuth({ getToken: async () => null, onUnauthorized: () => {} })
  })

  it('creates a project with authorization and idempotency headers on 202', async () => {
    configureAuth({ getToken: async () => 'clerk-token', onUnauthorized: () => {} })
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ job_id: 'job-1', project_id: 'project-1', status: 'QUEUED' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const result = await createProject(
      {
        repoUrl: ' https://github.com/user/repo ',
        templateType: 'GEMASTIK',
        textNotes: 'Catatan proyek',
      },
      ' idem-123 ',
    )

    expect(result).toEqual({ job_id: 'job-1', project_id: 'project-1', status: 'QUEUED' })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects')
    expect(requestInit.method).toBe('POST')
    expect(requestInit.headers).toMatchObject({
      'Content-Type': 'application/json',
      'Idempotency-Key': 'idem-123',
      Authorization: 'Bearer clerk-token',
    })
    expect(JSON.parse(String(requestInit.body))).toEqual({
      repo_url: 'https://github.com/user/repo',
      template_type: 'GEMASTIK',
      text_notes: 'Catatan proyek',
      allowed_folders: '',
      metrics: null,
    })
  })

  it('sends validated business metrics in the create payload', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ job_id: 'job-2', project_id: 'project-2', status: 'QUEUED' }), {
        status: 202,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)
    const metrics = {
      target_users: 'UMKM',
      problem: 'Manual',
      solution: 'Otomatis',
      impact_metrics: [{ value: 25, unit: '%', source: 'survei' }],
      competitors: ['Contoh'],
      assumptions: ['Belum divalidasi'],
    }

    await createProject(
      {
        repoUrl: 'https://github.com/user/repo',
        templateType: 'GEMASTIK',
        textNotes: 'Catatan proyek',
        metrics,
      },
      'idem-metrics',
    )

    const [, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(JSON.parse(String(requestInit.body)).metrics).toEqual(metrics)
  })

  it('rejects createProject without an idempotency key before calling the backend', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(
      createProject(
        { repoUrl: 'https://github.com/user/repo', templateType: 'GEMASTIK', textNotes: 'Isi' },
        '   ',
      ),
    ).rejects.toMatchObject({ status: 0, errorCode: 'INVALID_INPUT' })
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('parses job status and calls the unauthorized handler on 401', async () => {
    const onUnauthorized = vi.fn()
    configureAuth({ getToken: async () => 'clerk-token', onUnauthorized })
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            job_id: 'job-1',
            project_id: 'project-1',
            status: 'RUNNING',
            step: 'EMBEDDING',
            progress: 40,
            error_code: null,
            message: null,
            result_available: false,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error_code: 'UNAUTHORIZED', message: 'Sesi berakhir.' }), {
          status: 401,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(getJob('job-1')).resolves.toEqual({
      job_id: 'job-1',
      project_id: 'project-1',
      status: 'RUNNING',
      step: 'EMBEDDING',
      progress: 40,
      error_code: null,
      message: null,
      result_available: false,
    })
    await expect(getJob('job-2')).rejects.toMatchObject({ status: 401 })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/jobs/job-1')
    expect(requestInit.method).toBe('GET')
    expect(requestInit.headers).toMatchObject({ Authorization: 'Bearer clerk-token' })
    expect(onUnauthorized).toHaveBeenCalledTimes(1)
  })

  it('parses project lists and project details', async () => {
    const summary = {
      id: 'project-1',
      title: 'user/repo',
      repo_url: 'https://github.com/user/repo',
      template_type: 'GEMASTIK',
      status: 'COMPLETED',
      updated_at: '2026-12-12T10:00:00Z',
      job_id: null,
    }
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ items: [summary], total: 1 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            summary,
            result: createValidProjectResponse(),
            section_drafts: { sec_1: 'Draf' },
            section_versions: { sec_1: 2 },
            readme_draft: '# README',
            readme_version: 4,
            metrics: null,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(listProjects(2)).resolves.toEqual({ items: [summary], total: 1 })
    const detail = await getProject('project-1')

    expect(detail.summary).toEqual(summary)
    expect(detail.result.job_id).toBe('job_98765abc')
    expect(detail.section_drafts).toEqual({ sec_1: 'Draf' })
    expect(detail.section_versions).toEqual({ sec_1: 2 })
    expect(detail.readme_draft).toBe('# README')
    expect(detail.readme_version).toBe(4)
    expect(detail.metrics).toBeNull()
    expect(detail.business_metrics).toBeNull()

    const [listUrl] = fetchMock.mock.calls[0] as [string, RequestInit]
    const [detailUrl] = fetchMock.mock.calls[1] as [string, RequestInit]
    expect(listUrl).toBe('http://localhost:8000/api/v1/projects?page=2&page_size=100')
    expect(detailUrl).toBe('http://localhost:8000/api/v1/projects/project-1')
  })

  it('normalizes persisted business_metrics on project detail', async () => {
    const metrics = {
      target_users: 'UMKM',
      problem: 'Manual',
      solution: 'Otomatis',
      impact_metrics: [{ value: 25, unit: '%', source: 'survei' }],
      competitors: ['Contoh'],
      assumptions: ['Belum divalidasi'],
    }
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          summary: {
            id: 'project-bm',
            title: 'Demo',
            repo_url: 'https://github.com/user/repo',
            template_type: 'GEMASTIK',
            status: 'COMPLETED',
            updated_at: '2026-12-12T10:00:00Z',
          },
          result: createValidProjectResponse(),
          section_drafts: {},
          section_versions: {},
          readme_draft: '# README',
          readme_version: 0,
          metrics: null,
          business_metrics: metrics,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const detail = await getProject('project-bm')

    expect(detail.business_metrics).toEqual(metrics)
  })

  it('saves a section draft with version and maps 409 conflicts', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ section_id: 'sec_1', content: 'Isi baru', version: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error_code: 'CONFLICT',
            message: 'Draft version conflict. Reload the latest draft.',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(saveSectionDraft('project-1', 'sec_1', 'Isi baru', 2)).resolves.toEqual({
      section_id: 'sec_1',
      content: 'Isi baru',
      version: 3,
    })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/project-1/sections/sec_1')
    expect(requestInit.method).toBe('PATCH')
    expect(JSON.parse(String(requestInit.body))).toEqual({ content: 'Isi baru', version: 2 })

    await expect(saveSectionDraft('project-1', 'sec_1', 'Isi usang', 2)).rejects.toMatchObject({
      status: 409,
      errorCode: 'CONFLICT',
      message: 'Draf sudah diperbarui di server. Muat ulang draf terbaru sebelum menyimpan.',
    })
  })

  it('saves the README draft with version and maps 409 conflicts', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ content: '# README baru', version: 3 }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error_code: 'CONFLICT',
            message: 'README version conflict. Reload the latest draft.',
          }),
          { status: 409, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await expect(saveReadmeDraft('project-1', '# README baru', 2)).resolves.toEqual({
      content: '# README baru',
      version: 3,
    })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/project-1/readme')
    expect(requestInit.method).toBe('PATCH')
    expect(JSON.parse(String(requestInit.body))).toEqual({ content: '# README baru', version: 2 })

    await expect(saveReadmeDraft('project-1', '# README usang', 2)).rejects.toMatchObject({
      status: 409,
      errorCode: 'CONFLICT',
      message: 'README sudah diperbarui di server. Muat ulang draf terbaru sebelum menyimpan.',
    })
  })

  it('creates an export and returns validated download urls', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          download_urls: {
            pdf_url: 'http://localhost:8000/api/v1/downloads/job-1_proposal.pdf',
            readme_url: 'http://localhost:8000/api/v1/downloads/job-1_README.md',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await expect(createExport('project-1', { idempotencyKey: ' idem-export-1 ' })).resolves.toEqual(
      {
        pdf_url: 'http://localhost:8000/api/v1/downloads/job-1_proposal.pdf',
        readme_url: 'http://localhost:8000/api/v1/downloads/job-1_README.md',
      },
    )

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/project-1/exports')
    expect(requestInit.method).toBe('POST')
    expect(requestInit.headers).toMatchObject({ 'Idempotency-Key': 'idem-export-1' })
  })

  it('rejects createExport without an idempotency key before calling the backend', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)

    await expect(createExport('project-1', { idempotencyKey: '   ' })).rejects.toThrow(
      'Kunci idempotensi wajib diisi sebelum mengekspor dokumen.',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('adds the acknowledgement flag when exporting unverified sections', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          download_urls: {
            pdf_url: 'http://localhost:8000/api/v1/downloads/job-1_proposal.pdf',
            readme_url: 'http://localhost:8000/api/v1/downloads/job-1_README.md',
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    await createExport('project-1', {
      acknowledgeUnverified: true,
      idempotencyKey: 'idem-export-2',
    })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe(
      'http://localhost:8000/api/v1/projects/project-1/exports?acknowledge_unverified=true',
    )
    expect(requestInit.headers).toMatchObject({ 'Idempotency-Key': 'idem-export-2' })
  })
})

describe('auditProjectSections', () => {
  it('posts section ids and normalizes audit results', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          sections: [
            {
              section_id: 'sec_1',
              status: 'PASSED',
              score: 88.5,
              mode: 'AUGMENT',
              review_note: 'Baik.',
              findings: [],
              content_hash: 'sha256:abc',
              checked_at: '2026-12-13T06:00:00Z',
              fresh: true,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { auditProjectSections } = await import('../services/projectApi')
    const result = await auditProjectSections('project_1', ['sec_1'])

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe('http://localhost:8000/api/v1/projects/project_1/audit')
    expect(requestInit.method).toBe('POST')
    expect(JSON.parse(String(requestInit.body))).toEqual({ section_ids: ['sec_1'] })
    expect(result[0]).toMatchObject({ section_id: 'sec_1', status: 'PASSED', score: 88.5 })
  })

  it('rejects malformed audit responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ sections: [{ section_id: 'sec_1' }] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    )

    const { auditProjectSections } = await import('../services/projectApi')
    await expect(auditProjectSections('project_1')).rejects.toThrow()
  })
})

describe('section context and rewrite', () => {
  it('saves section context', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ section_id: 'sec_1', context: 'Referensi.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { saveSectionContext } = await import('../services/projectApi')
    await expect(saveSectionContext('project_1', 'sec_1', 'Referensi.')).resolves.toBe('Referensi.')

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe(
      'http://localhost:8000/api/v1/projects/project_1/sections/sec_1/context',
    )
    expect(requestInit.method).toBe('PATCH')
    expect(JSON.parse(String(requestInit.body))).toEqual({ context: 'Referensi.' })
  })

  it('requests an AI rewrite', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ section_id: 'sec_1', content: 'Draf baru.' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetchMock)

    const { rewriteSection } = await import('../services/projectApi')
    await expect(rewriteSection('project_1', 'sec_1')).resolves.toEqual({
      section_id: 'sec_1',
      content: 'Draf baru.',
    })

    const [requestUrl, requestInit] = fetchMock.mock.calls[0] as [string, RequestInit]
    expect(requestUrl).toBe(
      'http://localhost:8000/api/v1/projects/project_1/sections/sec_1/rewrite',
    )
    expect(requestInit.method).toBe('POST')
  })
})
