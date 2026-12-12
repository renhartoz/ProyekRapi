// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PortalViews, type PortalViewsProps } from '../features/portal/PortalViews'
import type { AppNotification, HistoryItem, ProjectResult } from '../types'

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

function setInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')
  descriptor?.set?.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new Event('change', { bubbles: true }))
}

function makeResult(overrides: Partial<ProjectResult> = {}): ProjectResult {
  return {
    job_id: 'job-1',
    status: 'COMPLETED',
    overall_confidence: 86,
    autonomy_mode: 'AUTOMATE',
    security_report: {
      scanned_files_count: 10,
      safe_files: [],
      blocked_sensitive_files: [],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '# Demo',
      business_sections: [],
    },
    ...overrides,
  }
}

function makeHistoryItem(overrides: Partial<HistoryItem> = {}): HistoryItem {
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

function makeNotification(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: 'notif-1',
    title: 'Pemindaian keamanan selesai',
    message: '10 berkas dipindai',
    time: '10.15',
    kind: 'security',
    unread: true,
    destination: 'workspace',
    ...overrides,
  }
}

function makeProps(overrides: Partial<PortalViewsProps> = {}): PortalViewsProps {
  return {
    page: 'plans',
    theme: 'light',
    selectedPlan: 'project',
    profileName: 'Pengguna ProyekRapi',
    profileEmail: 'pengguna@email.com',
    profileRole: '',
    profileImageUrl: '',
    notifications: [],
    history: [],
    notice: '',
    onNavigate: vi.fn(),
    onThemeChange: vi.fn(),
    onPlanSelect: vi.fn(),
    onOpenNotification: vi.fn(),
    onMarkAllNotificationsRead: vi.fn(),
    onOpenHistoryItem: vi.fn(),
    onProfileNameChange: vi.fn(),
    onProfileEmailChange: vi.fn(),
    onProfileRoleChange: vi.fn(),
    onProfileImageChange: vi.fn(),
    onProfileImageError: vi.fn(),
    onProfileSave: vi.fn(),
    onNoticeChange: vi.fn(),
    ...overrides,
  }
}

function renderPortal(page: PortalViewsProps['page'], overrides: Partial<PortalViewsProps> = {}) {
  const props = makeProps({ page, ...overrides })
  const host = mount(<PortalViews {...props} />)
  return { host, props }
}

describe('PortalViews router', () => {
  it('returns null for the dashboard page owned by App', () => {
    const { host } = renderPortal('dashboard')
    expect(host.querySelector('aside')).toBeNull()
    expect(host.querySelector('h1')).toBeNull()
  })
})

describe('PlansView', () => {
  it('renders both pricing cards and selects a plan while navigating to create', () => {
    const { host, props } = renderPortal('plans')

    expect(host.querySelector('h1')?.textContent).toBe('Pilih cara kerja yang cocok untukmu')
    expect(host.textContent).toContain('Paket Penyelesaian Proyek')
    expect(host.textContent).toContain('Langganan Bulanan')
    expect(host.textContent).toContain('Rp25.000')
    expect(host.textContent).toContain('Rp50.000')

    act(() => {
      findButton(host, 'Gunakan paket ini').click()
    })
    expect(props.onPlanSelect).toHaveBeenCalledWith('project')
    expect(props.onNavigate).toHaveBeenCalledWith('create')

    act(() => {
      findButton(host, 'Pilih langganan').click()
    })
    expect(props.onPlanSelect).toHaveBeenCalledWith('monthly')
    expect(props.onNavigate).toHaveBeenCalledWith('create')
  })

  it('marks the currently selected plan as active', () => {
    const { host } = renderPortal('plans', { selectedPlan: 'monthly' })
    const cards = Array.from(host.querySelectorAll('[data-slot="card"]'))
    const monthlyCard = cards.find((card) => card.textContent?.includes('Langganan Bulanan'))
    expect(monthlyCard?.textContent).toContain('Paket aktif')
    expect(monthlyCard?.className).toContain('ring-primary')
  })
})

describe('NotificationsView', () => {
  it('renders notifications with the unread count and opens one on click', () => {
    const first = makeNotification()
    const second = makeNotification({
      id: 'notif-2',
      title: 'Draf siap ditinjau',
      kind: 'review',
      unread: false,
    })
    const { host, props } = renderPortal('notifications', {
      notifications: [first, second],
    })

    expect(host.querySelector('h1')?.textContent).toBe('Notifikasi')
    expect(host.textContent).toContain('1 belum dibaca')
    expect(host.textContent).toContain('Pemindaian keamanan selesai')
    expect(host.textContent).toContain('Draf siap ditinjau')

    const row = Array.from(host.querySelectorAll('li button')).find((button) =>
      button.textContent?.includes('Pemindaian keamanan selesai'),
    ) as HTMLButtonElement
    act(() => {
      row.click()
    })
    expect(props.onOpenNotification).toHaveBeenCalledWith(first)
  })

  it('marks all notifications read when the unread count is positive', () => {
    const { host, props } = renderPortal('notifications', {
      notifications: [makeNotification()],
    })

    const markAllButton = findButton(host, 'Tandai semua dibaca')
    expect(markAllButton.disabled).toBe(false)
    act(() => {
      markAllButton.click()
    })
    expect(props.onMarkAllNotificationsRead).toHaveBeenCalledTimes(1)
  })

  it('disables mark-all-read and shows the empty state when there is nothing to read', () => {
    const { host } = renderPortal('notifications')

    expect(findButton(host, 'Tandai semua dibaca').disabled).toBe(true)
    expect(host.textContent).toContain('Semua sudah dibaca')
    expect(host.textContent).toContain('Belum ada notifikasi')
  })
})

describe('HistoryView', () => {
  it('renders history rows and opens the clicked item', () => {
    const item = makeHistoryItem({ templateType: 'NASA_SPACE_APPS' })
    const { host, props } = renderPortal('history', { history: [item] })

    expect(host.querySelector('h1')?.textContent).toBe('Riwayat proyek')
    expect(host.textContent).toContain('proyek-demo')
    expect(host.textContent).toContain('NASA Space Apps')
    expect(host.textContent).toContain('Terverifikasi')

    act(() => {
      findButton(host, 'proyek-demo').click()
    })
    expect(props.onOpenHistoryItem).toHaveBeenCalledWith(item)
  })

  it('shows the empty state with a create CTA when there is no history', () => {
    const { host, props } = renderPortal('history')

    expect(host.textContent).toContain('Belum ada proyek yang dibuat pada sesi ini.')
    act(() => {
      findButton(host, 'Buat dokumen baru').click()
    })
    expect(props.onNavigate).toHaveBeenCalledWith('create')
  })
})

describe('SettingsView', () => {
  it('renders the two theme cards with aria-pressed and switches theme on click', () => {
    const { host, props } = renderPortal('settings')

    expect(host.querySelector('h1')?.textContent).toBe('Pengaturan')

    const themeButtons = Array.from(
      host.querySelectorAll('button[aria-pressed]'),
    ) as HTMLButtonElement[]
    expect(themeButtons).toHaveLength(2)

    const lightButton = themeButtons.find((button) => button.textContent?.includes('Aura Terang'))
    const darkButton = themeButtons.find((button) => button.textContent?.includes('Aura Gelap'))

    expect(lightButton?.getAttribute('aria-pressed')).toBe('true')
    expect(darkButton?.getAttribute('aria-pressed')).toBe('false')
    expect(darkButton?.textContent).toContain('Obsidian & Violet')

    act(() => {
      darkButton?.click()
    })
    expect(props.onThemeChange).toHaveBeenCalledWith('dark')
  })
})

describe('ProfileView', () => {
  it('renders the profile identity and plan chip', () => {
    const { host } = renderPortal('profile', { profileName: 'Budi', profileRole: 'Mahasiswa' })

    expect(host.querySelector('h1')?.textContent).toBe('Profil pengguna')
    expect(host.textContent).toContain('Budi')
    expect(host.textContent).toContain('pengguna@email.com')
    expect(host.textContent).toContain('Mahasiswa')
    expect(host.textContent).toContain('Paket Penyelesaian Proyek')
  })

  it('wires the file input through the change-photo button', () => {
    const clickSpy = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {})
    const { host, props } = renderPortal('profile')

    act(() => {
      findButton(host, 'Ubah foto profil').click()
    })
    expect(clickSpy).toHaveBeenCalledTimes(1)

    const fileInput = host.querySelector('input[type="file"]') as HTMLInputElement
    act(() => {
      fileInput.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(props.onProfileImageChange).toHaveBeenCalledTimes(1)
    clickSpy.mockRestore()
  })

  it('fires the image error callback from the profile avatar', () => {
    const { host, props } = renderPortal('profile', { profileImageUrl: 'blob:broken-avatar' })

    const avatarImage = host.querySelector('img[alt="Foto profil"]') as HTMLImageElement
    expect(avatarImage).not.toBeNull()
    act(() => {
      avatarImage.dispatchEvent(new Event('error'))
    })
    expect(props.onProfileImageError).toHaveBeenCalledTimes(1)
  })

  it('edits profile fields and saves', () => {
    const { host, props } = renderPortal('profile')

    act(() => {
      setInputValue(host.querySelector('#profile-name') as HTMLInputElement, 'Andi')
      setInputValue(host.querySelector('#profile-email') as HTMLInputElement, 'andi@email.com')
      setInputValue(host.querySelector('#profile-role') as HTMLInputElement, 'Engineer')
    })
    expect(props.onProfileNameChange).toHaveBeenCalledWith('Andi')
    expect(props.onProfileEmailChange).toHaveBeenCalledWith('andi@email.com')
    expect(props.onProfileRoleChange).toHaveBeenCalledWith('Engineer')

    act(() => {
      findButton(host, 'Simpan perubahan').click()
    })
    expect(props.onProfileSave).toHaveBeenCalledTimes(1)
  })

  it('shows and dismisses the profile notice', () => {
    const { host, props } = renderPortal('profile', {
      notice: 'Perubahan profil tersimpan di sesi prototype.',
    })

    const status = host.querySelector('[role="status"]')
    expect(status?.textContent).toContain('Perubahan profil tersimpan di sesi prototype.')

    act(() => {
      ;(host.querySelector('button[aria-label="Tutup pemberitahuan"]') as HTMLButtonElement).click()
    })
    expect(props.onNoticeChange).toHaveBeenCalledWith('')
  })
})
