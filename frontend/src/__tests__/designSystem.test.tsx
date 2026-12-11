// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import faviconSvg from '../../public/favicon.svg?raw'
import App from '../App'
import { BrandMark } from '../components/BrandMark'
import brandMarkSource from '../components/BrandMark.tsx?raw'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

interface NodeProcessLike {
  getBuiltinModule?: (id: string) => unknown
}

interface NodeFsLike {
  readFileSync: (path: URL, encoding: string) => string
}

function readTextAsset(relativePath: string): string {
  const nodeProcess = Reflect.get(globalThis, 'process') as NodeProcessLike | undefined
  const fsModule = nodeProcess?.getBuiltinModule?.('node:fs') as NodeFsLike | undefined
  if (!fsModule) {
    throw new Error(`Unable to load node:fs to inspect ${relativePath}`)
  }
  return fsModule.readFileSync(new URL(relativePath, import.meta.url), 'utf8')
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

beforeEach(() => {
  window.localStorage.clear()
  delete document.documentElement.dataset.theme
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
})

describe('Glacier & Cobalt design system', () => {
  it('renders BrandMark as a borderless semantic SVG with size mapping and zero hex literals', () => {
    const host = mount(
      <div>
        <BrandMark />
        <BrandMark size="sm" className="mark-sm" />
        <BrandMark size="md" className="mark-md" />
        <BrandMark size="lg" className="mark-lg" />
      </div>,
    )

    const svgs = Array.from(host.querySelectorAll('svg'))
    expect(svgs).toHaveLength(4)

    const [defaultSvg, smSvg, mdSvg, lgSvg] = svgs
    expect(defaultSvg?.getAttribute('width')).toBe('32')
    expect(defaultSvg?.getAttribute('height')).toBe('32')
    expect(smSvg?.getAttribute('width')).toBe('24')
    expect(smSvg?.getAttribute('height')).toBe('24')
    expect(smSvg?.getAttribute('class')).toContain('mark-sm')
    expect(mdSvg?.getAttribute('width')).toBe('32')
    expect(mdSvg?.getAttribute('height')).toBe('32')
    expect(lgSvg?.getAttribute('width')).toBe('48')
    expect(lgSvg?.getAttribute('height')).toBe('48')

    for (const svg of svgs) {
      expect(svg.getAttribute('aria-hidden')).toBe('true')
      expect(svg.getAttribute('focusable')).toBe('false')
      expect(svg.getAttribute('viewBox')).toBe('0 0 48 48')
      expect(svg.querySelector('rect')).toBeNull()
      expect(svg.outerHTML).toContain('var(--color-text-primary)')
      expect(svg.outerHTML).toContain('var(--color-accent-primary)')
      expect(svg.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(svg.outerHTML).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    }

    expect(brandMarkSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(brandMarkSource).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
  })

  it('serves an adaptive borderless geometric monogram in favicon.svg', () => {
    expect(faviconSvg).toContain('viewBox="0 0 48 48"')
    expect(faviconSvg).toContain('@media (prefers-color-scheme: dark)')
    expect(faviconSvg).toContain('#090D16')
    expect(faviconSvg).toContain('#155EEF')
    expect(faviconSvg).toContain('#FFFFFF')
    expect(faviconSvg).toContain('#93C5FD')
    expect(faviconSvg.toLowerCase()).not.toContain('#863bff')
    expect(faviconSvg).not.toContain('<rect')
  })

  it('defines all Glacier & Cobalt semantic tokens, typography, dark theme, and sharp scrollbars in index.css', () => {
    const indexCss = readTextAsset('../index.css')
    const requiredTokens = [
      '#f4f7fb',
      '#ffffff',
      '#e3eefa',
      '#000000',
      '#090d16',
      '#334155',
      '#155eef',
      '#93c5fd',
      '#0284c7',
      '#2563eb',
      '#1e40af',
      '#0369a1',
      'Space Grotesk',
      'Inter',
      'JetBrains Mono',
      '@theme',
      ':root',
      "html[data-theme='dark']",
      '--color-on-accent',
      '--color-status-automate',
      '--color-status-automate-bg',
      '--color-status-augment',
      '--color-status-augment-bg',
      '--color-status-needs-input',
      '--color-status-needs-input-bg',
      '--color-status-danger',
      '--color-status-danger-bg',
      '--shadow-brutal',
      '--radius-structural',
      '--radius-pill',
      '--radius-thumb',
      '::-webkit-scrollbar',
      '::-webkit-scrollbar-thumb',
    ]

    for (const token of requiredTokens) {
      expect(indexCss).toContain(token)
    }
  })

  it('loads Google Fonts and adaptive theme-color meta tags in index.html', () => {
    expect(indexHtml).toContain('https://fonts.googleapis.com')
    expect(indexHtml).toContain('https://fonts.gstatic.com')
    expect(indexHtml).toContain('Space+Grotesk')
    expect(indexHtml).toContain('Inter')
    expect(indexHtml).toContain('JetBrains+Mono')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('/favicon.svg')
    expect(indexHtml).toContain('#F4F7FB')
    expect(indexHtml).toContain('#070B14')
  })

  it('initializes App theme to light by default and respects persisted dark mode', () => {
    mount(<App />)
    expect(document.documentElement.dataset.theme).toBe('light')

    act(() => {
      root?.unmount()
    })
    root = null
    container?.remove()
    container = null

    window.localStorage.setItem('proyeksi-rapi-theme', 'dark')
    mount(<App />)
    expect(document.documentElement.dataset.theme).toBe('dark')
  })

  it('defines --color-accent-hover in light and dark themes and preserves active pill hover contrast in App.css', () => {
    const indexCss = readTextAsset('../index.css')
    const appCss = readTextAsset('../App.css')

    const themeMatch = indexCss.match(/@theme\s*\{([\s\S]*?)\}/)
    const rootMatch = indexCss.match(/:root\s*\{([\s\S]*?)\}/)
    const darkMatch = indexCss.match(/html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/)

    expect(themeMatch?.[1]).toMatch(/--color-accent-hover:\s*#1e40af;/)
    expect(rootMatch?.[1]).toMatch(/--color-accent-hover:\s*#1e40af;/)
    expect(darkMatch?.[1]).toMatch(/--color-accent-hover:\s*#93c5fd;/)

    const activeHoverRuleMatch = appCss.match(
      /\.top-nav-item\.active:hover:not\(:disabled\),[\s\S]*?\.avatar-button\.active:hover:not\(:disabled\)[^{]*\{([\s\S]*?)\}/,
    )

    expect(activeHoverRuleMatch).not.toBeNull()
    expect(activeHoverRuleMatch?.[0]).toContain('.top-nav-item.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[0]).toContain('.document-tabs button.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[0]).toContain('.section-nav button.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[0]).toContain('.section-nav-item.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[0]).toContain('.notification-button.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[0]).toContain('.avatar-button.active:hover:not(:disabled)')
    expect(activeHoverRuleMatch?.[1]).toMatch(/background-color:\s*var\(--color-accent-hover\);/)
    expect(activeHoverRuleMatch?.[1]).toMatch(/color:\s*var\(--color-on-accent\);/)

    const ctaHoverRuleMatch = appCss.match(
      /\.generate-button:hover:not\(:disabled\),[\s\S]*?\.landing-logo-button:hover:not\(:disabled\)[^{]*\{([\s\S]*?)\}/,
    )
    expect(ctaHoverRuleMatch).not.toBeNull()
    expect(ctaHoverRuleMatch?.[1]).toMatch(/background-color:\s*var\(--color-accent-hover\);/)
    expect(ctaHoverRuleMatch?.[1]).toMatch(/color:\s*var\(--color-on-accent\);/)

    expect(appCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(appCss).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
  })

  it('defines scrollable Konteks Proyek rail, icon shrink protection, and section-nav spacing in App.css', () => {
    const appCss = readTextAsset('../App.css')

    const contextPanelMatch = appCss.match(/\.context-panel\s*\{([^}]*)\}/)
    expect(contextPanelMatch?.[1]).toMatch(/min-height:\s*0;/)
    expect(contextPanelMatch?.[1]).toMatch(/overflow:\s*hidden;/)

    const scrollRailMatch = appCss.match(/\.context-panel-scroll\s*\{([^}]*)\}/)
    expect(scrollRailMatch?.[1]).toMatch(/flex:\s*1\s+1\s+auto;/)
    expect(scrollRailMatch?.[1]).toMatch(/min-height:\s*0;/)
    expect(scrollRailMatch?.[1]).toMatch(/overflow-y:\s*auto;/)

    const scrollChildMatch = appCss.match(/\.context-panel-scroll\s*>\s*\*\s*\{([^}]*)\}/)
    expect(scrollChildMatch?.[1]).toMatch(/flex-shrink:\s*0;/)

    const pinnedMatch = appCss.match(/\.panel-heading,\s*\.confidence-summary\s*\{([^}]*)\}/)
    expect(pinnedMatch?.[1]).toMatch(/flex-shrink:\s*0;/)

    const confidenceSummaryBlocks = Array.from(
      appCss.matchAll(/\.confidence-summary\s*\{([^}]*)\}/g),
    ).map((match) => match[1])
    expect(confidenceSummaryBlocks.some((block) => /margin-top:\s*0;/.test(block))).toBe(true)
    expect(confidenceSummaryBlocks.some((block) => /margin-top:\s*auto;/.test(block))).toBe(false)

    const fileIconMatch = appCss.match(/\.safe-file svg,\s*\.blocked-file svg\s*\{([^}]*)\}/)
    expect(fileIconMatch?.[1]).toMatch(/flex-shrink:\s*0;/)

    const fileCodeMatch = appCss.match(/\.safe-file code,\s*\.blocked-file code\s*\{([^}]*)\}/)
    expect(fileCodeMatch?.[1]).toMatch(/min-width:\s*0;/)
    expect(fileCodeMatch?.[1]).toMatch(/flex:\s*1;/)

    const sectionNavMatch = appCss.match(/\.section-nav\s*\{([^}]*)\}/)
    expect(sectionNavMatch?.[1]).toMatch(/padding:\s*16px;/)
    expect(sectionNavMatch?.[1]).toMatch(/gap:\s*14px;/)

    const sectionNavButtonMatch = appCss.match(
      /\.section-nav button,\s*\.section-nav-item\s*\{\s*width:\s*100%;([^}]*)\}/,
    )
    expect(sectionNavButtonMatch?.[1]).toMatch(/padding:\s*12px\s+15px;/)
    expect(sectionNavButtonMatch?.[1]).toMatch(/flex-shrink:\s*0;/)

    const tabletMediaStart = appCss.indexOf('@media (max-width: 1024px)')
    const mobileMediaStart = appCss.indexOf('@media (max-width: 768px)')
    expect(tabletMediaStart).toBeGreaterThan(-1)
    expect(mobileMediaStart).toBeGreaterThan(tabletMediaStart)
    const tabletMediaBlock = appCss.slice(tabletMediaStart, mobileMediaStart)

    expect(tabletMediaBlock).toMatch(/\.context-panel\s*\{[^}]*overflow:\s*visible;/)
    expect(tabletMediaBlock).toMatch(
      /\.context-panel-scroll\s*\{[^}]*overflow-y:\s*visible;[^}]*padding-right:\s*0;/,
    )
  })
})
