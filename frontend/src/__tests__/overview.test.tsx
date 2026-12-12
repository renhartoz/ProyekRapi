// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OverviewView, type OverviewViewProps } from '../features/overview/OverviewView'
import { deriveDashboardMetrics } from '../lib/dashboardMetrics'
import type { HistoryItem, ProjectResult } from '../types'

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true

globalThis.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver

globalThis.PointerEvent = MouseEvent as unknown as typeof PointerEvent

Element.prototype.scrollIntoView = () => {}
Element.prototype.hasPointerCapture = () => false
Element.prototype.setPointerCapture = () => {}
Element.prototype.releasePointerCapture = () => {}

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
})

function findButton(host: HTMLElement, text: string): HTMLButtonElement {
  const button = Array.from(host.querySelectorAll('button')).find((candidate) =>
    candidate.textContent?.includes(text),
  )
  if (!button) throw new Error(`Button not found: ${text}`)
  return button as HTMLButtonElement
}

function makeResult(overrides: Partial<ProjectResult> = {}): ProjectResult {
  return {
    job_id: 'job-1',
    status: 'COMPLETED',
    overall_confidence: 88.5,
    autonomy_mode: 'NEEDS_INPUT',
    security_report: {
      scanned_files_count: 10,
      safe_files: [],
      blocked_sensitive_files: ['.env'],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '# Demo',
      business_sections: [],
    },
    ...overrides,
  }
}

function makeItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
  return {
    id: 'hist-1',
    projectTitle: 'proyek-demo',
    repoUrl: 'https://github.com/user/proyek-demo',
    templateType: 'GEMASTIK',
    status: 'Terverifikasi',
    updatedAt: '10.15',
    result: makeResult(),
    downloadUrls: null,
    ...overrides,
  }
}

function renderOverview(overrides: Partial<OverviewViewProps> = {}) {
  const props: OverviewViewProps = {
    profileName: 'Pengguna ProyekRapi',
    profileImageUrl: '',
    history: [],
    notifications: [],
    unreadCount: 0,
    selectedPlan: 'project',
    theme: 'light',
    isMockApi: false,
    onNavigate: vi.fn(),
    onThemeChange: vi.fn(),
    onOpenHistoryItem: vi.fn(),
    onOpenNotification: vi.fn(),
    onProfileImageError: vi.fn(),
    ...overrides,
  }
  const host = mount(<OverviewView {...props} />)
  return { host, props }
}

describe('deriveDashboardMetrics', () => {
  it('returns zero metrics and null confidence for empty history', () => {
    expect(deriveDashboardMetrics([])).toEqual({
      projectCount: 0,
      exportedCount: 0,
      blockedFileCount: 0,
      averageConfidence: null,
    })
  })

  it('returns project count and confidence for a single project', () => {
    const metrics = deriveDashboardMetrics([makeItem()])
    expect(metrics.projectCount).toBe(1)
    expect(metrics.exportedCount).toBe(0)
    expect(metrics.blockedFileCount).toBe(1)
    expect(metrics.averageConfidence).toBe(88.5)
  })

  it('counts exported projects by status', () => {
    const metrics = deriveDashboardMetrics([
      makeItem({ status: 'Diekspor' }),
      makeItem({ id: 'hist-2', status: 'Terverifikasi' }),
    ])
    expect(metrics.exportedCount).toBe(1)
  })

  it('averages confidence across multiple projects', () => {
    const metrics = deriveDashboardMetrics([
      makeItem({ result: makeResult({ overall_confidence: 80 }) }),
      makeItem({ id: 'hist-2', result: makeResult({ overall_confidence: 90 }) }),
    ])
    expect(metrics.averageConfidence).toBe(85)
  })
})

describe('OverviewView', () => {
  it('renders the greeting, KPI tiles, and empty state', () => {
    const { host } = renderOverview()

    expect(host.querySelector('h1')?.textContent).toBe('Halo, Pengguna')
    expect(host.textContent).toContain('Proyek')
    expect(host.textContent).toContain('Diekspor')
    expect(host.textContent).toContain('Berkas diblokir')
    expect(host.textContent).toContain('Confidence rata-rata')
    expect(host.textContent).toContain('Belum ada proyek')
    expect(host.textContent).toContain('Buat dokumen baru')
    expect(host.textContent).toContain('Lihat contoh ruang kerja')
  })

  it('navigates to the example workspace from the empty state', () => {
    const { host, props } = renderOverview()
    act(() => {
      findButton(host, 'Lihat contoh ruang kerja').click()
    })
    expect(props.onNavigate).toHaveBeenCalledWith('workspace')
  })

  it('navigates to the create page from the empty-state CTA', () => {
    const { host, props } = renderOverview()
    act(() => {
      findButton(host, 'Buat dokumen baru').click()
    })
    expect(props.onNavigate).toHaveBeenCalledWith('create')
  })

  it('renders up to five recent projects and opens one on click', () => {
    const items = Array.from({ length: 6 }, (_, index) =>
      makeItem({ id: `hist-${index}`, projectTitle: `proyek-${index}` }),
    )
    const { host, props } = renderOverview({ history: items })

    const projectButtons = Array.from(host.querySelectorAll('button')).filter((button) =>
      button.textContent?.includes('proyek-'),
    )
    expect(projectButtons).toHaveLength(5)

    act(() => {
      ;(projectButtons[0] as HTMLButtonElement).click()
    })
    expect(props.onOpenHistoryItem).toHaveBeenCalledWith(items[0])
  })

  it('shows the mock-mode notice when the API is in mock mode', () => {
    const { host } = renderOverview({ isMockApi: true })
    expect(host.textContent).toContain('Mode demo aktif')
  })

  it('opens the spec matrix dialog with an accessible name and closes on Escape', () => {
    const { host } = renderOverview()

    const trigger = findButton(host, 'Lihat spesifikasi sistem') as HTMLButtonElement
    act(() => {
      trigger.click()
    })

    const dialog = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(dialog).not.toBeNull()
    expect(dialog.textContent).toContain('Security Layer')
    expect(dialog.textContent).toContain('RAG Retrieval')
    expect(dialog.textContent).toContain('Hybrid Guardrails')
    expect(dialog.textContent).toContain('Export Engine')
    expect(dialog.textContent).toContain('AUTOMATE')

    const title = dialog.querySelector('[data-slot="dialog-title"]') as HTMLElement
    expect(title?.textContent).toBe('Spesifikasi Sistem ProyekRapi')
    expect(dialog.getAttribute('aria-labelledby')).toBe(title?.id)
    expect(dialog.contains(document.activeElement)).toBe(true)

    act(() => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    })
    expect(document.body.querySelector('[role="dialog"]')).toBeNull()
  })
})
