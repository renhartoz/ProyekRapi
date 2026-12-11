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

describe('Aura Tech design system', () => {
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
      expect(svg.outerHTML).toContain('var(--color-on-surface)')
      expect(svg.outerHTML).toContain('var(--color-primary)')
      expect(svg.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(svg.outerHTML).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    }

    expect(brandMarkSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(brandMarkSource).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
  })

  it('serves an adaptive borderless geometric monogram in favicon.svg', () => {
    expect(faviconSvg).toContain('viewBox="0 0 48 48"')
    expect(faviconSvg).toContain('@media (prefers-color-scheme: dark)')
    expect(faviconSvg.toLowerCase()).toContain('#1b1b23')
    expect(faviconSvg.toLowerCase()).toContain('#2b00bb')
    expect(faviconSvg.toLowerCase()).toContain('#f3effc')
    expect(faviconSvg.toLowerCase()).toContain('#c5c0ff')
    expect(faviconSvg).not.toContain('<rect')
  })

  it('defines all Aura Tech M3 semantic tokens, typography, dark theme, and sharp scrollbars in index.css', () => {
    const indexCss = readTextAsset('../index.css')
    const themeMatch = indexCss.match(/@theme\s*\{([\s\S]*?)\}/)
    const rootMatch = indexCss.match(/:root\s*\{([\s\S]*?)\}/)
    const darkMatch = indexCss.match(/html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/)

    expect(themeMatch).not.toBeNull()
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    const m3ColorTokens = [
      '--color-surface',
      '--color-surface-dim',
      '--color-surface-bright',
      '--color-surface-container-lowest',
      '--color-surface-container-low',
      '--color-surface-container',
      '--color-surface-container-high',
      '--color-surface-container-highest',
      '--color-surface-variant',
      '--color-background',
      '--color-on-surface',
      '--color-on-surface-variant',
      '--color-on-background',
      '--color-inverse-surface',
      '--color-inverse-on-surface',
      '--color-outline',
      '--color-outline-variant',
      '--color-surface-tint',
      '--color-primary',
      '--color-on-primary',
      '--color-primary-container',
      '--color-on-primary-container',
      '--color-inverse-primary',
      '--color-primary-fixed',
      '--color-primary-fixed-dim',
      '--color-on-primary-fixed',
      '--color-on-primary-fixed-variant',
      '--color-secondary',
      '--color-on-secondary',
      '--color-secondary-container',
      '--color-on-secondary-container',
      '--color-secondary-fixed',
      '--color-secondary-fixed-dim',
      '--color-on-secondary-fixed',
      '--color-on-secondary-fixed-variant',
      '--color-tertiary',
      '--color-on-tertiary',
      '--color-tertiary-container',
      '--color-on-tertiary-container',
      '--color-tertiary-fixed',
      '--color-tertiary-fixed-dim',
      '--color-on-tertiary-fixed',
      '--color-on-tertiary-fixed-variant',
      '--color-error',
      '--color-on-error',
      '--color-error-container',
      '--color-on-error-container',
    ]

    for (const token of m3ColorTokens) {
      expect(themeMatch?.[1]).toContain(`${token}:`)
      expect(rootMatch?.[1]).toContain(`${token}:`)
      expect(darkMatch?.[1]).toContain(`${token}:`)
    }

    const requiredSnippets = [
      '#fcf8ff',
      '#111018',
      '#1b1b23',
      '#f3effc',
      '#2b00bb',
      '#c5c0ff',
      '#432dd7',
      '#dcd8ff',
      '#735c00',
      '#fdd02d',
      '#00422e',
      '#71fbc5',
      '#ba1a1a',
      '#ffb4ab',
      '--font-display',
      '--font-sans',
      'Inter',
      '--font-label',
      'Space Grotesk',
      '--font-mono',
      'JetBrains Mono',
      '--shadow-ambient',
      '--shadow-ambient-hover',
      '--radius-sharp',
      '::-webkit-scrollbar',
      '::-webkit-scrollbar-thumb',
      'width: 8px',
      'border-radius: 0px',
      'var(--color-surface-container-high)',
      'var(--color-surface)',
    ]

    for (const snippet of requiredSnippets) {
      expect(indexCss).toContain(snippet)
    }
    expect(indexCss).not.toContain('Playfair Display')
  })

  it('loads Google Fonts and adaptive theme-color meta tags in index.html', () => {
    expect(indexHtml).toContain('https://fonts.googleapis.com')
    expect(indexHtml).toContain('https://fonts.gstatic.com')
    expect(indexHtml).not.toContain('Playfair+Display')
    expect(indexHtml).toContain('Inter')
    expect(indexHtml).toContain('Space+Grotesk')
    expect(indexHtml).toContain('JetBrains+Mono')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('/favicon.svg')
    expect(indexHtml.toLowerCase()).toContain('#fcf8ff')
    expect(indexHtml.toLowerCase()).toContain('#111018')
  })

  it('initializes App theme to light by default, respects persisted dark mode, and renders zero canvas elements', () => {
    const lightHost = mount(<App />)
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(lightHost.querySelectorAll('canvas')).toHaveLength(0)

    act(() => {
      root?.unmount()
    })
    root = null
    container?.remove()
    container = null

    window.localStorage.setItem('proyeksi-rapi-theme', 'dark')
    const darkHost = mount(<App />)
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(darkHost.querySelectorAll('canvas')).toHaveLength(0)
  })

  it('defines primary container hover tokens in light and dark themes and preserves active pill hover contrast in App.css', () => {
    const indexCss = readTextAsset('../index.css')
    const appCss = readTextAsset('../App.css')

    const themeMatch = indexCss.match(/@theme\s*\{([\s\S]*?)\}/)
    const rootMatch = indexCss.match(/:root\s*\{([\s\S]*?)\}/)
    const darkMatch = indexCss.match(/html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/)

    expect(themeMatch?.[1]).toMatch(/--color-primary-container:\s*#432dd7;/)
    expect(rootMatch?.[1]).toMatch(/--color-primary-container:\s*#432dd7;/)
    expect(darkMatch?.[1]).toMatch(/--color-primary-container:\s*#dcd8ff;/)
    expect(indexCss).not.toContain('--color-accent-hover')
    expect(indexCss).not.toContain('--color-on-accent')
    expect(indexCss).not.toContain('--shadow-brutal')
    expect(indexCss).not.toContain('--radius-pill')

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
    expect(activeHoverRuleMatch?.[1]).toMatch(
      /background-color:\s*var\(--color-primary-container\);/,
    )
    expect(activeHoverRuleMatch?.[1]).toMatch(/color:\s*var\(--color-on-primary\);/)

    const ctaHoverRuleMatch = appCss.match(
      /\.generate-button:hover:not\(:disabled\),[\s\S]*?\.landing-logo-button:hover:not\(:disabled\)[^{]*\{([\s\S]*?)\}/,
    )
    expect(ctaHoverRuleMatch).not.toBeNull()
    expect(ctaHoverRuleMatch?.[1]).toMatch(/background-color:\s*var\(--color-primary-container\);/)
    expect(ctaHoverRuleMatch?.[1]).toMatch(/color:\s*var\(--color-on-primary\);/)

    expect(appCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(appCss).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    expect(appCss).not.toContain('/*')
    expect(indexCss).not.toContain('/*')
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
