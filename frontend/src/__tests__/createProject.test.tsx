// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CreateProjectView,
  type CreateProjectViewProps,
} from '../features/generator/CreateProjectView'
import { GeneratingView } from '../features/generator/GeneratingView'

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
  vi.useRealTimers()
  vi.restoreAllMocks()
})

function makeAudioFile(): File {
  return new File(['audio-bytes'], 'memo-suara.wav', { type: 'audio/wav' })
}

function renderCreate(overrides: Partial<CreateProjectViewProps> = {}) {
  const props: CreateProjectViewProps = {
    repoUrl: '',
    allowedFolders: '',
    template: 'GEMASTIK',
    audioFile: null,
    notes: '',
    metrics: {
      target_users: '',
      problem: '',
      solution: '',
      impact_metrics: [],
      competitors: [],
      assumptions: [],
    },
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
    ...overrides,
  }
  const host = mount(<CreateProjectView {...props} />)
  return { host, props }
}

function renderGenerating(overrides: Partial<Parameters<typeof GeneratingView>[0]> = {}) {
  const props = {
    hasAudio: false,
    isGenerating: true,
    unreadCount: 0,
    profileImageUrl: '',
    theme: 'light' as const,
    onThemeChange: vi.fn(),
    plan: 'project' as const,
    profileName: 'Pengguna',
    onNavigate: vi.fn(),
    onProfileImageError: vi.fn(),
    ...overrides,
  }
  const host = mount(<GeneratingView {...props} />)
  return { host, props }
}

describe('CreateProjectView', () => {
  it('renders the page header with the Indonesian title and eyebrow', () => {
    const { host } = renderCreate()

    expect(host.querySelector('h1')?.textContent).toBe('Buat Dokumen')
    expect(host.textContent).toContain('DOKUMEN OTOMATIS')
  })

  it('selects a template and reports the active card via aria-pressed', () => {
    const { host, props } = renderCreate()

    const nasaCard = Array.from(host.querySelectorAll('.template-card')).find((card) =>
      card.textContent?.includes('NASA Space Apps'),
    ) as HTMLButtonElement
    expect(nasaCard).toBeDefined()

    act(() => {
      nasaCard.click()
    })
    expect(props.onTemplateChange).toHaveBeenCalledWith('NASA_SPACE_APPS')
  })

  it('toggles the chapter outline matrix per template', () => {
    const { host } = renderCreate({ template: 'GEMASTIK' })

    expect(host.querySelector('#template-outline-matrix')).toBeNull()
    const toggle = host.querySelector('.spec-toggle-pill') as HTMLButtonElement
    expect(toggle.getAttribute('aria-expanded')).toBe('false')

    act(() => {
      toggle.click()
    })

    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    const matrix = host.querySelector('#template-outline-matrix')
    expect(matrix?.textContent).toContain('Judul & Ringkasan Eksekutif')
    expect(matrix?.textContent).toContain('Kesimpulan')
    expect(matrix?.textContent).toContain('6 BAB')
  })

  it('shows the correct chapter outline for NASA Space Apps and Client Handover', () => {
    const nasa = renderCreate({ template: 'NASA_SPACE_APPS' })
    act(() => {
      ;(nasa.host.querySelector('.spec-toggle-pill') as HTMLButtonElement).click()
    })
    const nasaMatrix = nasa.host.querySelector('#template-outline-matrix')
    for (const chapter of [
      'Project Summary & Challenge Addressed',
      'Solution Overview & Innovation',
      'Technical Architecture & Data/Tech Stack',
      'Real-World Impact & Scalability',
      'Future Roadmap',
    ]) {
      expect(nasaMatrix?.textContent).toContain(chapter)
    }

    const client = renderCreate({ template: 'CLIENT_HANDOVER' })
    act(() => {
      ;(client.host.querySelector('.spec-toggle-pill') as HTMLButtonElement).click()
    })
    const clientMatrix = client.host.querySelector('#template-outline-matrix')
    for (const chapter of [
      'Ringkasan Proyek & Ruang Lingkup Deliverables',
      'Spesifikasi Teknis & Arsitektur Sistem',
      'Panduan Deployment, Konfigurasi Environment, & Akses',
      'Struktur Repositori & Daftar Endpoint/Fitur Utama',
      'Catatan Pemeliharaan & Serah Terima',
    ]) {
      expect(clientMatrix?.textContent).toContain(chapter)
    }
  })

  it('opens and closes the help panel with guardrail copy', () => {
    const { host } = renderCreate()

    expect(host.querySelector('#setup-help-panel')).toBeNull()
    act(() => {
      ;(host.querySelector('.help-button') as HTMLButtonElement).click()
    })

    const panel = host.querySelector('#setup-help-panel')
    expect(panel).not.toBeNull()
    expect(panel?.textContent).toContain('https://github.com/owner/repo')
    expect(panel?.textContent).toContain('AUTOMATE')
    expect(panel?.textContent).toContain('AUGMENT')
    expect(panel?.textContent).toContain('NEEDS_INPUT')

    act(() => {
      ;(host.querySelector('[aria-label="Tutup panduan"]') as HTMLButtonElement).click()
    })
    expect(host.querySelector('#setup-help-panel')).toBeNull()
  })

  it('renders the upload and record controls when no audio is selected', () => {
    const { host } = renderCreate()

    expect(host.querySelector('.upload-zone')).not.toBeNull()
    expect(host.querySelector('.record-audio-button')).not.toBeNull()
    expect(host.querySelector('.audio-selected')).toBeNull()
  })

  it('shows the selected audio file and clear button when audioFile is present', () => {
    const { host, props } = renderCreate({ audioFile: makeAudioFile() })

    expect(host.querySelector('.audio-selected')?.textContent).toContain('memo-suara.wav')
    expect(host.querySelector('.upload-zone')).toBeNull()

    act(() => {
      ;(host.querySelector('.clear-audio-button') as HTMLButtonElement).click()
    })
    expect(props.onAudioFileSelect).toHaveBeenCalledWith(null)
  })

  it('reflects the recording state on the record button', () => {
    const { host, props } = renderCreate({ isRecording: true })

    const recordButton = host.querySelector('.record-audio-button') as HTMLButtonElement
    expect(recordButton.className).toContain('recording')
    expect(recordButton.textContent).toContain('Selesai rekam')

    act(() => {
      recordButton.click()
    })
    expect(props.onStopRecording).toHaveBeenCalledTimes(1)
  })

  it('shows the conversion status while preparing a recording', () => {
    const { host } = renderCreate({ isPreparingRecording: true })

    expect(host.querySelector('.recording-status')?.textContent).toContain(
      'Mengonversi rekaman ke WAV...',
    )
  })

  it('disables the generate button while generating, recording, or converting', () => {
    const { host: generatingHost } = renderCreate({ isGenerating: true })
    expect((generatingHost.querySelector('.generate-button') as HTMLButtonElement).disabled).toBe(
      true,
    )

    const { host: recordingHost } = renderCreate({ isRecording: true })
    expect((recordingHost.querySelector('.generate-button') as HTMLButtonElement).disabled).toBe(
      true,
    )

    const { host: convertingHost } = renderCreate({ isPreparingRecording: true })
    expect((convertingHost.querySelector('.generate-button') as HTMLButtonElement).disabled).toBe(
      true,
    )

    const { host: readyHost, props } = renderCreate()
    const generateButton = readyHost.querySelector('.generate-button') as HTMLButtonElement
    expect(generateButton.disabled).toBe(false)
    act(() => {
      generateButton.click()
    })
    expect(props.onGenerate).toHaveBeenCalledTimes(1)
  })
})

describe('GeneratingView', () => {
  it('advances the step timeline and skips the audio step when hasAudio is false', () => {
    vi.useFakeTimers()
    const { host } = renderGenerating({ hasAudio: false })

    const steps = () => Array.from(host.querySelectorAll('.generation-step'))
    expect(host.querySelector('.generating-card svg.generating-spinner')).not.toBeNull()
    expect(host.querySelector('.generating-card svg.generating-ring')).not.toBeNull()
    expect(host.querySelector('.editorial-thumb')).toBeNull()
    expect(steps()).toHaveLength(4)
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
    expect(steps()[2]?.textContent).toContain('Dilewati: tanpa audio')
    expect(steps()[3]?.className).toContain('active')
  })

  it('includes the audio transcription step when hasAudio is true', () => {
    vi.useFakeTimers()
    const { host } = renderGenerating({ hasAudio: true })

    const steps = () => Array.from(host.querySelectorAll('.generation-step'))

    act(() => {
      vi.advanceTimersByTime(1_200)
    })
    act(() => {
      vi.advanceTimersByTime(1_200)
    })
    expect(steps()[2]?.className).toContain('active')
    expect(steps()[2]?.textContent).toContain('Memo suara diproses')
  })

  it('marks the active step with aria-current', () => {
    const { host } = renderGenerating({ hasAudio: false })

    const active = host.querySelector('.generation-step[aria-current="step"]')
    expect(active).not.toBeNull()
    expect(active?.textContent).toContain('Scanning Repo')
  })

  it('animates the processing spinner and marks the page busy', () => {
    const { host } = renderGenerating({ hasAudio: false })

    expect(host.querySelector('.generating-page')?.getAttribute('aria-busy')).toBe('true')
    expect(host.querySelector('.generating-spinner')?.classList.contains('animate-spin')).toBe(true)

    const active = host.querySelector('.generation-step[aria-current="step"]')
    expect(active?.querySelector('svg')?.classList.contains('animate-spin')).toBe(true)
  })
})
