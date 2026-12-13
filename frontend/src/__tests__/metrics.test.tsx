// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CreateProjectView,
  type CreateProjectViewProps,
} from '../features/generator/CreateProjectView'
import { MetricsStep } from '../features/generator/MetricsStep'
import { WorkspaceView, type WorkspaceViewProps } from '../features/workspace/WorkspaceView'
import { createEmptyMetrics } from '../lib/projectMetrics'
import type { ProjectMetrics, ProjectResult } from '../types'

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
})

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

function makeMetrics(): ProjectMetrics {
  return {
    target_users: 'UMKM kuliner',
    problem: 'Pencatatan stok manual',
    solution: 'Aplikasi inventaris ringan',
    impact_metrics: [
      { value: 25, unit: '%', source: 'survei awal' },
      { value: 10, unit: 'juta', source: 'assumption' },
    ],
    competitors: ['Stokku'],
    assumptions: ['Biaya server belum divalidasi'],
  }
}

function makeResult(): ProjectResult {
  return {
    job_id: 'job_metrics_1',
    status: 'COMPLETED',
    overall_confidence: 90,
    autonomy_mode: 'AUTOMATE',
    security_report: {
      scanned_files_count: 3,
      safe_files: ['src/main.ts'],
      blocked_sensitive_files: [],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '# Demo',
      business_sections: [
        {
          section_id: 'sec_1',
          title: 'Bab 1',
          content: 'Konten.',
          confidence_score: 95,
          mode: 'AUTOMATE',
          review_note: null,
        },
      ],
    },
  }
}

function workspaceProps(businessMetrics: ProjectMetrics | null): WorkspaceViewProps {
  return {
    projectResult: makeResult(),
    businessMetrics,
    activeTab: 'business',
    activeSection: 'sec_1',
    sectionDrafts: {},
    clarificationDrafts: {},
    readmeDraft: '# Demo',
    showAllSafeFiles: false,
    isExporting: false,
    isSubmittingClarification: false,
    downloadUrls: null,
    notice: '',
    unreadCount: 0,
    profileImageUrl: '',
    theme: 'light',
    onThemeChange: vi.fn(),
    plan: 'project',
    profileName: 'Pengguna',
    onNavigate: vi.fn(),
    onProfileImageError: vi.fn(),
    onTabChange: vi.fn(),
    onSectionSelect: vi.fn(),
    onSectionDraftChange: vi.fn(),
    onClarificationDraftChange: vi.fn(),
    onReadmeChange: vi.fn(),
    isApiMode: true,
    isAuditing: false,
    isRewriting: false,
    sectionAudits: {},
    sectionContexts: {},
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

function createProjectProps(): CreateProjectViewProps {
  return {
    repoUrl: '',
    allowedFolders: '',
    template: 'GEMASTIK',
    audioFile: null,
    notes: '',
    metrics: createEmptyMetrics(),
    notice: '',
    isRecording: false,
    isPreparingRecording: false,
    isGenerating: false,
    unreadCount: 0,
    profileImageUrl: '',
    theme: 'light',
    onThemeChange: vi.fn(),
    plan: 'project',
    profileName: 'Pengguna',
    onRepoUrlChange: vi.fn(),
    onAllowedFoldersChange: vi.fn(),
    onTemplateChange: vi.fn(),
    onAudioFileSelect: vi.fn(),
    onNotesChange: vi.fn(),
    onMetricsChange: vi.fn(),
    onStartRecording: vi.fn(),
    onStopRecording: vi.fn(),
    onGenerate: vi.fn(),
    onNavigate: vi.fn(),
    onProfileImageError: vi.fn(),
  }
}

describe('MetricsStep', () => {
  it('reports target users, problem, and solution changes', () => {
    const onChange = vi.fn()
    const host = mount(<MetricsStep metrics={createEmptyMetrics()} onChange={onChange} />)

    setInputValue(host.querySelector('#metrics-target-users') as HTMLInputElement, 'UMKM kuliner')
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ target_users: 'UMKM kuliner' }),
    )

    setInputValue(host.querySelector('#metrics-problem') as HTMLTextAreaElement, 'Stok manual')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ problem: 'Stok manual' }))

    setInputValue(host.querySelector('#metrics-solution') as HTMLTextAreaElement, 'Inventaris')
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ solution: 'Inventaris' }))
  })

  it('adds and removes impact metric rows with value, unit, and source', () => {
    const onChange = vi.fn()
    const host = mount(<MetricsStep metrics={createEmptyMetrics()} onChange={onChange} />)

    const addButton = Array.from(host.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Tambah metrik'),
    ) as HTMLButtonElement
    act(() => {
      addButton.click()
    })
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        impact_metrics: [{ value: 0, unit: '%', source: '' }],
      }),
    )

    act(() => {
      root?.render(
        <MetricsStep
          metrics={{
            ...createEmptyMetrics(),
            impact_metrics: [{ value: 25, unit: '%', source: '' }],
          }}
          onChange={onChange}
        />,
      )
    })
    setInputValue(host.querySelector('#metric-source-0') as HTMLInputElement, 'assumption')
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        impact_metrics: [{ value: 25, unit: '%', source: 'assumption' }],
      }),
    )

    act(() => {
      root?.render(
        <MetricsStep
          metrics={{
            ...createEmptyMetrics(),
            impact_metrics: [{ value: 25, unit: '%', source: 'assumption' }],
          }}
          onChange={onChange}
        />,
      )
    })
    expect(host.querySelector('.impact-metric-row')?.textContent).toContain('Asumsi')

    act(() => {
      ;(host.querySelector('[aria-label="Hapus metrik 1"]') as HTMLButtonElement).click()
    })
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ impact_metrics: [] }))
  })

  it('splits competitors and assumptions by line', () => {
    const onChange = vi.fn()
    const host = mount(<MetricsStep metrics={createEmptyMetrics()} onChange={onChange} />)

    setInputValue(
      host.querySelector('#metrics-competitors') as HTMLTextAreaElement,
      'Stokku\nCatatStok',
    )
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ competitors: ['Stokku', 'CatatStok'] }),
    )

    setInputValue(
      host.querySelector('#metrics-assumptions') as HTMLTextAreaElement,
      'Server belum divalidasi',
    )
    expect(onChange).toHaveBeenLastCalledWith(
      expect.objectContaining({ assumptions: ['Server belum divalidasi'] }),
    )
  })
})

describe('CreateProjectView metrics step', () => {
  it('renders the Fakta & metrik card as step 04', () => {
    const host = mount(<CreateProjectView {...createProjectProps()} />)
    const text = host.textContent ?? ''

    expect(text).toContain('04')
    expect(text).toContain('Fakta & metrik')
    expect(text).toContain('Target pengguna')
    expect(text).toContain('Metrik dampak')
    expect(text).toContain('Kompetitor')
    expect(text).toContain('Asumsi')
  })
})

describe('WorkspaceView business metrics', () => {
  it('renders a read-only metrics card labeled user-provided and assumption', () => {
    const host = mount(<WorkspaceView {...workspaceProps(makeMetrics())} />)
    const card = host.querySelector('.business-metrics-card')

    expect(card).not.toBeNull()
    expect(card?.textContent).toContain('Metrik bisnis')
    expect(card?.textContent).toContain('UMKM kuliner')
    expect(card?.textContent).toContain('25 %')
    expect(card?.textContent).toContain('User-provided')
    expect(card?.textContent).toContain('Asumsi')
    expect(card?.textContent).toContain('bukan fakta terverifikasi')
  })

  it('omits the metrics card when no business metrics exist', () => {
    const host = mount(<WorkspaceView {...workspaceProps(null)} />)

    expect(host.querySelector('.business-metrics-card')).toBeNull()
  })
})
