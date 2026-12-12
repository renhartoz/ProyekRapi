// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import indexHtml from '../../index.html?raw'
import faviconSvg from '../../public/favicon.svg?raw'
import App from '../App'
import { BrandMark } from '../components/BrandMark'
import brandMarkSource from '../components/BrandMark.tsx?raw'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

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

describe('Graphite & Indigo design system', () => {
  it('renders BrandMark as a semantic graphite/indigo SVG with size mapping and zero hex literals', () => {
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
      expect(svg.outerHTML).toContain('var(--foreground)')
      expect(svg.outerHTML).toContain('var(--primary)')
      expect(svg.outerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(svg.outerHTML).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    }

    expect(brandMarkSource).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    expect(brandMarkSource).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
  })

  it('serves an adaptive graphite/indigo monogram in favicon.svg', () => {
    expect(faviconSvg).toContain('viewBox="0 0 48 48"')
    expect(faviconSvg).toContain('@media (prefers-color-scheme: dark)')
    expect(faviconSvg.toLowerCase()).toContain('#17171a')
    expect(faviconSvg.toLowerCase()).toContain('#4338ca')
    expect(faviconSvg.toLowerCase()).toContain('#f5f5f4')
    expect(faviconSvg.toLowerCase()).toContain('#818cf8')
    expect(faviconSvg).not.toContain('<rect')
  })

  it('defines shadcn tokens, semantic status tokens, Geist fonts, and both theme sets in index.css', () => {
    const indexCss = readTextAsset('../index.css')
    const themeMatch = indexCss.match(/@theme inline\s*\{([\s\S]*?)\}/)
    const rootMatch = indexCss.match(/:root\s*\{([\s\S]*?)\}/)
    const darkMatch = indexCss.match(/html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/)

    expect(themeMatch).not.toBeNull()
    expect(rootMatch).not.toBeNull()
    expect(darkMatch).not.toBeNull()

    expect(indexCss).toContain("@import 'tailwindcss'")
    expect(indexCss).toContain("@import 'tw-animate-css'")
    expect(indexCss).toContain('@custom-variant dark')

    const shadcnTokens = [
      '--background',
      '--foreground',
      '--card',
      '--card-foreground',
      '--popover',
      '--popover-foreground',
      '--primary',
      '--primary-foreground',
      '--secondary',
      '--secondary-foreground',
      '--muted',
      '--muted-foreground',
      '--accent',
      '--accent-foreground',
      '--destructive',
      '--destructive-foreground',
      '--border',
      '--input',
      '--ring',
      '--radius',
    ]

    for (const token of shadcnTokens) {
      expect(rootMatch?.[1]).toContain(`${token}:`)
    }
    for (const token of shadcnTokens.filter((token) => token !== '--radius')) {
      expect(darkMatch?.[1]).toContain(`${token}:`)
    }

    const statusTokens = [
      '--success',
      '--success-foreground',
      '--success-muted',
      '--success-muted-foreground',
      '--warning',
      '--warning-foreground',
      '--warning-muted',
      '--warning-muted-foreground',
      '--destructive-muted',
      '--destructive-muted-foreground',
    ]

    for (const token of statusTokens) {
      expect(rootMatch?.[1]).toContain(`${token}:`)
      expect(darkMatch?.[1]).toContain(`${token}:`)
    }

    expect(indexCss).not.toContain('--color-tertiary')
    expect(indexCss).not.toContain('--color-secondary-fixed')
    expect(indexCss).not.toContain('--color-error-container')
    expect(indexCss).not.toContain('--color-outline-variant')

    expect(themeMatch?.[1]).toContain('--color-background: var(--background)')
    expect(themeMatch?.[1]).toContain('--color-foreground: var(--foreground)')
    expect(themeMatch?.[1]).toContain('--color-primary: var(--primary)')
    expect(themeMatch?.[1]).toContain('--color-ring: var(--ring)')
    expect(themeMatch?.[1]).toContain('--color-success: var(--success)')
    expect(themeMatch?.[1]).toContain('--color-success-muted: var(--success-muted)')
    expect(themeMatch?.[1]).toContain('--color-warning: var(--warning)')
    expect(themeMatch?.[1]).toContain('--color-warning-muted: var(--warning-muted)')
    expect(themeMatch?.[1]).toContain('--color-destructive-muted: var(--destructive-muted)')
    expect(themeMatch?.[1]).toContain('--radius-sm: calc(var(--radius) - 4px)')
    expect(themeMatch?.[1]).toContain('--radius-md: calc(var(--radius) - 2px)')
    expect(themeMatch?.[1]).toContain('--radius-lg: var(--radius)')
    expect(themeMatch?.[1]).toContain('--animate-accordion-down')
    expect(themeMatch?.[1]).toContain('--animate-accordion-up')

    const requiredSnippets = [
      '#faf9f7',
      '#17171a',
      '#ffffff',
      '#e7e5e4',
      '#4338ca',
      '#0b0b0d',
      '#131316',
      '#f5f5f4',
      '#818cf8',
      'Geist',
      'Geist Mono',
      '::-webkit-scrollbar',
      '::-webkit-scrollbar-thumb',
      'prefers-reduced-motion',
    ]

    for (const snippet of requiredSnippets) {
      expect(indexCss).toContain(snippet)
    }

    expect(indexCss).not.toContain('Inter')
    expect(indexCss).not.toContain('Space Grotesk')
    expect(indexCss).not.toContain('JetBrains Mono')
    expect(indexCss).not.toContain('#2b00bb')
    expect(indexCss).not.toContain('#fcf8ff')
  })

  it('loads Geist fonts and adaptive theme-color metas in index.html', () => {
    expect(indexHtml).toContain('https://fonts.googleapis.com')
    expect(indexHtml).toContain('https://fonts.gstatic.com')
    expect(indexHtml).toContain('Geist')
    expect(indexHtml).toContain('Geist+Mono')
    expect(indexHtml).toContain('display=swap')
    expect(indexHtml).toContain('/favicon.svg')
    expect(indexHtml.toLowerCase()).toContain('#faf9f7')
    expect(indexHtml.toLowerCase()).toContain('#0b0b0d')
    expect(indexHtml).not.toContain('Inter')
    expect(indexHtml).not.toContain('Space+Grotesk')
    expect(indexHtml).not.toContain('JetBrains+Mono')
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

  it('merges class names with cn and wires the Button primitive to graphite/indigo tokens', () => {
    expect(cn('px-2', 'py-1')).toBe('px-2 py-1')
    expect(cn('px-2', false)).toBe('px-2')
    expect(cn('px-2', undefined)).toBe('px-2')
    expect(cn('rounded-md rounded-lg')).toBe('rounded-lg')

    const host = mount(<Button variant="default">Kirim</Button>)
    const button = host.querySelector('button')
    expect(button).not.toBeNull()
    expect(button?.getAttribute('data-slot')).toBe('button')
    expect(button?.textContent).toBe('Kirim')
    expect(button?.className).toContain('bg-primary')
    expect(button?.className).toContain('rounded-md')

    const iconHost = mount(
      <Button variant="ghost" size="icon">
        <span aria-hidden="true" />
      </Button>,
    )
    const iconButton = iconHost.querySelector('button')
    expect(iconButton?.className).toContain('size-9')
  })

  it('keeps the shadcn primitive source free of hex and rgb/hsl literals', () => {
    const sources = [
      '../components/ui/button.tsx',
      '../components/ui/card.tsx',
      '../components/ui/badge.tsx',
      '../components/ui/dialog.tsx',
      '../components/ui/sheet.tsx',
    ].map((path) => readTextAsset(path))

    for (const source of sources) {
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(source).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    }
  })
})
