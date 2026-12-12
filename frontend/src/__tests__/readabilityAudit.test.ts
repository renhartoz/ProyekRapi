import { describe, expect, it } from 'vitest'

interface NodeProcessLike {
  getBuiltinModule?: (id: string) => unknown
}

interface NodeDirentLike {
  name: string
  isDirectory: () => boolean
  isFile: () => boolean
}

interface NodeFsLike {
  readFileSync: (path: URL, encoding: string) => string
  readdirSync: (path: URL, options: { withFileTypes: true }) => NodeDirentLike[]
}

interface RgbColor {
  r: number
  g: number
  b: number
}

function getFs(): NodeFsLike {
  const nodeProcess = Reflect.get(globalThis, 'process') as NodeProcessLike | undefined
  const fsModule = nodeProcess?.getBuiltinModule?.('node:fs') as NodeFsLike | undefined
  if (!fsModule) {
    throw new Error('Unable to load node:fs')
  }
  return fsModule
}

function readSourceFile(relativePath: string): string {
  return getFs().readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

function collectNonTestTsFiles(relativeDir: string): string[] {
  const fs = getFs()
  const dirUrl = new URL(relativeDir, import.meta.url)
  const entries = fs.readdirSync(dirUrl, { withFileTypes: true })
  const files: string[] = []

  for (const entry of entries) {
    const childPath = `${relativeDir}${entry.name}${entry.isDirectory() ? '/' : ''}`
    if (entry.isDirectory()) {
      if (entry.name === '__tests__') {
        continue
      }
      files.push(...collectNonTestTsFiles(childPath))
      continue
    }
    if (entry.isFile() && /\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) {
      files.push(childPath)
    }
  }

  return files.sort()
}

export function hexToRgb(hex: string): RgbColor {
  const normalized = hex.trim().replace(/^#/, '')
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) {
    throw new Error(`Expected 6-digit hex color, received: ${hex}`)
  }
  return {
    r: Number.parseInt(normalized.slice(0, 2), 16),
    g: Number.parseInt(normalized.slice(2, 4), 16),
    b: Number.parseInt(normalized.slice(4, 6), 16),
  }
}

function linearizeChannel(channel255: number): number {
  const srgb = channel255 / 255
  return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4
}

export function relativeLuminance(hex: string): number {
  const { r, g, b } = hexToRgb(hex)
  return 0.2126 * linearizeChannel(r) + 0.7152 * linearizeChannel(g) + 0.0722 * linearizeChannel(b)
}

export function contrastRatio(fgHex: string, bgHex: string): number {
  const fgLum = relativeLuminance(fgHex)
  const bgLum = relativeLuminance(bgHex)
  const lighter = Math.max(fgLum, bgLum)
  const darker = Math.min(fgLum, bgLum)
  return (lighter + 0.05) / (darker + 0.05)
}

export function alphaCompositeHex(fgHex: string, alpha: number, bgHex: string): string {
  const fg = hexToRgb(fgHex)
  const bg = hexToRgb(bgHex)
  const blend = (fgChannel: number, bgChannel: number): string =>
    Math.round(fgChannel * alpha + bgChannel * (1 - alpha))
      .toString(16)
      .padStart(2, '0')
  return `#${blend(fg.r, bg.r)}${blend(fg.g, bg.g)}${blend(fg.b, bg.b)}`
}

function parseHexTokens(cssContent: string, selectorPattern: RegExp): Record<string, string> {
  const blockMatch = cssContent.match(selectorPattern)
  if (!blockMatch?.[1]) {
    throw new Error(`Missing CSS block for ${selectorPattern.source}`)
  }
  const tokens: Record<string, string> = {}
  const declarationPattern = /(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{6})\b/g
  for (const match of blockMatch[1].matchAll(declarationPattern)) {
    const tokenName = match[1]
    const hexValue = match[2]
    if (tokenName && hexValue) {
      tokens[tokenName] = hexValue.toLowerCase()
    }
  }
  return tokens
}

function requireToken(tokens: Record<string, string>, tokenName: string): string {
  const value = tokens[tokenName]
  if (!value) {
    throw new Error(`Missing token ${tokenName}`)
  }
  return value
}

const SEMANTIC_TOKENS = [
  '--background',
  '--foreground',
  '--card',
  '--card-foreground',
  '--muted-foreground',
  '--primary',
  '--primary-foreground',
  '--destructive',
  '--destructive-foreground',
  '--border',
  '--input',
  '--ring',
] as const

const STATUS_TOKENS = [
  '--color-tertiary',
  '--color-on-tertiary',
  '--color-tertiary-container',
  '--color-on-tertiary-container',
  '--color-tertiary-fixed',
  '--color-on-tertiary-fixed',
  '--color-secondary',
  '--color-on-secondary',
  '--color-secondary-container',
  '--color-on-secondary-container',
  '--color-secondary-fixed',
  '--color-on-secondary-fixed',
  '--color-error',
  '--color-on-error',
  '--color-error-container',
  '--color-on-error-container',
] as const

interface ContrastExpectation {
  label: string
  fgToken: string
  bgToken: string
  minRatio: number
}

const SEMANTIC_CONTRAST_PAIRS: ContrastExpectation[] = [
  {
    label: '--foreground on --background',
    fgToken: '--foreground',
    bgToken: '--background',
    minRatio: 7.0,
  },
  {
    label: '--card-foreground on --card',
    fgToken: '--card-foreground',
    bgToken: '--card',
    minRatio: 7.0,
  },
  {
    label: '--muted-foreground on --background',
    fgToken: '--muted-foreground',
    bgToken: '--background',
    minRatio: 4.5,
  },
  {
    label: '--muted-foreground on --card (sidebar nav)',
    fgToken: '--muted-foreground',
    bgToken: '--card',
    minRatio: 4.5,
  },
  {
    label: 'active nav --foreground on --secondary (sidebar)',
    fgToken: '--foreground',
    bgToken: '--secondary',
    minRatio: 7.0,
  },
  {
    label: '--primary-foreground on --primary',
    fgToken: '--primary-foreground',
    bgToken: '--primary',
    minRatio: 4.5,
  },
  {
    label: '--destructive-foreground on --destructive',
    fgToken: '--destructive-foreground',
    bgToken: '--destructive',
    minRatio: 4.5,
  },
  {
    label: '--primary on --background',
    fgToken: '--primary',
    bgToken: '--background',
    minRatio: 4.5,
  },
  {
    label: '--destructive on --background',
    fgToken: '--destructive',
    bgToken: '--background',
    minRatio: 4.5,
  },
]

const STATUS_CONTRAST_PAIRS: ContrastExpectation[] = [
  {
    label: '--color-on-tertiary on --color-tertiary',
    fgToken: '--color-on-tertiary',
    bgToken: '--color-tertiary',
    minRatio: 4.5,
  },
  {
    label: '--color-on-tertiary-container on --color-tertiary-container',
    fgToken: '--color-on-tertiary-container',
    bgToken: '--color-tertiary-container',
    minRatio: 4.5,
  },
  {
    label: '--color-on-tertiary-fixed on --color-tertiary-fixed (automate badge)',
    fgToken: '--color-on-tertiary-fixed',
    bgToken: '--color-tertiary-fixed',
    minRatio: 7.0,
  },
  {
    label: '--color-on-secondary on --color-secondary',
    fgToken: '--color-on-secondary',
    bgToken: '--color-secondary',
    minRatio: 4.5,
  },
  {
    label: '--color-on-secondary-container on --color-secondary-container',
    fgToken: '--color-on-secondary-container',
    bgToken: '--color-secondary-container',
    minRatio: 4.5,
  },
  {
    label: '--color-on-secondary-fixed on --color-secondary-fixed (augment badge)',
    fgToken: '--color-on-secondary-fixed',
    bgToken: '--color-secondary-fixed',
    minRatio: 7.0,
  },
  {
    label: '--color-on-error on --color-error',
    fgToken: '--color-on-error',
    bgToken: '--color-error',
    minRatio: 4.5,
  },
  {
    label: '--color-on-error-container on --color-error-container (error badge)',
    fgToken: '--color-on-error-container',
    bgToken: '--color-error-container',
    minRatio: 7.0,
  },
]

function verifyContrastMatrix(
  themeName: string,
  tokens: Record<string, string>,
  pairs: ContrastExpectation[],
): void {
  for (const pair of pairs) {
    const fgHex = requireToken(tokens, pair.fgToken)
    const bgHex = requireToken(tokens, pair.bgToken)
    const ratio = contrastRatio(fgHex, bgHex)
    expect(
      ratio,
      `${themeName} ${pair.label} (${fgHex} on ${bgHex}) = ${ratio.toFixed(2)}:1 < ${pair.minRatio}:1`,
    ).toBeGreaterThanOrEqual(pair.minRatio)
  }
}

function verifyBlendedBanners(themeName: string, tokens: Record<string, string>): void {
  const onSurface = requireToken(tokens, '--color-on-surface')
  const lowestSurface = requireToken(tokens, '--color-surface-container-lowest')

  const banners: Array<{ label: string; token: string; alpha: number }> = [
    { label: 'review-banner', token: '--color-secondary-container', alpha: 0.18 },
    { label: 'clarification-banner', token: '--color-primary-container', alpha: 0.08 },
    { label: 'automate-highlight', token: '--color-tertiary-fixed', alpha: 0.15 },
  ]

  for (const { label, token, alpha } of banners) {
    const bannerBg = alphaCompositeHex(requireToken(tokens, token), alpha, lowestSurface)
    const ratio = contrastRatio(onSurface, bannerBg)
    expect(
      ratio,
      `${themeName} ${label} (${onSurface} on ${bannerBg}) = ${ratio.toFixed(2)}:1 < 4.5:1`,
    ).toBeGreaterThanOrEqual(4.5)
  }
}

function extractCssRuleBodies(cssContent: string, selectorRegex: RegExp): string[] {
  const bodies: string[] = []
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g
  for (const match of cssContent.matchAll(rulePattern)) {
    const selector = match[1]?.trim() ?? ''
    const body = match[2] ?? ''
    if (selectorRegex.test(selector)) {
      bodies.push(body)
    }
  }
  return bodies
}

describe('W3C WCAG 2.1 math helpers', () => {
  it('computes exact relative luminance and contrast ratios for reference pairs', () => {
    expect(hexToRgb('#faf9f7')).toEqual({ r: 250, g: 249, b: 247 })
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6)
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6)
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#17171a', '#faf9f7')).toBeGreaterThan(15)
    expect(alphaCompositeHex('#ffffff', 0.5, '#000000')).toBe('#808080')
  })
})

describe('Graphite & Indigo WCAG 2.1 contrast audit', () => {
  const indexCss = readSourceFile('../index.css')

  it('passes all Light theme (:root) semantic, status, and blended-banner contrast pairs', () => {
    const lightTokens = parseHexTokens(indexCss, /:root\s*\{([\s\S]*?)\}/)
    for (const token of SEMANTIC_TOKENS) requireToken(lightTokens, token)
    for (const token of STATUS_TOKENS) requireToken(lightTokens, token)
    verifyContrastMatrix('Light (:root)', lightTokens, SEMANTIC_CONTRAST_PAIRS)
    verifyContrastMatrix('Light (:root)', lightTokens, STATUS_CONTRAST_PAIRS)
    verifyBlendedBanners('Light (:root)', lightTokens)
  })

  it('passes all Dark theme (html[data-theme="dark"]) semantic, status, and blended-banner pairs', () => {
    const darkTokens = parseHexTokens(indexCss, /html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/)
    for (const token of SEMANTIC_TOKENS) requireToken(darkTokens, token)
    for (const token of STATUS_TOKENS) requireToken(darkTokens, token)
    verifyContrastMatrix('Dark', darkTokens, SEMANTIC_CONTRAST_PAIRS)
    verifyContrastMatrix('Dark', darkTokens, STATUS_CONTRAST_PAIRS)
    verifyBlendedBanners('Dark', darkTokens)
  })
})

describe('CSS layout, typography, and minimalist readability invariants', () => {
  const indexCss = readSourceFile('../index.css')
  const appCss = readSourceFile('../App.css')
  const documentEditorSource = readSourceFile('../features/workspace/DocumentEditor.tsx')

  it('keeps every editor textarea readable via leading-relaxed or leading-7', () => {
    const textareas = documentEditorSource.match(/<textarea\b[^>]*>/g) ?? []
    expect(textareas.length).toBeGreaterThan(0)
    for (const textarea of textareas) {
      const readable = textarea.includes('leading-relaxed') || textarea.includes('leading-7')
      expect(readable, `editor textarea must use leading-relaxed or leading-7: ${textarea}`).toBe(
        true,
      )
    }
  })

  it('removes legacy 9999px pills, brutalist shadows, and glacier-mesh-canvas rules', () => {
    for (const source of [indexCss, appCss]) {
      expect(source).not.toContain('9999px')
      expect(source).not.toContain('--radius-pill')
      expect(source).not.toContain('--shadow-brutal')
      expect(source).not.toContain('4px 4px 0px')
      expect(source).not.toContain('.glacier-mesh-canvas')
    }
  })

  it('respects prefers-reduced-motion in index.css', () => {
    expect(indexCss).toContain('prefers-reduced-motion')
  })

  it('preserves explicit background-color and color on every .active:hover:not(:disabled) rule', () => {
    const activeHoverBodies = extractCssRuleBodies(appCss, /\.active:hover:not\(:disabled\)/)
    expect(activeHoverBodies.length).toBeGreaterThan(0)
    for (const body of activeHoverBodies) {
      expect(body).toMatch(/background-color\s*:/)
      expect(body).toMatch(/(?:^|[;\s])color\s*:/)
    }
  })

  it('contains zero hardcoded hex, rgb, or hsl color literals outside index.css and favicon.svg', () => {
    const hexPattern = /#[0-9a-fA-F]{3,8}\b/
    const colorFnPattern = /\b(?:rgb|hsl)a?\(/i

    expect(appCss).not.toMatch(hexPattern)
    expect(appCss).not.toMatch(colorFnPattern)

    const tsFiles = collectNonTestTsFiles('../')
    expect(tsFiles.length).toBeGreaterThan(0)
    for (const filePath of tsFiles) {
      const content = readSourceFile(filePath)
      expect(content, `${filePath} contains hex color literal`).not.toMatch(hexPattern)
      expect(content, `${filePath} contains rgb/hsl color literal`).not.toMatch(colorFnPattern)
    }
  })
})
