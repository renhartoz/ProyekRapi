// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ConfidenceGauge } from '../components/ConfidenceGauge'
import { WorkspaceView, type WorkspaceViewProps } from '../features/workspace/WorkspaceView'
import type { ProjectResult, SectionAudit } from '../types'

function createAudit(overrides: Partial<SectionAudit> = {}): SectionAudit {
  return {
    section_id: 'sec_3',
    status: 'PASSED',
    score: 84,
    mode: 'AUGMENT',
    review_note: '',
    findings: [],
    content_hash: 'sha256:abc',
    checked_at: '2026-12-13T06:00:00Z',
    fresh: true,
    ...overrides,
  }
}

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

function workspaceProps(result: ProjectResult) {
  return {
    projectResult: result,
    businessMetrics: null,
    activeTab: 'business' as const,
    activeSection: 'sec_1',
    sectionDrafts: {} as Record<string, string>,
    clarificationDrafts: {} as Record<string, string>,
    readmeDraft: '# Demo Repo',
    showAllSafeFiles: false,
    isExporting: false,
    isSubmittingClarification: false,
    isAuditing: false,
    isRewriting: false,
    sectionAudits: {} as Record<string, import('../types').SectionAudit>,
    sectionContexts: {},
    downloadUrls: null,
    notice: '',
    unreadCount: 0,
    profileImageUrl: '',
    theme: 'light' as const,
    onThemeChange: vi.fn(),
    plan: 'project' as const,
    profileName: 'Pengguna',
    onNavigate: vi.fn(),
    onProfileImageError: vi.fn(),
    onTabChange: vi.fn(),
    onSectionSelect: vi.fn(),
    onSectionDraftChange: vi.fn(),
    onClarificationDraftChange: vi.fn(),
    onReadmeChange: vi.fn(),
    isApiMode: false,
    onToggleSafeFiles: vi.fn(),
    onExport: vi.fn(),
    onAuditSection: vi.fn(),
    onAuditAll: vi.fn(),
    onSectionContextChange: vi.fn(),
    onRewriteSection: vi.fn(),
    onQuickFix: vi.fn(),
    onNoticeChange: vi.fn(),
  }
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

describe('WorkspaceView context rail', () => {
  it('expands and collapses the safe-file list via show-all toggle', () => {
    const onToggleSafeFiles = vi.fn()
    const result = createSampleProjectResult({
      security_report: {
        scanned_files_count: 6,
        safe_files: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts', 'f.ts'],
        blocked_sensitive_files: ['.env'],
      },
    })

    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        showAllSafeFiles={false}
        onToggleSafeFiles={onToggleSafeFiles}
      />,
    )

    expect(host.querySelectorAll('.safe-file')).toHaveLength(4)
    const toggle = host.querySelector('.safe-list-toggle') as HTMLButtonElement
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('Tampilkan semua 6 berkas')

    act(() => {
      toggle.click()
    })
    expect(onToggleSafeFiles).toHaveBeenCalledTimes(1)

    act(() => {
      root?.render(
        <WorkspaceView
          {...workspaceProps(result)}
          showAllSafeFiles={true}
          onToggleSafeFiles={onToggleSafeFiles}
        />,
      )
    })

    expect(host.querySelectorAll('.safe-file')).toHaveLength(6)
    expect((host.querySelector('.safe-list-toggle') as HTMLButtonElement).textContent).toContain(
      'Sembunyikan daftar',
    )
  })

  it('resets the blocked and transcript accordions when the job changes', () => {
    const initialResult = createSampleProjectResult({
      job_id: 'job_first',
      security_report: {
        scanned_files_count: 5,
        safe_files: ['src/index.ts'],
        blocked_sensitive_files: ['.env', 'config/secret.key'],
      },
      audio_transcript: 'Transkrip awal.',
    })
    const updatedResult = createSampleProjectResult({
      job_id: 'job_second',
      security_report: {
        scanned_files_count: 6,
        safe_files: ['src/app.ts'],
        blocked_sensitive_files: ['.env.local'],
      },
      audio_transcript: 'Transkrip terbaru.',
    })

    const host = mount(<WorkspaceView {...workspaceProps(initialResult)} />)
    const triggers = () =>
      Array.from(host.querySelectorAll('[data-slot="accordion-trigger"]')) as HTMLButtonElement[]

    expect(triggers()).toHaveLength(2)
    act(() => {
      triggers()[0]?.click()
      triggers()[1]?.click()
    })

    expect(triggers()[0]?.getAttribute('aria-expanded')).toBe('true')
    expect(triggers()[1]?.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelectorAll('.blocked-file')).toHaveLength(2)
    expect(host.textContent).toContain('Transkrip awal.')

    act(() => {
      root?.render(<WorkspaceView {...workspaceProps(updatedResult)} />)
    })

    expect(triggers()[0]?.getAttribute('aria-expanded')).toBe('false')
    expect(triggers()[1]?.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelectorAll('.blocked-file')).toHaveLength(0)
  })

  it('renders the section outline, score badge, review banner, and empty safe-file summary', () => {
    const emptyResult = createSampleProjectResult()
    const host = mount(<WorkspaceView {...workspaceProps(emptyResult)} />)

    expect(host.textContent).toContain('18 berkas dipindai dan aman.')
    expect(host.querySelector('.score-badge.automate')?.textContent).toContain(
      'Terverifikasi otomatis',
    )

    const navLabels = Array.from(host.querySelectorAll('.section-nav strong')).map(
      (node) => node.textContent,
    )
    expect(navLabels).toEqual(['Ringkasan Eksekutif', 'Arsitektur Solusi', 'Target Pengguna'])

    const populatedResult = createSampleProjectResult({
      security_report: {
        scanned_files_count: 6,
        safe_files: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'],
        blocked_sensitive_files: ['.env'],
      },
    })
    act(() => {
      root?.render(<WorkspaceView {...workspaceProps(populatedResult)} activeSection="sec_2" />)
    })

    expect(host.querySelectorAll('.safe-file')).toHaveLength(4)
    expect(host.querySelector('.safe-list-toggle')?.textContent).toContain(
      'Tampilkan semua 5 berkas',
    )
    expect(host.querySelector('.review-banner')?.textContent).toContain(
      'Verifikasi layanan cloud yang dipakai.',
    )
    expect(host.querySelector('textarea.augment-editor')).not.toBeNull()
  })

  it('pins the confidence gauge at the bottom of the scrollable context rail', () => {
    const result = createSampleProjectResult({
      security_report: {
        scanned_files_count: 4,
        safe_files: ['src/App.tsx', '.github/workflows/api-kupas-deploy.yml'],
        blocked_sensitive_files: ['.env'],
      },
    })
    const host = mount(<WorkspaceView {...workspaceProps(result)} />)

    const contextPanel = host.querySelector('.context-panel')
    expect(contextPanel).not.toBeNull()

    const scrollContainer = contextPanel?.querySelector('.context-panel-scroll')
    const confidenceSummary = contextPanel?.querySelector('.confidence-summary')
    expect(scrollContainer).not.toBeNull()
    expect(confidenceSummary).not.toBeNull()
    expect(scrollContainer?.querySelector('.security-card')).not.toBeNull()
    expect(scrollContainer?.querySelector('#safe-files-list')).not.toBeNull()
    expect(scrollContainer?.contains(confidenceSummary ?? null)).toBe(false)
    expect(confidenceSummary?.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(scrollContainer?.className).toContain('overflow-y-auto')
    expect(scrollContainer?.className).toContain('overflow-x-hidden')
    const safeSection = scrollContainer?.querySelector('.context-section')
    expect(safeSection?.className).toContain('shrink-0')
    expect(safeSection?.className).not.toContain('overflow-hidden')
    expect(host.querySelector('textarea.normal-editor.automate')).not.toBeNull()
  })
})

describe('WorkspaceView editor', () => {
  it('switches between Technical and Business tabs', () => {
    const onTabChange = vi.fn()
    const result = createSampleProjectResult()
    const host = mount(<WorkspaceView {...workspaceProps(result)} onTabChange={onTabChange} />)

    const tabs = Array.from(host.querySelectorAll('[role="tab"]')) as HTMLButtonElement[]
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')

    act(() => {
      tabs[0]?.dispatchEvent(new MouseEvent('mousedown', { button: 0, bubbles: true }))
    })
    expect(onTabChange).toHaveBeenCalledWith('technical')

    act(() => {
      root?.render(
        <WorkspaceView
          {...workspaceProps(result)}
          activeTab="technical"
          onTabChange={onTabChange}
        />,
      )
    })
    expect(host.querySelector('textarea[aria-label="Editor README teknis"]')).not.toBeNull()
    expect(host.querySelector('textarea.normal-editor')).toBeNull()
    expect(host.querySelector('textarea.augment-editor')).toBeNull()
  })

  it('edits a NEEDS_INPUT section and submits a clarification for regeneration', () => {
    const onSectionDraftChange = vi.fn()
    const onClarificationDraftChange = vi.fn()
    const onRegenerate = vi.fn()
    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionDrafts={{ sec_3: 'Informasi target pengguna masih kurang.' }}
        clarificationDrafts={{ sec_3: 'Mahasiswa teknik informatika.' }}
        onSectionDraftChange={onSectionDraftChange}
        onClarificationDraftChange={onClarificationDraftChange}
        onQuickFix={onRegenerate}
      />,
    )

    expect(host.querySelector('.clarification-banner')?.textContent).toContain(
      'Siapa pengguna utama sistem ini?',
    )

    const editor = host.querySelector('textarea.augment-editor') as HTMLTextAreaElement
    expect(editor).not.toBeNull()
    expect(editor.readOnly).toBe(false)
    act(() => {
      setInputValue(editor, 'Target utama adalah mahasiswa informatika.')
    })
    expect(onSectionDraftChange).toHaveBeenCalledWith(
      'sec_3',
      'Target utama adalah mahasiswa informatika.',
    )

    const clarification = host.querySelector('#clarification-sec_3') as HTMLTextAreaElement
    act(() => {
      setInputValue(clarification, 'Pengguna utama adalah mahasiswa informatika.')
    })
    expect(onClarificationDraftChange).toHaveBeenCalledWith(
      'sec_3',
      'Pengguna utama adalah mahasiswa informatika.',
    )

    act(() => {
      root?.render(
        <WorkspaceView
          {...workspaceProps(result)}
          activeSection="sec_3"
          sectionDrafts={{ sec_3: 'Informasi target pengguna masih kurang.' }}
          clarificationDrafts={{ sec_3: 'Pengguna utama adalah mahasiswa informatika.' }}
          onSectionDraftChange={onSectionDraftChange}
          onClarificationDraftChange={onClarificationDraftChange}
          onQuickFix={onRegenerate}
        />,
      )
    })

    const submitButton = host.querySelector('.clarification-submit') as HTMLButtonElement
    act(() => {
      submitButton.click()
    })
    expect(onRegenerate).toHaveBeenCalledWith(
      'sec_3',
      'Pengguna utama adalah mahasiswa informatika.',
    )
  })

  it('hides the clarification form after a passing audit', () => {
    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionAudits={{ sec_3: createAudit() }}
      />,
    )

    expect(host.querySelector('.clarification-form')).toBeNull()
    expect(host.querySelector('.audit-passed')?.textContent).toContain('Bagian lulus audit')
    expect(host.querySelector('.score-badge')?.textContent).toContain('Lulus audit')
  })

  it('shows audit findings when the audit fails', () => {
    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionAudits={{
          sec_3: createAudit({
            status: 'FAILED',
            score: 62,
            findings: [
              { code: 'MISSING_TABLE', severity: 'error', message: 'Tabel target SDGs belum ada.' },
            ],
          }),
        }}
      />,
    )

    expect(host.querySelector('.audit-findings')?.textContent).toContain(
      'Tabel target SDGs belum ada.',
    )
    expect(host.querySelector('.score-badge')?.textContent).toContain('Perlu perbaikan')
    expect(host.querySelector('.clarification-form')).not.toBeNull()
  })

  it('treats a stale audit as needing a recheck', () => {
    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionAudits={{ sec_3: createAudit({ fresh: false }) }}
      />,
    )

    expect(host.querySelector('.audit-stale')?.textContent).toContain('Audit kedaluwarsa')
  })

  it('enables Quick Fix when clarification text is present', () => {
    const result = createSampleProjectResult()
    const onQuickFix = vi.fn()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        clarificationDrafts={{ sec_3: 'Jawaban klarifikasi.' }}
        onQuickFix={onQuickFix}
      />,
    )

    const submitButton = host.querySelector('.clarification-submit') as HTMLButtonElement
    expect(submitButton.disabled).toBe(false)
    expect(submitButton.textContent).toContain('Terapkan klarifikasi')
    act(() => {
      submitButton.click()
    })
    expect(onQuickFix).toHaveBeenCalledWith('sec_3', 'Jawaban klarifikasi.')
  })

  it('runs an all-section audit from the outline', () => {
    const result = createSampleProjectResult()
    const onAuditAll = vi.fn()
    const host = mount(
      <WorkspaceView {...workspaceProps(result)} isApiMode onAuditAll={onAuditAll} />,
    )

    const button = host.querySelector('.audit-all-button') as HTMLButtonElement
    expect(button.disabled).toBe(false)
    act(() => {
      button.click()
    })
    expect(onAuditAll).toHaveBeenCalledTimes(1)
  })

  it('disables export and clarification actions across pending states', () => {
    const result = createSampleProjectResult()
    const render = (overrides: Partial<WorkspaceViewProps>) =>
      mount(
        <WorkspaceView
          {...workspaceProps(result)}
          activeSection="sec_3"
          clarificationDrafts={{ sec_3: 'Jawaban klarifikasi.' }}
          {...overrides}
        />,
      )

    const exporting = render({ isExporting: true, isSubmittingClarification: false })
    expect((exporting.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(true)
    expect((exporting.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(
      true,
    )

    act(() => {
      root?.render(
        <WorkspaceView
          {...workspaceProps(result)}
          activeSection="sec_3"
          clarificationDrafts={{ sec_3: 'Jawaban klarifikasi.' }}
          isExporting={false}
          isSubmittingClarification={true}
        />,
      )
    })
    expect((exporting.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(true)
    expect((exporting.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(
      true,
    )

    act(() => {
      root?.render(
        <WorkspaceView
          {...workspaceProps(result)}
          activeSection="sec_3"
          clarificationDrafts={{ sec_3: 'Jawaban klarifikasi.' }}
          isExporting={false}
          isSubmittingClarification={false}
        />,
      )
    })
    expect((exporting.querySelector('.export-button') as HTMLButtonElement).disabled).toBe(false)
    expect((exporting.querySelector('.clarification-submit') as HTMLButtonElement).disabled).toBe(
      false,
    )
  })

  it('opens the Bagian sheet to reveal the section outline', () => {
    const result = createSampleProjectResult()
    const host = mount(<WorkspaceView {...workspaceProps(result)} />)

    const konteksButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Konteks'),
    ) as HTMLButtonElement
    const bagianButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Bagian'),
    ) as HTMLButtonElement
    expect(konteksButton).toBeDefined()
    expect(bagianButton).toBeDefined()

    act(() => {
      bagianButton.click()
    })

    const sheet = document.body.querySelector('[role="dialog"]')
    expect(sheet).not.toBeNull()
    expect(sheet?.textContent).toContain('Ringkasan Eksekutif')
    expect(sheet?.textContent).toContain('Target Pengguna')
  })
})

describe('WorkspaceView export and notices', () => {
  it('renders export download links and reports download failures', async () => {
    const onNoticeChange = vi.fn()
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('offline')
      }),
    )

    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        notice="Dokumen final siap diunduh."
        downloadUrls={{
          pdf_url: '/downloads/proposal.pdf',
          readme_url: '/downloads/README.md',
        }}
        onNoticeChange={onNoticeChange}
      />,
    )

    const pdfLink = host.querySelector(
      '.toast-downloads a[href="/downloads/proposal.pdf"]',
    ) as HTMLAnchorElement
    const readmeLink = host.querySelector(
      '.toast-downloads a[href="/downloads/README.md"]',
    ) as HTMLAnchorElement
    expect(pdfLink).not.toBeNull()
    expect(readmeLink).not.toBeNull()
    expect(pdfLink.textContent).toBe('PDF')
    expect(readmeLink.textContent).toBe('README.md')

    await act(async () => {
      pdfLink.click()
      await Promise.resolve()
      await Promise.resolve()
    })

    expect(onNoticeChange).toHaveBeenCalledWith(
      'Berkas Proposal.pdf tidak dapat diunduh. Periksa koneksi ke backend.',
    )
  })
})

describe('ConfidenceGauge', () => {
  it('exposes a horizontal progressbar with accessible value semantics and tier labels', () => {
    const host = mount(<ConfidenceGauge score={88} />)

    const gauge = host.querySelector('[role="progressbar"]')
    expect(gauge).not.toBeNull()
    expect(gauge?.getAttribute('aria-label')).toBe('Confidence keseluruhan')
    expect(gauge?.getAttribute('aria-valuenow')).toBe('88')
    expect(gauge?.getAttribute('aria-valuemin')).toBe('0')
    expect(gauge?.getAttribute('aria-valuemax')).toBe('100')
    expect(gauge?.getAttribute('data-tier')).toBe('augment')
    expect(host.textContent).toContain('88%')
    expect(host.textContent).toContain('Perlu Tinjauan')

    act(() => {
      root?.render(<ConfidenceGauge score={95} autonomyMode="AUTOMATE" />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('data-tier')).toBe('automate')
    expect(host.textContent).toContain('Siap Ekspor')

    act(() => {
      root?.render(<ConfidenceGauge score={42} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('data-tier')).toBe(
      'needs-input',
    )
    expect(host.textContent).toContain('Perlu Klarifikasi')
  })

  it('clamps out-of-range and non-finite scores to the 0-100 range', () => {
    const host = mount(<ConfidenceGauge score={132} autonomyMode="NEEDS_INPUT" />)
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100')
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('data-tier')).toBe(
      'needs-input',
    )

    act(() => {
      root?.render(<ConfidenceGauge score={-12} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')

    act(() => {
      root?.render(<ConfidenceGauge score={Number.NaN} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
  })
})

describe('WorkspaceView AI rewrite controls', () => {
  it('edits the per-section context', () => {
    const result = createSampleProjectResult()
    const onSectionContextChange = vi.fn()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionContexts={{ sec_3: 'Referensi awal.' }}
        onSectionContextChange={onSectionContextChange}
      />,
    )

    const contextInput = host.querySelector('#section-context-sec_3') as HTMLTextAreaElement
    expect(contextInput.value).toBe('Referensi awal.')
    act(() => {
      setInputValue(contextInput, 'Referensi baru.')
    })
    expect(onSectionContextChange).toHaveBeenCalledWith('sec_3', 'Referensi baru.')
  })

  it('starts an AI rewrite for the active section', () => {
    const result = createSampleProjectResult()
    const onRewriteSection = vi.fn()
    const host = mount(
      <WorkspaceView
        {...workspaceProps(result)}
        activeSection="sec_3"
        sectionDrafts={{ sec_3: 'Draf yang perlu dirapikan.' }}
        onRewriteSection={onRewriteSection}
      />,
    )

    const button = host.querySelector('.rewrite-section-button') as HTMLButtonElement
    expect(button.disabled).toBe(false)
    act(() => {
      button.click()
    })
    expect(onRewriteSection).toHaveBeenCalledWith('sec_3')
  })
})
