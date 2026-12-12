// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { AppShell } from '../components/layout/AppShell'
import { Sidebar, SidebarNav } from '../components/layout/Sidebar'
import { Topbar } from '../components/layout/Topbar'
import { AppHeader } from '../components/AppHeader'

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

describe('Sidebar', () => {
  it('renders grouped nav with an active indicator and full labels', () => {
    const host = mount(
      <Sidebar
        activePage="dashboard"
        unreadCount={0}
        plan="project"
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
      />,
    )

    expect(host.querySelectorAll('.sidebar-nav-item')).toHaveLength(7)
    expect(host.textContent).toContain('Ruang Kerja')
    expect(host.textContent).toContain('Akun')

    const active = host.querySelector('[aria-current="page"]')
    expect(active?.textContent).toContain('Ringkasan')
  })

  it('shows the unread badge on the notifications item', () => {
    const host = mount(<SidebarNav activePage="dashboard" unreadCount={3} onNavigate={vi.fn()} />)
    expect(findButton(host, 'Notifikasi').textContent).toContain('3')
  })

  it('renders the selected plan label and profile name in the chip', () => {
    const host = mount(
      <Sidebar
        activePage="dashboard"
        unreadCount={0}
        plan="monthly"
        profileName="Budi Santoso"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
      />,
    )

    expect(host.textContent).toContain('Langganan Bulanan')
    expect(host.textContent).toContain('Budi Santoso')
    expect(host.textContent).toContain('Lihat profil')
  })

  it('wires the profile image error callback', () => {
    const onProfileImageError = vi.fn()
    const host = mount(
      <Sidebar
        activePage="dashboard"
        unreadCount={0}
        plan="project"
        profileName="Pengguna"
        profileImageUrl="blob:broken"
        onNavigate={vi.fn()}
        onProfileImageError={onProfileImageError}
      />,
    )

    const image = host.querySelector('aside img') as HTMLImageElement
    expect(image).not.toBeNull()
    act(() => {
      image.dispatchEvent(new Event('error'))
    })
    expect(onProfileImageError).toHaveBeenCalledTimes(1)
  })

  it('highlights Riwayat when the active page is workspace', () => {
    const host = mount(<SidebarNav activePage="workspace" unreadCount={0} onNavigate={vi.fn()} />)
    expect(host.querySelector('[aria-current="page"]')?.textContent).toContain('Riwayat')
  })

  it('navigates when a nav item is clicked', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <SidebarNav activePage="dashboard" unreadCount={0} onNavigate={onNavigate} />,
    )
    act(() => {
      findButton(host, 'Buat Dokumen').click()
    })
    expect(onNavigate).toHaveBeenCalledWith('create')
  })
})

describe('Topbar', () => {
  it('toggles the theme via the theme button', () => {
    const onThemeChange = vi.fn()
    const host = mount(
      <Topbar
        activePage="dashboard"
        theme="light"
        onThemeChange={onThemeChange}
        unreadCount={0}
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
        onMenuOpen={vi.fn()}
      />,
    )

    const themeButton = host.querySelector(
      'button[aria-label="Aktifkan tema gelap"]',
    ) as HTMLButtonElement
    act(() => {
      themeButton.click()
    })
    expect(onThemeChange).toHaveBeenCalledWith('dark')
  })

  it('navigates to notifications from the bell and shows the unread count', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <Topbar
        activePage="dashboard"
        theme="light"
        onThemeChange={vi.fn()}
        unreadCount={2}
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={onNavigate}
        onProfileImageError={vi.fn()}
        onMenuOpen={vi.fn()}
      />,
    )

    const bell = host.querySelector('button[aria-label^="Buka notifikasi"]') as HTMLButtonElement
    expect(bell.textContent).toContain('2')
    act(() => {
      bell.click()
    })
    expect(onNavigate).toHaveBeenCalledWith('notifications')
  })

  it('opens the avatar dropdown and navigates to the profile page', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <Topbar
        activePage="dashboard"
        theme="light"
        onThemeChange={vi.fn()}
        unreadCount={0}
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={onNavigate}
        onProfileImageError={vi.fn()}
        onMenuOpen={vi.fn()}
      />,
    )

    const avatar = host.querySelector('button[aria-label="Buka menu profil"]') as HTMLButtonElement
    act(() => {
      avatar.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }))
    })

    const profileItem = Array.from(document.body.querySelectorAll('[role="menuitem"]')).find(
      (item) => item.textContent?.includes('Profil'),
    ) as HTMLElement
    expect(profileItem).toBeDefined()
    act(() => {
      profileItem.click()
    })
    expect(onNavigate).toHaveBeenCalledWith('profile')
  })
})

describe('AppShell', () => {
  it('renders the sidebar, top bar, page header, and children', () => {
    const host = mount(
      <AppShell
        activePage="dashboard"
        title="Halo, Pengguna"
        eyebrow="Ringkasan"
        theme="light"
        onThemeChange={vi.fn()}
        unreadCount={0}
        plan="project"
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={vi.fn()}
        onProfileImageError={vi.fn()}
      >
        <p>Konten ringkasan</p>
      </AppShell>,
    )

    expect(host.querySelector('aside')).not.toBeNull()
    expect(host.querySelector('header')).not.toBeNull()
    expect(host.querySelector('h1')?.textContent).toBe('Halo, Pengguna')
    expect(host.textContent).toContain('Konten ringkasan')
  })

  it('opens the mobile sheet and navigates from it', () => {
    const onNavigate = vi.fn()
    const host = mount(
      <AppShell
        activePage="dashboard"
        title="Ringkasan"
        theme="light"
        onThemeChange={vi.fn()}
        unreadCount={0}
        plan="project"
        profileName="Pengguna"
        profileImageUrl=""
        onNavigate={onNavigate}
        onProfileImageError={vi.fn()}
      >
        <p>Konten</p>
      </AppShell>,
    )

    const menuButton = host.querySelector(
      'button[aria-label="Buka menu navigasi"]',
    ) as HTMLButtonElement
    act(() => {
      menuButton.click()
    })

    const sheet = document.body.querySelector('[role="dialog"]') as HTMLElement
    expect(sheet).not.toBeNull()
    expect(sheet.textContent).toContain('Buat Dokumen')

    const createItem = Array.from(sheet.querySelectorAll('button')).find((button) =>
      button.textContent?.includes('Buat Dokumen'),
    ) as HTMLButtonElement
    act(() => {
      createItem.click()
    })
    expect(onNavigate).toHaveBeenCalledWith('create')
  })
})

describe('AppHeader (legacy header)', () => {
  it('supports the avatar error callback directly', () => {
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

    const avatarImg = host.querySelector('.avatar-button img') as HTMLImageElement
    act(() => {
      avatarImg.dispatchEvent(new Event('error'))
    })
    expect(onProfileImageError).toHaveBeenCalledTimes(1)
  })

  it('renders a borderless BrandMark SVG inside .brand-mark and preserves avatar onError', () => {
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
