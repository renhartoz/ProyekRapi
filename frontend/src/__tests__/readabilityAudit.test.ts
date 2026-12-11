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

function parseColorTokensFromBlock(
  cssContent: string,
  selectorPattern: RegExp,
): Record<string, string> {
  const blockMatch = cssContent.match(selectorPattern)
  if (!blockMatch?.[1]) {
    throw new Error(`Missing CSS block for ${selectorPattern.source}`)
  }
  const tokens: Record<string, string> = {}
  const declarationPattern = /(--color-[a-z0-9-]+)\s*:\s*(#[0-9a-fA-F]{6})\s*;/g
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

const SURFACE_TIERS = [
  '--color-surface',
  '--color-surface-container-lowest',
  '--color-surface-container-low',
  '--color-surface-container',
  '--color-surface-container-high',
  '--color-surface-container-highest',
] as const

const PRIMARY_INTERACTIVE_SURFACES = [
  '--color-surface',
  '--color-surface-container-lowest',
  '--color-surface-container-low',
] as const

interface ContrastExpectation {
  label: string
  fgToken: string
  bgToken: string
  minRatio: number
}

const SEMANTIC_PAIR_EXPECTATIONS: ContrastExpectation[] = [
  ...SURFACE_TIERS.map((surfaceToken) => ({
    label: `--color-on-surface on ${surfaceToken}`,
    fgToken: '--color-on-surface',
    bgToken: surfaceToken,
    minRatio: 7.0,
  })),
  ...SURFACE_TIERS.map((surfaceToken) => ({
    label: `--color-on-surface-variant on ${surfaceToken}`,
    fgToken: '--color-on-surface-variant',
    bgToken: surfaceToken,
    minRatio: 4.5,
  })),
  {
    label: '--color-on-primary on --color-primary',
    fgToken: '--color-on-primary',
    bgToken: '--color-primary',
    minRatio: 4.5,
  },
  {
    label: '--color-on-primary on --color-primary-container (hover)',
    fgToken: '--color-on-primary',
    bgToken: '--color-primary-container',
    minRatio: 4.5,
  },
  ...PRIMARY_INTERACTIVE_SURFACES.map((surfaceToken) => ({
    label: `--color-primary on ${surfaceToken}`,
    fgToken: '--color-primary',
    bgToken: surfaceToken,
    minRatio: 4.5,
  })),
  {
    label: '--color-on-primary-fixed on --color-primary-fixed',
    fgToken: '--color-on-primary-fixed',
    bgToken: '--color-primary-fixed',
    minRatio: 7.0,
  },
  {
    label: '--color-on-secondary on --color-secondary',
    fgToken: '--color-on-secondary',
    bgToken: '--color-secondary',
    minRatio: 4.5,
  },
  {
    label: '--color-on-secondary-fixed on --color-secondary-fixed',
    fgToken: '--color-on-secondary-fixed',
    bgToken: '--color-secondary-fixed',
    minRatio: 4.5,
  },
  {
    label: '--color-on-secondary-container on --color-secondary-container',
    fgToken: '--color-on-secondary-container',
    bgToken: '--color-secondary-container',
    minRatio: 4.5,
  },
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
    label: '--color-on-tertiary-fixed on --color-tertiary-fixed',
    fgToken: '--color-on-tertiary-fixed',
    bgToken: '--color-tertiary-fixed',
    minRatio: 4.5,
  },
  {
    label: '--color-on-error on --color-error',
    fgToken: '--color-on-error',
    bgToken: '--color-error',
    minRatio: 4.5,
  },
  {
    label: '--color-on-error-container on --color-error-container',
    fgToken: '--color-on-error-container',
    bgToken: '--color-error-container',
    minRatio: 4.5,
  },
]

function verifyThemeContrastMatrix(themeName: string, tokens: Record<string, string>): void {
  for (const pair of SEMANTIC_PAIR_EXPECTATIONS) {
    const fgHex = requireToken(tokens, pair.fgToken)
    const bgHex = requireToken(tokens, pair.bgToken)
    const ratio = contrastRatio(fgHex, bgHex)
    expect(
      ratio,
      `${themeName} ${pair.label} (${fgHex} on ${bgHex}) = ${ratio.toFixed(2)}:1 < ${pair.minRatio}:1`,
    ).toBeGreaterThanOrEqual(pair.minRatio)
  }

  const onSurface = requireToken(tokens, '--color-on-surface')
  const lowestSurface = requireToken(tokens, '--color-surface-container-lowest')

  const reviewBannerBg = alphaCompositeHex(
    requireToken(tokens, '--color-secondary-container'),
    0.18,
    lowestSurface,
  )
  const reviewBannerRatio = contrastRatio(onSurface, reviewBannerBg)
  expect(
    reviewBannerRatio,
    `${themeName} review-banner (${onSurface} on ${reviewBannerBg}) = ${reviewBannerRatio.toFixed(2)}:1 < 7.0:1`,
  ).toBeGreaterThanOrEqual(7.0)

  const clarificationBannerBg = alphaCompositeHex(
    requireToken(tokens, '--color-primary-container'),
    0.08,
    lowestSurface,
  )
  const clarificationBannerRatio = contrastRatio(onSurface, clarificationBannerBg)
  expect(
    clarificationBannerRatio,
    `${themeName} clarification-banner (${onSurface} on ${clarificationBannerBg}) = ${clarificationBannerRatio.toFixed(2)}:1 < 7.0:1`,
  ).toBeGreaterThanOrEqual(7.0)

  const automateHighlightBg = alphaCompositeHex(
    requireToken(tokens, '--color-tertiary-fixed'),
    0.15,
    lowestSurface,
  )
  const automateHighlightRatio = contrastRatio(onSurface, automateHighlightBg)
  expect(
    automateHighlightRatio,
    `${themeName} automate-highlight (${onSurface} on ${automateHighlightBg}) = ${automateHighlightRatio.toFixed(2)}:1 < 7.0:1`,
  ).toBeGreaterThanOrEqual(7.0)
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

function extractLineHeight(ruleBody: string): number | null {
  const match = ruleBody.match(/line-height\s*:\s*([0-9]+(?:\.[0-9]+)?)\s*;/)
  if (!match?.[1]) {
    return null
  }
  return Number.parseFloat(match[1])
}

function extractGapPx(ruleBody: string): number | null {
  const match = ruleBody.match(/gap\s*:\s*([0-9]+(?:\.[0-9]+)?)px\s*;/)
  if (!match?.[1]) {
    return null
  }
  return Number.parseFloat(match[1])
}

describe('W3C WCAG 2.1 math helpers', () => {
  it('computes exact relative luminance and contrast ratios for reference pairs', () => {
    expect(hexToRgb('#fcf8ff')).toEqual({ r: 252, g: 248, b: 255 })
    expect(relativeLuminance('#000000')).toBeCloseTo(0, 6)
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1, 6)
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21, 5)
    expect(contrastRatio('#1b1b23', '#fcf8ff')).toBeGreaterThan(15)
    expect(alphaCompositeHex('#ffffff', 0.5, '#000000')).toBe('#808080')
  })
})

describe('Aura Tech WCAG 2.1 contrast audit', () => {
  const indexCss = readSourceFile('../index.css')

  it('passes all Light theme (:root) WCAG 2.1 AA/AAA semantic contrast pairs and blended banners', () => {
    const lightTokens = parseColorTokensFromBlock(indexCss, /:root\s*\{([\s\S]*?)\}/)
    verifyThemeContrastMatrix('Light (:root)', lightTokens)
  })

  it('passes all Dark theme (html[data-theme="dark"]) WCAG 2.1 AA/AAA semantic contrast pairs and blended banners', () => {
    const darkTokens = parseColorTokensFromBlock(
      indexCss,
      /html\[data-theme='dark'\]\s*\{([\s\S]*?)\}/,
    )
    verifyThemeContrastMatrix('Dark', darkTokens)
  })
})

describe('CSS layout, typography, and minimalist readability invariants', () => {
  const appCss = readSourceFile('../App.css')

  it('enforces readable line-height >= 1.6 on all document editors and section bodies', () => {
    const requiredSelectors: Array<{ label: string; pattern: RegExp }> = [
      {
        label: '.technical-editor textarea',
        pattern: /(?:^|,)\s*\.technical-editor\s+textarea\s*(?:,|$)/m,
      },
      {
        label: '.augment-editor',
        pattern: /(?:^|,)\s*(?:[a-z0-9._-]+\s+)?\.augment-editor\s*(?:,|$)/m,
      },
      { label: '.normal-editor', pattern: /(?:^|,)\s*\.normal-editor\s*(?:,|$)/m },
      { label: '.section-body', pattern: /(?:^|,)\s*\.section-body\s*(?:,|$)/m },
      {
        label: '.clarification-form textarea',
        pattern: /(?:^|,)\s*\.clarification-form\s+textarea\s*(?:,|$)/m,
      },
    ]

    for (const { label, pattern } of requiredSelectors) {
      const bodies = extractCssRuleBodies(appCss, pattern)
      const lineHeights = bodies
        .map((body) => extractLineHeight(body))
        .filter((value): value is number => value !== null)
      expect(lineHeights.length, `${label} must define line-height`).toBeGreaterThan(0)
      for (const lineHeight of lineHeights) {
        expect(lineHeight, `${label} line-height ${lineHeight} < 1.6`).toBeGreaterThanOrEqual(1.6)
      }
    }
  })

  it('removes legacy 9999px pills, brutalist shadows, and glacier-mesh-canvas rules from App.css', () => {
    expect(appCss).not.toContain('9999px')
    expect(appCss).not.toContain('--radius-pill')
    expect(appCss).not.toContain('--shadow-brutal')
    expect(appCss).not.toContain('4px 4px 0px')
    expect(appCss).not.toContain('.glacier-mesh-canvas')
  })

  it('enforces scrollable context rail, icon shrink protection, and section-nav gap >= 14px', () => {
    const scrollBodies = extractCssRuleBodies(appCss, /^\.context-panel-scroll$/)
    expect(scrollBodies.length).toBeGreaterThan(0)
    expect(scrollBodies[0]).toMatch(/overflow-y:\s*auto\s*;/)
    expect(scrollBodies[0]).toMatch(/min-height:\s*0\s*;/)

    const scrollChildBodies = extractCssRuleBodies(appCss, /^\.context-panel-scroll\s*>\s*\*$/)
    expect(scrollChildBodies.length).toBeGreaterThan(0)
    expect(scrollChildBodies[0]).toMatch(/flex-shrink:\s*0\s*;/)

    const fileIconBodies = extractCssRuleBodies(
      appCss,
      /\.safe-file\s+svg[\s\S]*\.blocked-file\s+svg/,
    )
    expect(fileIconBodies.length).toBeGreaterThan(0)
    expect(fileIconBodies[0]).toMatch(/flex-shrink:\s*0\s*;/)

    const sectionNavBodies = extractCssRuleBodies(appCss, /^\.section-nav$/)
    expect(sectionNavBodies.length).toBeGreaterThan(0)
    const sectionNavGap = extractGapPx(sectionNavBodies[0] ?? '')
    expect(sectionNavGap).not.toBeNull()
    expect(sectionNavGap ?? 0).toBeGreaterThanOrEqual(14)
  })

  it('preserves explicit background-color and color on every .active:hover:not(:disabled) rule', () => {
    const activeHoverBodies = extractCssRuleBodies(appCss, /\.active:hover:not\(:disabled\)/)
    expect(activeHoverBodies.length).toBeGreaterThan(0)
    for (const body of activeHoverBodies) {
      expect(body).toMatch(/background-color\s*:/)
      expect(body).toMatch(/(?:^|[;\s])color\s*:/)
    }
  })

  it('contains zero hardcoded hex, rgb, or hsl color literals in App.css and all non-test TS/TSX files', () => {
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
