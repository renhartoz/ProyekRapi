// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import { AppHeader } from '../components/AppHeader'
import { ConfidenceGauge } from '../components/ConfidenceGauge'
import { CreateProjectView } from '../features/generator/CreateProjectView'
import { GeneratingView } from '../features/generator/GeneratingView'
import { PortalViews } from '../features/portal/PortalViews'
import { WorkspaceView } from '../features/workspace/WorkspaceView'
import type { AppNotification, HistoryItem, ProjectResult } from '../types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true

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

describe('WorkspaceView', () => {
  it('renders empty safe_files gracefully and renders expandable list when populated', () => {
    const emptyResult = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        projectResult={emptyResult}
        activeTab="business"
        activeSection="sec_1"
        sectionDrafts={{ sec_1: 'Konten otomatis terverifikasi.' }}
        clarificationDrafts={{}}
        readmeDraft="# Demo Repo"
        showAllSafeFiles={false}
        isExporting={false}
        isSubmittingClarification={false}
        downloadUrls={null}
        notice=""
        unreadCount={0}
        logoSrc="/logo.png"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onTabChange={vi.fn()}
        onSectionSelect={vi.fn()}
        onSectionDraftChange={vi.fn()}
        onClarificationDraftChange={vi.fn()}
        onReadmeChange={vi.fn()}
        onToggleSafeFiles={vi.fn()}
        onExport={vi.fn()}
        onRegenerateWithClarification={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    expect(host.textContent).toContain('18 berkas dipindai dan aman.')
    expect(host.querySelector('.score-badge.automate')?.textContent).toContain(
      'Terverifikasi otomatis',
    )

    const tablist = host.querySelector('[role="tablist"]')
    expect(tablist).not.toBeNull()
    const tabs = Array.from(host.querySelectorAll('[role="tab"]'))
    expect(tabs).toHaveLength(2)
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('false')
    expect(tabs[1]?.getAttribute('aria-selected')).toBe('true')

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
      root?.render(
        <WorkspaceView
          projectResult={populatedResult}
          activeTab="business"
          activeSection="sec_2"
          sectionDrafts={{ sec_2: 'Perlu pengecekan library deployment.' }}
          clarificationDrafts={{}}
          readmeDraft="# Demo Repo"
          showAllSafeFiles={false}
          isExporting={false}
          isSubmittingClarification={false}
          downloadUrls={null}
          notice=""
          unreadCount={0}
          logoSrc="/logo.png"
          profileImageUrl=""
          onNavigate={vi.fn()}
          onProfileImageError={vi.fn()}
          onTabChange={vi.fn()}
          onSectionSelect={vi.fn()}
          onSectionDraftChange={vi.fn()}
          onClarificationDraftChange={vi.fn()}
          onReadmeChange={vi.fn()}
          onToggleSafeFiles={vi.fn()}
          onExport={vi.fn()}
          onRegenerateWithClarification={vi.fn()}
          onNoticeChange={vi.fn()}
        />,
      )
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

  it('keeps NEEDS_INPUT editor editable and triggers clarification regeneration', () => {
    const onSectionDraftChange = vi.fn()
    const onRegenerate = vi.fn()
    const result = createSampleProjectResult()
    const host = mount(
      <WorkspaceView
        projectResult={result}
        activeTab="business"
        activeSection="sec_3"
        sectionDrafts={{ sec_3: 'Informasi target pengguna masih kurang.' }}
        clarificationDrafts={{ sec_3: 'Mahasiswa teknik informatika.' }}
        readmeDraft="# Demo Repo"
        showAllSafeFiles={false}
        isExporting={false}
        isSubmittingClarification={false}
        downloadUrls={null}
        notice=""
        unreadCount={0}
        logoSrc="/logo.png"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onTabChange={vi.fn()}
        onSectionSelect={vi.fn()}
        onSectionDraftChange={onSectionDraftChange}
        onClarificationDraftChange={vi.fn()}
        onReadmeChange={vi.fn()}
        onToggleSafeFiles={vi.fn()}
        onExport={vi.fn()}
        onRegenerateWithClarification={onRegenerate}
        onNoticeChange={vi.fn()}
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

    const submitButton = host.querySelector('.clarification-submit') as HTMLButtonElement
    expect(submitButton.textContent).toContain('Kirim klarifikasi & generate ulang')
    act(() => {
      submitButton.click()
    })
    expect(onRegenerate).toHaveBeenCalledWith('sec_3', 'Mahasiswa teknik informatika.')
  })

  it('toggles collapsible .spec-accordion disclosures for blocked sensitive files and audio transcript', () => {
    const result = createSampleProjectResult({
      security_report: {
        scanned_files_count: 7,
        safe_files: ['a.ts', 'b.ts', 'c.ts', 'd.ts', 'e.ts'],
        blocked_sensitive_files: ['.env', 'config/secret.key'],
      },
      audio_transcript: 'Transkrip demo proyek.',
    })
    const host = mount(
      <WorkspaceView
        projectResult={result}
        activeTab="business"
        activeSection="sec_3"
        sectionDrafts={{ sec_3: 'Informasi target pengguna masih kurang.' }}
        clarificationDrafts={{ sec_3: '' }}
        readmeDraft="# Demo Repo"
        showAllSafeFiles={false}
        isExporting={false}
        isSubmittingClarification={false}
        downloadUrls={null}
        notice=""
        unreadCount={0}
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onTabChange={vi.fn()}
        onSectionSelect={vi.fn()}
        onSectionDraftChange={vi.fn()}
        onClarificationDraftChange={vi.fn()}
        onReadmeChange={vi.fn()}
        onToggleSafeFiles={vi.fn()}
        onExport={vi.fn()}
        onRegenerateWithClarification={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    expect(host.querySelectorAll('.safe-file')).toHaveLength(4)
    expect(host.querySelector('.safe-list-toggle')).not.toBeNull()
    expect(host.querySelector('.clarification-banner')).not.toBeNull()
    expect(host.querySelector('textarea.augment-editor')).not.toBeNull()

    const triggers = Array.from(
      host.querySelectorAll('.spec-accordion-trigger'),
    ) as HTMLButtonElement[]
    expect(triggers).toHaveLength(2)
    expect(triggers[0]?.getAttribute('aria-expanded')).toBe('false')
    expect(triggers[0]?.textContent).toContain('2')
    expect(triggers[1]?.getAttribute('aria-expanded')).toBe('false')
    expect(triggers[1]?.textContent).toContain('Tersedia')
    expect(host.querySelectorAll('.spec-accordion-body')).toHaveLength(0)

    act(() => {
      triggers[0]?.click()
    })
    expect(triggers[0]?.getAttribute('aria-expanded')).toBe('true')
    const blockedItems = Array.from(host.querySelectorAll('.blocked-file')).map(
      (node) => node.textContent,
    )
    expect(blockedItems).toEqual(['.env', 'config/secret.key'])

    act(() => {
      triggers[1]?.click()
    })
    expect(triggers[1]?.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelector('#audio-transcript-disclosure')?.textContent).toContain(
      'Transkrip demo proyek.',
    )
  })

  it('resets expanded .spec-accordion disclosures when projectResult.job_id changes', () => {
    const initialResult = createSampleProjectResult({
      job_id: 'job_first',
      security_report: {
        scanned_files_count: 5,
        safe_files: ['src/index.ts'],
        blocked_sensitive_files: ['.env'],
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

    const renderWorkspace = (result: ProjectResult) => (
      <WorkspaceView
        projectResult={result}
        activeTab="business"
        activeSection="sec_1"
        sectionDrafts={{ sec_1: 'Konten otomatis terverifikasi.' }}
        clarificationDrafts={{}}
        readmeDraft="# Demo Repo"
        showAllSafeFiles={false}
        isExporting={false}
        isSubmittingClarification={false}
        downloadUrls={null}
        notice=""
        unreadCount={0}
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onTabChange={vi.fn()}
        onSectionSelect={vi.fn()}
        onSectionDraftChange={vi.fn()}
        onClarificationDraftChange={vi.fn()}
        onReadmeChange={vi.fn()}
        onToggleSafeFiles={vi.fn()}
        onExport={vi.fn()}
        onRegenerateWithClarification={vi.fn()}
        onNoticeChange={vi.fn()}
      />
    )

    const host = mount(renderWorkspace(initialResult))
    const getTriggers = () =>
      Array.from(host.querySelectorAll('.spec-accordion-trigger')) as HTMLButtonElement[]

    act(() => {
      getTriggers()[0]?.click()
      getTriggers()[1]?.click()
    })

    expect(getTriggers()[0]?.getAttribute('aria-expanded')).toBe('true')
    expect(getTriggers()[1]?.getAttribute('aria-expanded')).toBe('true')
    expect(host.querySelectorAll('.spec-accordion-body')).toHaveLength(2)

    act(() => {
      root?.render(renderWorkspace(updatedResult))
    })

    expect(getTriggers()[0]?.getAttribute('aria-expanded')).toBe('false')
    expect(getTriggers()[1]?.getAttribute('aria-expanded')).toBe('false')
    expect(host.querySelectorAll('.spec-accordion-body')).toHaveLength(0)
  })

  it('pins panel-heading and confidence-summary around a scrollable .context-panel-scroll rail', () => {
    const result = createSampleProjectResult({
      security_report: {
        scanned_files_count: 4,
        safe_files: ['src/App.tsx', '.github/workflows/api-kupas-deploy.yml'],
        blocked_sensitive_files: ['.env'],
      },
      audio_transcript: 'Ringkasan wawancara pengguna.',
    })
    const host = mount(
      <WorkspaceView
        projectResult={result}
        activeTab="business"
        activeSection="sec_1"
        sectionDrafts={{ sec_1: 'Konten otomatis terverifikasi.' }}
        clarificationDrafts={{}}
        readmeDraft="# Demo Repo"
        showAllSafeFiles={false}
        isExporting={false}
        isSubmittingClarification={false}
        downloadUrls={null}
        notice=""
        unreadCount={0}
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onTabChange={vi.fn()}
        onSectionSelect={vi.fn()}
        onSectionDraftChange={vi.fn()}
        onClarificationDraftChange={vi.fn()}
        onReadmeChange={vi.fn()}
        onToggleSafeFiles={vi.fn()}
        onExport={vi.fn()}
        onRegenerateWithClarification={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    const contextPanel = host.querySelector('.context-panel')
    expect(contextPanel).not.toBeNull()

    const directChildren = Array.from(contextPanel?.children ?? [])
    expect(directChildren.map((child) => child.className)).toEqual([
      'panel-heading',
      'context-panel-scroll',
      'confidence-summary',
    ])

    const scrollContainer = contextPanel?.querySelector('.context-panel-scroll')
    expect(scrollContainer).not.toBeNull()
    expect(scrollContainer?.querySelector('.security-card')).not.toBeNull()
    expect(scrollContainer?.querySelector('#safe-files-list')).not.toBeNull()
    expect(scrollContainer?.querySelectorAll('.spec-accordion')).toHaveLength(2)

    const confidenceSummary = contextPanel?.querySelector('.confidence-summary')
    expect(confidenceSummary).not.toBeNull()
    expect(scrollContainer?.contains(confidenceSummary ?? null)).toBe(false)
    expect(scrollContainer?.contains(contextPanel?.querySelector('.panel-heading') ?? null)).toBe(
      false,
    )
    expect(confidenceSummary?.querySelector('[role="progressbar"]')).not.toBeNull()
    expect(confidenceSummary?.querySelector('circle.confidence-gauge-progress')).not.toBeNull()
    expect(confidenceSummary?.querySelector('.confidence-track')).toBeNull()
    expect(host.querySelector('textarea.normal-editor.automate')).not.toBeNull()
  })
})

describe('ConfidenceGauge', () => {
  it('renders accessible progressbar, clamped values, SVG ring, and all semantic tier classes', () => {
    const host = mount(<ConfidenceGauge score={94} />)

    const gauge = host.querySelector('.confidence-gauge[role="progressbar"]')
    expect(gauge).not.toBeNull()
    expect(gauge?.getAttribute('aria-label')).toBe('Confidence keseluruhan')
    expect(gauge?.getAttribute('aria-valuemin')).toBe('0')
    expect(gauge?.getAttribute('aria-valuemax')).toBe('100')
    expect(gauge?.getAttribute('aria-valuenow')).toBe('94')
    expect(gauge?.querySelector('svg.confidence-gauge-svg')).not.toBeNull()
    expect(gauge?.querySelector('circle.confidence-gauge-track')).not.toBeNull()
    expect(gauge?.querySelector('circle.confidence-gauge-progress.automate')).not.toBeNull()
    expect(gauge?.textContent).toContain('94%')
    expect(gauge?.textContent).toContain('Confidence keseluruhan')
    expect(gauge?.textContent).toContain('Siap Ekspor')

    act(() => {
      root?.render(<ConfidenceGauge score={82} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('82')
    expect(host.querySelector('circle.confidence-gauge-progress.augment')).not.toBeNull()
    expect(host.textContent).toContain('82%')
    expect(host.textContent).toContain('Perlu Tinjauan')

    act(() => {
      root?.render(<ConfidenceGauge score={58} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('58')
    expect(host.querySelector('circle.confidence-gauge-progress.needs-input')).not.toBeNull()
    expect(host.textContent).toContain('58%')
    expect(host.textContent).toContain('Perlu Klarifikasi')

    act(() => {
      root?.render(<ConfidenceGauge score={132} autonomyMode="NEEDS_INPUT" />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('100')
    expect(host.querySelector('circle.confidence-gauge-progress.needs-input')).not.toBeNull()
    expect(host.textContent).toContain('100%')

    act(() => {
      root?.render(<ConfidenceGauge score={-12} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
    expect(host.querySelector('circle.confidence-gauge-progress.needs-input')).not.toBeNull()
    expect(host.textContent).toContain('0%')

    act(() => {
      root?.render(<ConfidenceGauge score={Number.NaN} />)
    })
    expect(host.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('0')
  })
})

describe('GeneratingView', () => {
  it('advances step classes dynamically and skips step 3 when hasAudio is false', () => {
    vi.useFakeTimers()
    const host = mount(
      <GeneratingView
        hasAudio={false}
        isGenerating={true}
        unreadCount={0}
        logoSrc="/logo.png"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onSpotlight={vi.fn()}
      />,
    )

    const steps = () => Array.from(host.querySelectorAll('.generation-step'))
    expect(host.querySelector('.generating-card svg.generating-spinner')).not.toBeNull()
    expect(host.querySelector('.generating-card svg.generating-ring')).not.toBeNull()
    expect(host.querySelector('.editorial-thumb')).toBeNull()
    expect(steps()[0]?.className).toContain('active')

    act(() => {
      vi.advanceTimersByTime(1_200)
    })
    expect(steps()[0]?.className).toContain('complete')
    expect(steps()[1]?.className).toContain('active')

    act(() => {
      vi.advanceTimersByTime(1_200)
    })
    expect(steps()[1]?.className).toContain('complete')
    expect(steps()[2]?.className).toContain('complete')
    expect(steps()[3]?.className).toContain('active')
  })
})

describe('CreateProjectView and AppHeader', () => {
  it('toggles Bantuan help panel and wires avatar onError', () => {
    const onProfileImageError = vi.fn()
    const host = mount(
      <CreateProjectView
        repoUrl=""
        allowedFolders=""
        template="GEMASTIK"
        audioFile={null}
        notes=""
        notice=""
        isRecording={false}
        isPreparingRecording={false}
        isGenerating={false}
        unreadCount={2}
        logoSrc="/logo.png"
        profileImageUrl="blob:broken-avatar"
        onRepoUrlChange={vi.fn()}
        onAllowedFoldersChange={vi.fn()}
        onTemplateChange={vi.fn()}
        onAudioFileSelect={vi.fn()}
        onNotesChange={vi.fn()}
        onStartRecording={vi.fn()}
        onStopRecording={vi.fn()}
        onGenerate={vi.fn()}
        onNavigate={vi.fn()}
        onProfileImageError={onProfileImageError}
        onSpotlight={vi.fn()}
      />,
    )

    expect(host.querySelector('#setup-help-panel')).toBeNull()
    const helpButton = host.querySelector('.help-button') as HTMLButtonElement
    act(() => {
      helpButton.click()
    })

    const helpPanel = host.querySelector('#setup-help-panel')
    expect(helpPanel).not.toBeNull()
    expect(helpPanel?.textContent).toContain('https://github.com/owner/repo')
    expect(helpPanel?.textContent).toContain('AUTOMATE')
    expect(helpPanel?.textContent).toContain('NEEDS_INPUT')

    const avatarImg = host.querySelector('.avatar-button img') as HTMLImageElement
    act(() => {
      avatarImg.dispatchEvent(new Event('error'))
    })
    expect(onProfileImageError).toHaveBeenCalledTimes(1)
  })

  it('toggles #template-outline-matrix showing dynamic chapter outlines per template', () => {
    const renderCreateView = (template: 'GEMASTIK' | 'NASA_SPACE_APPS' | 'CLIENT_HANDOVER') => (
      <CreateProjectView
        repoUrl=""
        allowedFolders=""
        template={template}
        audioFile={null}
        notes=""
        notice=""
        isRecording={false}
        isPreparingRecording={false}
        isGenerating={false}
        unreadCount={0}
        profileImageUrl=""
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
      />
    )

    const host = mount(renderCreateView('GEMASTIK'))
    expect(host.querySelector('#template-outline-matrix')).toBeNull()

    const toggleButton = host.querySelector('.spec-toggle-pill') as HTMLButtonElement
    expect(toggleButton.getAttribute('aria-expanded')).toBe('false')
    expect(toggleButton.getAttribute('aria-controls')).toBe('template-outline-matrix')

    act(() => {
      toggleButton.click()
    })

    expect(toggleButton.getAttribute('aria-expanded')).toBe('true')
    const matrix = () => host.querySelector('#template-outline-matrix')
    expect(matrix()).not.toBeNull()
    for (const chapter of [
      'Judul & Ringkasan Eksekutif',
      'Latar Belakang & Rumusan Masalah',
      'Solusi & Inovasi Produk',
      'Arsitektur Sistem & Implementasi Teknis',
      'Dampak, Kelayakan, & Target SDGs',
      'Kesimpulan',
    ]) {
      expect(matrix()?.textContent).toContain(chapter)
    }

    act(() => {
      root?.render(renderCreateView('NASA_SPACE_APPS'))
    })
    for (const chapter of [
      'Project Summary & Challenge Addressed',
      'Solution Overview & Innovation',
      'Technical Architecture & Data/Tech Stack',
      'Real-World Impact & Scalability',
      'Future Roadmap',
    ]) {
      expect(matrix()?.textContent).toContain(chapter)
    }

    act(() => {
      root?.render(renderCreateView('CLIENT_HANDOVER'))
    })
    for (const chapter of [
      'Ringkasan Proyek & Ruang Lingkup Deliverables',
      'Spesifikasi Teknis & Arsitektur Sistem',
      'Panduan Deployment, Konfigurasi Environment, & Akses',
      'Struktur Repositori & Daftar Endpoint/Fitur Utama',
      'Catatan Pemeliharaan & Serah Terima',
    ]) {
      expect(matrix()?.textContent).toContain(chapter)
    }
  })

  it('supports AppHeader directly with avatar error callback', () => {
    const onProfileImageError = vi.fn()
    const host = mount(
      <AppHeader
        activePage="dashboard"
        onNavigate={vi.fn()}
        unreadCount={1}
        logoSrc="/logo.png"
        profileImageUrl="blob:broken"
        onProfileImageError={onProfileImageError}
      />,
    )

    const avatarImg = host.querySelector('.avatar-button img') as HTMLImageElement
    act(() => {
      avatarImg.dispatchEvent(new Event('error'))
    })
    expect(onProfileImageError).toHaveBeenCalledTimes(1)
  })

  it('renders borderless BrandMark SVG inside .brand-mark without img and preserves avatar onError', () => {
    const onProfileImageError = vi.fn()
    const host = mount(
      <AppHeader
        activePage="dashboard"
        onNavigate={vi.fn()}
        unreadCount={1}
        profileImageUrl="blob:broken"
        onProfileImageError={onProfileImageError}
      />,
    )

    const brandMark = host.querySelector('.brand-mark')
    expect(brandMark).not.toBeNull()
    expect(brandMark?.querySelector('img')).toBeNull()
    const svg = brandMark?.querySelector('svg')
    expect(svg).not.toBeNull()
    expect(svg?.querySelector('rect')).toBeNull()
    expect(host.querySelector('.rainbow-interactive')).toBeNull()

    const avatarImg = host.querySelector('.avatar-button img') as HTMLImageElement
    act(() => {
      avatarImg.dispatchEvent(new Event('error'))
    })
    expect(onProfileImageError).toHaveBeenCalledTimes(1)
  })
})

describe('PortalViews', () => {
  it('renders landing with BrandMark, stack pills, zero canvas or editorial-thumb, and navigates to dashboard', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <PortalViews
        page="landing"
        theme="light"
        selectedPlan="project"
        profileName="Tester"
        profileEmail="tester@example.com"
        profileRole=""
        profileImageUrl=""
        notifications={[]}
        history={[]}
        notice=""
        onNavigate={onNavigate}
        onThemeChange={vi.fn()}
        onPlanSelect={vi.fn()}
        onOpenNotification={vi.fn()}
        onMarkAllNotificationsRead={vi.fn()}
        onOpenHistoryItem={vi.fn()}
        onProfileNameChange={vi.fn()}
        onProfileEmailChange={vi.fn()}
        onProfileRoleChange={vi.fn()}
        onProfileImageChange={vi.fn()}
        onProfileImageError={vi.fn()}
        onProfileSave={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    expect(host.querySelector('.landing-hero-plate')).not.toBeNull()
    expect(host.querySelector('.landing-hero-grid')).not.toBeNull()
    expect(host.querySelector('.landing-hero-plate .landing-brand-row svg')).not.toBeNull()
    expect(host.querySelector('canvas')).toBeNull()
    expect(host.querySelector('.editorial-thumb')).toBeNull()
    expect(host.querySelector('.landing-circuit-art')).toBeNull()
    const stackPills = Array.from(host.querySelectorAll('.stack-pill')).map(
      (node) => node.textContent,
    )
    expect(stackPills).toEqual(['MCP Security Filter', 'Hybrid Guardrails', 'WeasyPrint A4'])

    const enterButton = host.querySelector('.landing-logo-button') as HTMLButtonElement
    expect(enterButton.getAttribute('aria-label')).toBe('Buka Home')
    act(() => {
      enterButton.click()
    })
    expect(onNavigate).toHaveBeenCalledWith('dashboard')
  })

  it('opens Architecture & Pipeline Specification Matrix modal on dashboard and closes on Escape', () => {
    const renderDashboard = (page: 'dashboard' | 'plans' = 'dashboard') => (
      <PortalViews
        page={page}
        theme="light"
        selectedPlan="project"
        profileName="Tester"
        profileEmail="tester@example.com"
        profileRole=""
        profileImageUrl=""
        notifications={[]}
        history={[]}
        notice=""
        onNavigate={vi.fn()}
        onThemeChange={vi.fn()}
        onPlanSelect={vi.fn()}
        onOpenNotification={vi.fn()}
        onMarkAllNotificationsRead={vi.fn()}
        onOpenHistoryItem={vi.fn()}
        onProfileNameChange={vi.fn()}
        onProfileEmailChange={vi.fn()}
        onProfileRoleChange={vi.fn()}
        onProfileImageChange={vi.fn()}
        onProfileImageError={vi.fn()}
        onProfileSave={vi.fn()}
        onNoticeChange={vi.fn()}
      />
    )

    const host = mount(renderDashboard('dashboard'))

    expect(host.querySelector('.portal-welcome .editorial-thumb')).toBeNull()
    expect(host.querySelector('.portal-welcome h1')).not.toBeNull()
    expect(host.querySelector('[role="dialog"]')).toBeNull()

    const specTrigger = host.querySelector('.spec-toggle-pill') as HTMLButtonElement
    act(() => {
      specTrigger.focus()
      specTrigger.click()
    })

    const dialog = host.querySelector('[role="dialog"]')
    const closeButton = host.querySelector('.modal-close-button') as HTMLButtonElement
    expect(dialog).not.toBeNull()
    expect(dialog?.getAttribute('aria-modal')).toBe('true')
    expect(dialog?.getAttribute('aria-labelledby')).toBe('spec-modal-title')
    expect(dialog?.contains(closeButton)).toBe(true)
    expect(document.activeElement).toBe(closeButton)
    expect(dialog?.textContent).toContain('Security Layer')
    expect(dialog?.textContent).toContain('RAG Retrieval')
    expect(dialog?.textContent).toContain('Hybrid Guardrails')
    expect(dialog?.textContent).toContain('AUTOMATE')
    expect(dialog?.textContent).toContain('AUGMENT')
    expect(dialog?.textContent).toContain('NEEDS_INPUT')
    expect(dialog?.textContent).toContain('GEMASTIK')
    expect(dialog?.textContent).toContain('NASA_SPACE_APPS')
    expect(dialog?.textContent).toContain('CLIENT_HANDOVER')

    const forwardTab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
    act(() => {
      window.dispatchEvent(forwardTab)
    })
    expect(forwardTab.defaultPrevented).toBe(true)
    expect(dialog?.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(closeButton)

    const backwardTab = new KeyboardEvent('keydown', {
      key: 'Tab',
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    })
    act(() => {
      window.dispatchEvent(backwardTab)
    })
    expect(backwardTab.defaultPrevented).toBe(true)
    expect(dialog?.contains(document.activeElement)).toBe(true)
    expect(document.activeElement).toBe(closeButton)

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(specTrigger)

    act(() => {
      specTrigger.click()
    })
    const reopenedCloseButton = host.querySelector('.modal-close-button') as HTMLButtonElement
    expect(document.activeElement).toBe(reopenedCloseButton)
    act(() => {
      reopenedCloseButton.click()
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(specTrigger)

    act(() => {
      specTrigger.click()
    })
    const backdrop = host.querySelector('.spec-modal-backdrop') as HTMLDivElement
    expect(document.activeElement).toBe(host.querySelector('.modal-close-button'))
    act(() => {
      backdrop.click()
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(document.activeElement).toBe(specTrigger)

    act(() => {
      specTrigger.click()
    })
    expect(host.querySelector('[role="dialog"]')).not.toBeNull()
    act(() => {
      root?.render(renderDashboard('plans'))
    })
    expect(host.querySelector('[role="dialog"]')).toBeNull()
    expect(host.querySelector('.spec-toggle-pill')).toBeNull()
  })

  it('renders live history entries and opens clicked session', () => {
    const onOpenHistoryItem = vi.fn()
    const sampleItem: HistoryItem = {
      id: 'hist-1',
      projectTitle: 'proyek-rapi',
      repoUrl: 'https://github.com/user/proyek-rapi',
      templateType: 'NASA_SPACE_APPS',
      status: 'Siap ditinjau',
      updatedAt: '10.15',
      result: createSampleProjectResult(),
      downloadUrls: null,
    }
    const sampleNotification: AppNotification = {
      id: 'notif-1',
      title: 'Pemindaian selesai',
      message: '18 berkas dipindai',
      time: '10.15',
      kind: 'security',
      unread: true,
      destination: 'workspace',
      historyId: 'hist-1',
    }

    const host = mount(
      <PortalViews
        page="history"
        theme="dark"
        selectedPlan="project"
        profileName="Tester"
        profileEmail="tester@example.com"
        profileRole=""
        profileImageUrl=""
        notifications={[sampleNotification]}
        history={[sampleItem]}
        notice=""
        appLogo="/logo.png"
        landingLogo="/logo.png"
        circuitArt="/circuit.svg"
        onNavigate={vi.fn()}
        onThemeChange={vi.fn()}
        onPlanSelect={vi.fn()}
        onOpenNotification={vi.fn()}
        onMarkAllNotificationsRead={vi.fn()}
        onOpenHistoryItem={onOpenHistoryItem}
        onProfileNameChange={vi.fn()}
        onProfileEmailChange={vi.fn()}
        onProfileRoleChange={vi.fn()}
        onProfileImageChange={vi.fn()}
        onProfileImageError={vi.fn()}
        onProfileSave={vi.fn()}
        onNoticeChange={vi.fn()}
        onSpotlight={vi.fn()}
      />,
    )

    const historyRow = host.querySelector('.history-row') as HTMLButtonElement
    expect(historyRow.textContent).toContain('proyek-rapi')
    expect(historyRow.textContent).toContain('NASA Space Apps')
    act(() => {
      historyRow.click()
    })
    expect(onOpenHistoryItem).toHaveBeenCalledWith(sampleItem)
  })

  it('renders dashboard feature cards with icon and label inside .feature-card-top and navigates on click', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <PortalViews
        page="dashboard"
        theme="light"
        selectedPlan="project"
        profileName="Tester"
        profileEmail="tester@example.com"
        profileRole=""
        profileImageUrl=""
        notifications={[]}
        history={[]}
        notice=""
        onNavigate={onNavigate}
        onThemeChange={vi.fn()}
        onPlanSelect={vi.fn()}
        onOpenNotification={vi.fn()}
        onMarkAllNotificationsRead={vi.fn()}
        onOpenHistoryItem={vi.fn()}
        onProfileNameChange={vi.fn()}
        onProfileEmailChange={vi.fn()}
        onProfileRoleChange={vi.fn()}
        onProfileImageChange={vi.fn()}
        onProfileImageError={vi.fn()}
        onProfileSave={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    const welcomeVisual = host.querySelector('.portal-welcome .welcome-visual')
    expect(welcomeVisual).not.toBeNull()
    expect(welcomeVisual?.getAttribute('aria-hidden')).toBe('true')
    const visualDoc = welcomeVisual?.querySelector('.visual-document')
    expect(visualDoc).not.toBeNull()
    expect(visualDoc?.textContent).toContain('README.md')

    const featureCards = Array.from(host.querySelectorAll('.feature-card')) as HTMLButtonElement[]
    expect(featureCards).toHaveLength(3)

    for (const card of featureCards) {
      const topRow = card.querySelector('.feature-card-top')
      expect(topRow).not.toBeNull()
      const directChildren = Array.from(topRow?.children ?? [])
      expect(directChildren).toHaveLength(2)
      expect(directChildren[0]?.classList.contains('feature-icon')).toBe(true)
      expect(directChildren[1]?.classList.contains('feature-label')).toBe(true)
    }

    const createCard = featureCards.find((card) => card.textContent?.includes('Buat Dokumen'))
    expect(createCard).toBeDefined()
    act(() => {
      createCard?.click()
    })
    expect(onNavigate).toHaveBeenCalledWith('create')
  })

  it('renders Aura Terang and Aura Gelap theme cards in settings', () => {
    const onThemeChange = vi.fn()
    const host = mount(
      <PortalViews
        page="settings"
        theme="light"
        selectedPlan="project"
        profileName="Tester"
        profileEmail="tester@example.com"
        profileRole=""
        profileImageUrl=""
        notifications={[]}
        history={[]}
        notice=""
        onNavigate={vi.fn()}
        onThemeChange={onThemeChange}
        onPlanSelect={vi.fn()}
        onOpenNotification={vi.fn()}
        onMarkAllNotificationsRead={vi.fn()}
        onOpenHistoryItem={vi.fn()}
        onProfileNameChange={vi.fn()}
        onProfileEmailChange={vi.fn()}
        onProfileRoleChange={vi.fn()}
        onProfileImageChange={vi.fn()}
        onProfileImageError={vi.fn()}
        onProfileSave={vi.fn()}
        onNoticeChange={vi.fn()}
      />,
    )

    const themeButtons = Array.from(host.querySelectorAll('.theme-option')) as HTMLButtonElement[]
    expect(themeButtons).toHaveLength(2)
    expect(themeButtons[0]?.textContent).toContain('Aura Terang')
    expect(themeButtons[0]?.textContent).toContain('Violet & Slate')
    expect(themeButtons[1]?.textContent).toContain('Aura Gelap')
    expect(themeButtons[1]?.textContent).toContain('Obsidian & Violet')
    expect(host.textContent).not.toContain('Glacier')
    expect(host.textContent).not.toContain('Cobalt')

    act(() => {
      themeButtons[1]?.click()
    })
    expect(onThemeChange).toHaveBeenCalledWith('dark')
  })
})

describe('App end-to-end state coordination', () => {
  it('generates project, unlocks export after inline NEEDS_INPUT edit, isolates active job metadata, and records live history', async () => {
    const sampleResponse = {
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
    }

    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      const url = String(input)
      if (url.endsWith('/projects/generate')) {
        return new Response(JSON.stringify(sampleResponse), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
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
      ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
    })
    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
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

    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })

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
      const createNav = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createNav.click()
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
      const historyNav = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Riwayat'),
      ) as HTMLButtonElement
      historyNav.click()
    })

    const row = host.querySelector('.history-row') as HTMLButtonElement
    expect(row.textContent).toContain('demo-app')
    expect(row.textContent).toContain('NASA Space Apps')
    expect(row.textContent).toContain('Terverifikasi')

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
    const initialResponse = {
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
    }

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

    let generateCalls = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL, _init?: RequestInit) => {
      if (String(input).endsWith('/projects/generate')) {
        generateCalls += 1
        return new Response(
          JSON.stringify(generateCalls === 1 ? initialResponse : updatedResponse),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        )
      }
      return new Response('{}', { status: 404 })
    })

    vi.stubGlobal('fetch', fetchMock)

    const host = mount(<App />)

    act(() => {
      ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
    })
    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
    })

    act(() => {
      setInputValue(host.querySelector('#repo') as HTMLInputElement, 'https://github.com/org/app')
      setInputValue(host.querySelector('#folders') as HTMLInputElement, 'src, app')
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Konteks dasar.')
    })

    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })

    const clarificationInput = host.querySelector('#clarification-sec_1') as HTMLTextAreaElement
    act(() => {
      setInputValue(clarificationInput, 'Pengguna utama adalah tim engineering internal.')
    })

    await act(async () => {
      ;(host.querySelector('.clarification-submit') as HTMLButtonElement).click()
      await Promise.resolve()
    })

    expect(fetchMock).toHaveBeenCalledTimes(2)
    const secondBody = fetchMock.mock.calls[1]?.[1]?.body as FormData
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
        logoSrc="/logo.png"
        profileImageUrl=""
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

  it('ignores header navigation while generating and returns to CreateProjectView with error when generate fails', async () => {
    let resolveGenerate!: (value: Response) => void
    const pendingFetch = new Promise<Response>((resolve) => {
      resolveGenerate = resolve
    })
    vi.stubGlobal('fetch', vi.fn().mockReturnValue(pendingFetch))

    const host = mount(<App />)
    act(() => {
      ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
    })
    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
    })

    act(() => {
      setInputValue(host.querySelector('#repo') as HTMLInputElement, 'https://github.com/org/fail')
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan uji')
    })

    act(() => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
    })

    expect(host.querySelector('.generating-page')).not.toBeNull()

    act(() => {
      const historyBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Riwayat'),
      ) as HTMLButtonElement
      historyBtn.click()
    })

    expect(host.querySelector('.generating-page')).not.toBeNull()
    expect(host.querySelector('.history-page')).toBeNull()

    await act(async () => {
      resolveGenerate(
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
    let generateCall = 0
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      const url = String(input)
      if (url.endsWith('/projects/generate')) {
        generateCall += 1
        if (generateCall === 1) {
          return Promise.resolve(
            new Response(JSON.stringify(initialResponse), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            }),
          )
        }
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
      ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
    })
    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/mutual',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan awal')
    })

    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })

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
    let generateCall = 0
    const fetchMock = vi.fn(() => {
      generateCall += 1
      if (generateCall === 1) {
        return Promise.resolve(
          new Response(JSON.stringify(projectAResponse), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      }
      if (generateCall === 2) {
        return Promise.resolve(
          new Response(JSON.stringify(projectBResponse), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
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
      ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
    })
    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
    })

    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/project-a',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan A')
    })
    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })

    act(() => {
      const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Buat Dokumen'),
      ) as HTMLButtonElement
      createBtn.click()
    })
    act(() => {
      setInputValue(
        host.querySelector('#repo') as HTMLInputElement,
        'https://github.com/org/project-b',
      )
      setInputValue(host.querySelector('#notes') as HTMLTextAreaElement, 'Catatan B')
    })
    await act(async () => {
      ;(host.querySelector('.generate-button') as HTMLButtonElement).click()
      await Promise.resolve()
    })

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
      const historyBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
        button.textContent?.includes('Riwayat'),
      ) as HTMLButtonElement
      historyBtn.click()
    })

    const projectARow = Array.from(host.querySelectorAll('.history-row')).find((row) =>
      row.textContent?.includes('project-a'),
    ) as HTMLButtonElement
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
        ;(host.querySelector('.landing-logo-button') as HTMLButtonElement).click()
      })
      act(() => {
        const createBtn = Array.from(host.querySelectorAll('.top-nav-item')).find((button) =>
          button.textContent?.includes('Buat Dokumen'),
        ) as HTMLButtonElement
        createBtn.click()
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
