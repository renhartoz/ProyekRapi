// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  appendClarificationBlock,
  buildClarificationNotes,
  formatSectionRef,
  deriveProjectTitle,
  downloadExportArtifacts,
  downloadFile,
  isSectionNeedsInputResolved,
  normalizeExportResult,
  normalizeProjectResult,
  stripSectionPrefix,
} from '../lib/projectHelpers'
import type { BusinessSection } from '../types'

function createGuidePayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    job_id: 'job_98765abc',
    status: 'COMPLETED',
    overall_confidence: 88.5,
    autonomy_mode: 'AUGMENT',
    security_report: {
      scanned_files_count: 24,
      blocked_sensitive_files: ['.env', '.env.local', 'config/secret_key.pem'],
    },
    audio_transcript:
      'Aplikasi ini membantu mahasiswa IT mengubah kode GitHub menjadi proposal lomba secara otomatis.',
    outputs: {
      technical_readme: '# ProyekRapi AI\n\n## Tech Stack\n- FastAPI',
      business_sections: [
        {
          section_id: 'sec_1',
          title: 'Bab 1: Latar Belakang & Identifikasi Masalah',
          content: 'Pengembang perangkat lunak sering mengalami fragmentasi fokus...',
          confidence_score: 95.0,
          mode: 'AUTOMATE',
          review_note: null,
        },
        {
          section_id: 'sec_2',
          title: 'Bab 2: Arsitektur Sistem & Inovasi',
          content: 'Sistem menggunakan protokol MCP untuk menarik dependensi...',
          confidence_score: 82.0,
          mode: 'AUGMENT',
          review_note:
            'Periksa kembali nama library deployment karena tidak ditemukan file konfigurasi Vercel.',
        },
      ],
    },
    ...overrides,
  }
}

describe('deriveProjectTitle', () => {
  it('extracts repository name from standard GitHub URL', () => {
    expect(deriveProjectTitle('https://github.com/user/proyek-rapi')).toBe('proyek-rapi')
  })

  it('strips .git suffix and trailing slashes', () => {
    expect(deriveProjectTitle('https://github.com/user/proyek-rapi.git')).toBe('proyek-rapi')
    expect(deriveProjectTitle('https://github.com/user/proyek-rapi/')).toBe('proyek-rapi')
    expect(deriveProjectTitle('https://github.com/user/proyek-rapi.git///')).toBe('proyek-rapi')
  })

  it('falls back to ProyekRapi AI for empty or root URLs', () => {
    expect(deriveProjectTitle('')).toBe('ProyekRapi AI')
    expect(deriveProjectTitle('   ')).toBe('ProyekRapi AI')
    expect(deriveProjectTitle('https://github.com/')).toBe('ProyekRapi AI')
  })
})

describe('stripSectionPrefix', () => {
  it('strips Bab N: prefixes', () => {
    expect(stripSectionPrefix('Bab 1: Latar Belakang & Identifikasi Masalah')).toBe(
      'Latar Belakang & Identifikasi Masalah',
    )
    expect(stripSectionPrefix('Bab 10:  Lampiran')).toBe('Lampiran')
  })

  it('strips numeric dot prefixes', () => {
    expect(stripSectionPrefix('1. Project Summary & Challenge Addressed')).toBe(
      'Project Summary & Challenge Addressed',
    )
    expect(stripSectionPrefix('4. Struktur Repositori')).toBe('Struktur Repositori')
  })

  it('leaves unnumbered titles intact', () => {
    expect(stripSectionPrefix('Ringkasan Eksekutif')).toBe('Ringkasan Eksekutif')
  })
})

describe('normalizeProjectResult', () => {
  it('accepts guide.md payload without safe_files and defaults safe_files to empty array', () => {
    const normalized = normalizeProjectResult(createGuidePayload())

    expect(normalized.job_id).toBe('job_98765abc')
    expect(normalized.security_report.scanned_files_count).toBe(24)
    expect(normalized.security_report.safe_files).toEqual([])
    expect(normalized.security_report.blocked_sensitive_files).toEqual([
      '.env',
      '.env.local',
      'config/secret_key.pem',
    ])
  })

  it('preserves safe_files when present and normalizes null audio_transcript to empty string', () => {
    const normalized = normalizeProjectResult(
      createGuidePayload({
        audio_transcript: null,
        security_report: {
          scanned_files_count: 10,
          safe_files: ['src/main.py', 'package.json'],
          blocked_sensitive_files: ['.env'],
        },
      }),
    )

    expect(normalized.security_report.safe_files).toEqual(['src/main.py', 'package.json'])
    expect(normalized.audio_transcript).toBe('')
  })

  it('normalizes missing section review_note to null and preserves NEEDS_INPUT review_note', () => {
    const normalized = normalizeProjectResult(
      createGuidePayload({
        autonomy_mode: 'NEEDS_INPUT',
        outputs: {
          technical_readme: '# Readme',
          business_sections: [
            {
              section_id: 'sec_3',
              title: 'Bab 3: Dampak',
              content: 'Perlu dilengkapi.',
              confidence_score: 55,
              mode: 'NEEDS_INPUT',
              review_note: 'Siapa target pengguna utama?',
            },
            {
              section_id: 'sec_4',
              title: 'Bab 4: Penutup',
              content: 'Kesimpulan.',
              confidence_score: 95,
              mode: 'AUTOMATE',
            },
          ],
        },
      }),
    )

    expect(normalized.outputs.business_sections[0]?.review_note).toBe(
      'Siapa target pengguna utama?',
    )
    expect(normalized.outputs.business_sections[1]?.review_note).toBeNull()
  })

  it('rejects malformed payloads', () => {
    expect(() => normalizeProjectResult(null)).toThrow()
    expect(() => normalizeProjectResult(createGuidePayload({ job_id: '' }))).toThrow()
    expect(() => normalizeProjectResult(createGuidePayload({ autonomy_mode: 'INVALID' }))).toThrow()
    expect(() =>
      normalizeProjectResult(
        createGuidePayload({
          security_report: {
            scanned_files_count: '24',
            blocked_sensitive_files: [],
          },
        }),
      ),
    ).toThrow()
    expect(() =>
      normalizeProjectResult(
        createGuidePayload({
          security_report: {
            scanned_files_count: 2,
            blocked_sensitive_files: [],
            safe_files: [123],
          },
        }),
      ),
    ).toThrow()
    expect(() =>
      normalizeProjectResult(
        createGuidePayload({
          outputs: {
            technical_readme: '# Readme',
            business_sections: [
              {
                section_id: 'sec_1',
                title: 'Bab 1',
                content: 'Isi',
                confidence_score: '90',
                mode: 'AUTOMATE',
                review_note: null,
              },
            ],
          },
        }),
      ),
    ).toThrow()
  })
})

describe('normalizeExportResult', () => {
  it('validates export download URLs', () => {
    const normalized = normalizeExportResult({
      download_urls: {
        pdf_url: 'http://localhost:8000/api/v1/downloads/job_1_proposal.pdf',
        readme_url: 'http://localhost:8000/api/v1/downloads/job_1_README.md',
      },
    })

    expect(normalized).toEqual({
      download_urls: {
        pdf_url: 'http://localhost:8000/api/v1/downloads/job_1_proposal.pdf',
        readme_url: 'http://localhost:8000/api/v1/downloads/job_1_README.md',
      },
    })
  })

  it('accepts relative /api/v1/downloads/ and https:// export URLs', () => {
    expect(
      normalizeExportResult({
        download_urls: {
          pdf_url: '/api/v1/downloads/job_1_proposal.pdf',
          readme_url: 'https://api.proyekrapi.example/downloads/job_1_README.md',
        },
      }),
    ).toEqual({
      download_urls: {
        pdf_url: '/api/v1/downloads/job_1_proposal.pdf',
        readme_url: 'https://api.proyekrapi.example/downloads/job_1_README.md',
      },
    })
  })

  it('rejects malformed export payloads and unsafe URL schemes', () => {
    expect(() => normalizeExportResult({})).toThrow()
    expect(() =>
      normalizeExportResult({
        download_urls: {
          pdf_url: '',
          readme_url: 'http://localhost:8000/api/v1/downloads/job_1_README.md',
        },
      }),
    ).toThrow()
    expect(() =>
      normalizeExportResult({
        download_urls: {
          pdf_url: 'javascript:alert(1)',
          readme_url: '/api/v1/downloads/job_1_README.md',
        },
      }),
    ).toThrow()
    expect(() =>
      normalizeExportResult({
        download_urls: {
          pdf_url: '/api/v1/downloads/job_1_proposal.pdf',
          readme_url: 'data:text/html,<script>alert(1)</script>',
        },
      }),
    ).toThrow()
  })
})

describe('buildClarificationNotes', () => {
  it('formats clarification cleanly when baseNotes is empty', () => {
    const result = buildClarificationNotes(
      '',
      'Bab 3: Dampak dan Target Pengguna',
      'Target utama adalah mahasiswa IT.',
    )

    expect(result).toContain('Bab 3: Dampak dan Target Pengguna')
    expect(result).toContain('Target utama adalah mahasiswa IT.')
    expect(result.startsWith('\n')).toBe(false)
  })

  it('appends clarification to existing text notes', () => {
    const result = buildClarificationNotes(
      'Aplikasi mengubah kode GitHub menjadi proposal.',
      'Bab 3: Dampak',
      'Menghemat waktu 80%.',
    )

    expect(result).toContain('Aplikasi mengubah kode GitHub menjadi proposal.')
    expect(result).toContain('Bab 3: Dampak')
    expect(result).toContain('Menghemat waktu 80%.')
    expect(result.indexOf('Aplikasi mengubah kode GitHub')).toBeLessThan(
      result.indexOf('Menghemat waktu 80%.'),
    )
  })

  it('returns trimmed baseNotes when clarification is blank', () => {
    expect(buildClarificationNotes('  Catatan awal  ', 'Bab 3', '   ')).toBe('Catatan awal')
  })
})

describe('isSectionNeedsInputResolved', () => {
  const needsInputSection: BusinessSection = {
    section_id: 'sec_3',
    title: 'Bab 3: Dampak',
    content: 'Informasi target pengguna masih kurang.',
    confidence_score: 60,
    mode: 'NEEDS_INPUT',
    review_note: 'Tambahkan target pengguna.',
  }

  const automateSection: BusinessSection = {
    section_id: 'sec_1',
    title: 'Bab 1: Latar Belakang',
    content: 'Sudah terverifikasi.',
    confidence_score: 95,
    mode: 'AUTOMATE',
    review_note: null,
  }

  it('returns false when draft is empty or unchanged', () => {
    expect(isSectionNeedsInputResolved(needsInputSection, '')).toBe(false)
    expect(isSectionNeedsInputResolved(needsInputSection, '   ')).toBe(false)
    expect(
      isSectionNeedsInputResolved(needsInputSection, 'Informasi target pengguna masih kurang.'),
    ).toBe(false)
    expect(
      isSectionNeedsInputResolved(needsInputSection, '  Informasi target pengguna masih kurang.  '),
    ).toBe(false)
  })

  it('returns true once the user edits NEEDS_INPUT content', () => {
    expect(
      isSectionNeedsInputResolved(
        needsInputSection,
        'Target pengguna adalah mahasiswa informatika dan tim hackathon.',
      ),
    ).toBe(true)
  })

  it('returns true for non-NEEDS_INPUT sections', () => {
    expect(isSectionNeedsInputResolved(automateSection, automateSection.content)).toBe(true)
  })
})

describe('downloadFile and downloadExportArtifacts', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('downloads a file via blob object URL and schedules URL revocation', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('pdf-content', { status: 200 }))
    const createObjectUrlSpy = vi.fn().mockReturnValue('blob:mock-1')
    const revokeObjectUrlSpy = vi.fn()
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})

    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(URL, 'createObjectURL', {
      value: createObjectUrlSpy,
      configurable: true,
      writable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: revokeObjectUrlSpy,
      configurable: true,
      writable: true,
    })

    await downloadFile('http://localhost:8000/api/v1/downloads/job_1_proposal.pdf', 'Proposal.pdf')

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:8000/api/v1/downloads/job_1_proposal.pdf',
    )
    expect(createObjectUrlSpy).toHaveBeenCalledTimes(1)
    expect(clickSpy).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_000)
    expect(revokeObjectUrlSpy).toHaveBeenCalledWith('blob:mock-1')
  })

  it('throws clear error when download fetch fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })))

    await expect(
      downloadFile('http://localhost:8000/api/v1/downloads/missing.pdf', 'Proposal.pdf'),
    ).rejects.toThrow('Proposal.pdf')
  })

  it('routes cross-origin storage downloads through the API proxy', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('pdf', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    const downloadedNames: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      downloadedNames.push(this.download)
    })
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValue('blob:proxy'),
      configurable: true,
      writable: true,
    })

    await downloadFile(
      'https://bucket.r2.cloudflarestorage.com/exports/job_1_proposal.pdf',
      'NewsBit_GEMASTIK.pdf',
    )

    expect(fetchMock.mock.calls[0][0]).toBe(
      'http://localhost:8000/api/v1/exports/download?url=https%3A%2F%2Fbucket.r2.cloudflarestorage.com%2Fexports%2Fjob_1_proposal.pdf&filename=NewsBit_GEMASTIK.pdf',
    )
    expect(downloadedNames).toEqual(['NewsBit_GEMASTIK.pdf'])
  })

  it('throws clear localized error when response.blob() rejects mid-stream', async () => {
    const response = new Response('partial', { status: 200 })
    vi.spyOn(response, 'blob').mockRejectedValue(new TypeError('Stream aborted'))
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(response))

    await expect(
      downloadFile('http://localhost:8000/api/v1/downloads/job_1_proposal.pdf', 'Proposal.pdf'),
    ).rejects.toThrow('Berkas Proposal.pdf gagal dibaca dari respons server.')
  })

  it('staggers PDF and README downloads sequentially', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('.pdf')) {
        return new Response('pdf', { status: 200 })
      }
      return new Response('# README', { status: 200 })
    })
    const clickedDownloads: string[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clickedDownloads.push(this.download)
    })

    vi.stubGlobal('fetch', fetchMock)
    Object.defineProperty(URL, 'createObjectURL', {
      value: vi.fn().mockReturnValueOnce('blob:pdf').mockReturnValueOnce('blob:readme'),
      configurable: true,
      writable: true,
    })
    Object.defineProperty(URL, 'revokeObjectURL', {
      value: vi.fn(),
      configurable: true,
      writable: true,
    })

    const promise = downloadExportArtifacts({
      pdf_url: 'http://localhost:8000/api/v1/downloads/job_1_proposal.pdf',
      readme_url: 'http://localhost:8000/api/v1/downloads/job_1_README.md',
    })

    await vi.advanceTimersByTimeAsync(100)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(clickedDownloads).toEqual(['Proposal.pdf'])

    await vi.advanceTimersByTimeAsync(200)
    await promise

    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(clickedDownloads).toEqual(['Proposal.pdf', 'README.md'])
  })
})

describe('appendClarificationBlock', () => {
  it('appends one clarification block', () => {
    expect(appendClarificationBlock('Isi asli.', 'Pengguna utama adalah mahasiswa.')).toBe(
      'Isi asli.\n\n### Klarifikasi\n\nPengguna utama adalah mahasiswa.',
    )
  })

  it('extends the existing trailing clarification block', () => {
    const draft = 'Isi asli.\n\n### Klarifikasi\n\nPoin pertama.'
    expect(appendClarificationBlock(draft, 'Poin kedua.')).toBe(
      'Isi asli.\n\n### Klarifikasi\n\nPoin pertama.\n\nPoin kedua.',
    )
  })

  it('creates a new block when a later heading follows the clarification', () => {
    const draft = '### Klarifikasi\n\nPoin pertama.\n\n## Bagian lain\n\nIsi.'
    expect(appendClarificationBlock(draft, 'Poin kedua.')).toBe(
      `${draft}\n\n### Klarifikasi\n\nPoin kedua.`,
    )
  })

  it('returns the draft unchanged for an empty clarification', () => {
    expect(appendClarificationBlock('Isi.', '   ')).toBe('Isi.')
  })
})

describe('formatSectionRef', () => {
  it('formats sec ids as Bab labels', () => {
    expect(formatSectionRef('sec_1')).toBe('Bab 1')
    expect(formatSectionRef('sec_12')).toBe('Bab 12')
    expect(formatSectionRef('custom')).toBe('custom')
  })
})
