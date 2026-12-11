// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from '../App'
import {
  CodeToPitchIllustration,
  PipelineOrbitIllustration,
} from '../components/EditorialIllustrations'
import { GlacierMeshCanvas } from '../components/GlacierMeshCanvas'
import { computeViewportScale, projectRibbonLattice } from '../lib/meshGeometry'

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })

interface NodeProcessLike {
  getBuiltinModule?: (id: string) => unknown
}

interface NodeFsLike {
  readFileSync: (path: URL, encoding: string) => string
}

function readSourceText(relativePath: string): string {
  const nodeProcess = Reflect.get(globalThis, 'process') as NodeProcessLike | undefined
  const fsModule = nodeProcess?.getBuiltinModule?.('node:fs') as NodeFsLike | undefined
  if (!fsModule) {
    throw new Error(`Unable to load node:fs to inspect ${relativePath}`)
  }
  return fsModule.readFileSync(new URL(relativePath, import.meta.url), 'utf8')
}

interface MockCanvasContext {
  clearRect: ReturnType<typeof vi.fn>
  beginPath: ReturnType<typeof vi.fn>
  moveTo: ReturnType<typeof vi.fn>
  lineTo: ReturnType<typeof vi.fn>
  stroke: ReturnType<typeof vi.fn>
  arc: ReturnType<typeof vi.fn>
  fill: ReturnType<typeof vi.fn>
  setTransform: ReturnType<typeof vi.fn>
  fillStyle: string
  strokeStyle: string
  lineWidth: number
  globalAlpha: number
}

function createMockCanvasContext(): MockCanvasContext {
  return {
    clearRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    arc: vi.fn(),
    fill: vi.fn(),
    setTransform: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    globalAlpha: 1,
  }
}

interface MockMediaQueryController {
  mediaQuery: MediaQueryList
  dispatchChange: (matches: boolean) => void
}

function createMockMediaQuery(initialMatches: boolean): MockMediaQueryController {
  let currentMatches = initialMatches
  const listeners = new Set<(event: MediaQueryListEvent) => void>()

  const mediaQuery = {
    get matches() {
      return currentMatches
    },
    media: '(prefers-reduced-motion: reduce)',
    onchange: null,
    addEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.add(listener as (event: MediaQueryListEvent) => void)
      }
    }),
    removeEventListener: vi.fn((type: string, listener: EventListenerOrEventListenerObject) => {
      if (type === 'change' && typeof listener === 'function') {
        listeners.delete(listener as (event: MediaQueryListEvent) => void)
      }
    }),
    addListener: vi.fn(),
    removeListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
  } as unknown as MediaQueryList

  return {
    mediaQuery,
    dispatchChange: (matches: boolean) => {
      currentMatches = matches
      const event = {
        matches,
        media: '(prefers-reduced-motion: reduce)',
      } as MediaQueryListEvent
      for (const listener of listeners) {
        listener(event)
      }
    },
  }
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
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('meshGeometry', () => {
  it('scales mobile viewports strongly so projected lattice covers at least 60% of 375px width', () => {
    const mobileScale = computeViewportScale(375, 812)
    const desktopScale = computeViewportScale(1440, 900)

    expect(mobileScale.cols).toBe(14)
    expect(mobileScale.rows).toBe(8)
    expect(desktopScale.cols).toBe(22)
    expect(desktopScale.rows).toBe(10)
    expect(mobileScale.scale / 375).toBeGreaterThan(desktopScale.scale / 1440)
    expect(mobileScale.amplitude).toBeGreaterThan(desktopScale.amplitude)

    const { nodes, edges } = projectRibbonLattice({
      width: 375,
      height: 812,
      time: 0,
      pointerX: 0,
      pointerY: 0,
      scrollY: 0,
    })

    expect(nodes).toHaveLength(14 * 8)
    expect(edges.length).toBeGreaterThan(0)

    const xs = nodes.map((node) => node.x)
    const spanX = Math.max(...xs) - Math.min(...xs)
    expect(spanX).toBeGreaterThanOrEqual(375 * 0.6)
  })

  it('sorts edges and nodes strictly back-to-front and responds deterministically to pointer and scroll', () => {
    const baseline = projectRibbonLattice({
      width: 1280,
      height: 720,
      time: 0.5,
      pointerX: 0,
      pointerY: 0,
      scrollY: 0,
    })

    const repeated = projectRibbonLattice({
      width: 1280,
      height: 720,
      time: 0.5,
      pointerX: 0,
      pointerY: 0,
      scrollY: 0,
    })

    expect(baseline).toEqual(repeated)

    for (let i = 0; i < baseline.edges.length - 1; i += 1) {
      expect(baseline.edges[i].avgZ).toBeLessThanOrEqual(baseline.edges[i + 1].avgZ)
    }

    for (let i = 0; i < baseline.nodes.length - 1; i += 1) {
      expect(baseline.nodes[i].z).toBeLessThanOrEqual(baseline.nodes[i + 1].z)
    }

    for (const node of baseline.nodes) {
      expect(node.depthFactor).toBeGreaterThanOrEqual(0.15)
      expect(node.depthFactor).toBeLessThanOrEqual(1)
    }

    const withPointerX = projectRibbonLattice({
      width: 1280,
      height: 720,
      time: 0.5,
      pointerX: 0.8,
      pointerY: 0,
      scrollY: 0,
    })
    const withPointerY = projectRibbonLattice({
      width: 1280,
      height: 720,
      time: 0.5,
      pointerX: 0,
      pointerY: -0.7,
      scrollY: 0,
    })
    const withScrollY = projectRibbonLattice({
      width: 1280,
      height: 720,
      time: 0.5,
      pointerX: 0,
      pointerY: 0,
      scrollY: 420,
    })

    const findCorner = (list: typeof baseline.nodes) =>
      list.find((node) => node.row === 0 && node.col === 0)

    const baseCorner = findCorner(baseline.nodes)
    const xCorner = findCorner(withPointerX.nodes)
    const yCorner = findCorner(withPointerY.nodes)
    const scrollCorner = findCorner(withScrollY.nodes)

    expect(baseCorner).toBeDefined()
    expect(xCorner).toBeDefined()
    expect(yCorner).toBeDefined()
    expect(scrollCorner).toBeDefined()
    expect(xCorner?.x).not.toBeCloseTo(baseCorner?.x ?? 0, 2)
    expect(yCorner?.y).not.toBeCloseTo(baseCorner?.y ?? 0, 2)
    expect(scrollCorner?.y).not.toBeCloseTo(baseCorner?.y ?? 0, 2)
  })

  it('sanitizes 0x0 and non-finite NaN/Infinity inputs into finite coordinates and depthFactor values', () => {
    const zeroScale = computeViewportScale(0, 0)
    expect(Number.isFinite(zeroScale.scale)).toBe(true)
    expect(zeroScale.scale).toBeGreaterThan(0)
    expect(Number.isFinite(zeroScale.amplitude)).toBe(true)
    expect(zeroScale.cols).toBe(14)
    expect(zeroScale.rows).toBe(8)

    const nonFiniteScale = computeViewportScale(Number.NaN, Number.POSITIVE_INFINITY)
    expect(Number.isFinite(nonFiniteScale.scale)).toBe(true)
    expect(Number.isFinite(nonFiniteScale.amplitude)).toBe(true)

    const zeroProjection = projectRibbonLattice({
      width: 0,
      height: 0,
      time: 0,
      pointerX: 0,
      pointerY: 0,
      scrollY: 0,
    })
    const nanProjection = projectRibbonLattice({
      width: Number.NaN,
      height: Number.NEGATIVE_INFINITY,
      time: Number.NaN,
      pointerX: Number.POSITIVE_INFINITY,
      pointerY: Number.NaN,
      scrollY: Number.NaN,
    })

    for (const projection of [zeroProjection, nanProjection]) {
      expect(projection.nodes.length).toBeGreaterThan(0)
      expect(projection.edges.length).toBeGreaterThan(0)
      for (const node of projection.nodes) {
        expect(Number.isFinite(node.x)).toBe(true)
        expect(Number.isFinite(node.y)).toBe(true)
        expect(Number.isFinite(node.z)).toBe(true)
        expect(Number.isFinite(node.depthFactor)).toBe(true)
      }
      for (const edge of projection.edges) {
        expect(Number.isFinite(edge.avgZ)).toBe(true)
        expect(Number.isFinite(edge.depthFactor)).toBe(true)
      }
    }
  })
})

describe('GlacierMeshCanvas', () => {
  it('renders a non-interactive canvas and handles null 2d context without throwing', () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame')

    const host = mount(<GlacierMeshCanvas />)
    const canvas = host.querySelector('canvas')

    expect(canvas).not.toBeNull()
    expect(canvas?.className).toContain('glacier-mesh-canvas')
    expect(canvas?.className).toContain('pointer-events-none')
    expect(canvas?.getAttribute('aria-hidden')).toBe('true')
    expect(rafSpy).not.toHaveBeenCalled()
  })

  it('draws exactly one static frame with zero requestAnimationFrame under prefers-reduced-motion: reduce', () => {
    const mockCtx = createMockCanvasContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )
    const controller = createMockMediaQuery(true)
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => controller.mediaQuery),
    )

    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(42)

    mount(<GlacierMeshCanvas />)

    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1)
    expect(mockCtx.stroke).toHaveBeenCalled()
    expect(mockCtx.fill).toHaveBeenCalled()
    expect(mockCtx.globalAlpha).toBe(1)
    expect(rafSpy).not.toHaveBeenCalled()

    act(() => {
      window.dispatchEvent(new Event('pointermove'))
      window.dispatchEvent(new Event('scroll'))
    })

    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1)
    expect(rafSpy).not.toHaveBeenCalled()

    act(() => {
      controller.dispatchChange(false)
    })

    expect(rafSpy).toHaveBeenCalledTimes(1)

    act(() => {
      controller.dispatchChange(true)
    })

    expect(mockCtx.clearRect).toHaveBeenCalledTimes(2)
  })

  it('schedules requestAnimationFrame when motion is allowed and cancels on unmount', () => {
    const mockCtx = createMockCanvasContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )
    const controller = createMockMediaQuery(false)
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => controller.mediaQuery),
    )

    let nextFrameId = 100
    const rafSpy = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => ++nextFrameId)
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    mount(<GlacierMeshCanvas />)

    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1)
    expect(rafSpy).toHaveBeenCalledTimes(1)

    act(() => {
      root?.unmount()
    })
    root = null

    expect(cancelSpy).toHaveBeenCalledWith(101)
  })

  it('clamps devicePixelRatio to 2 and refreshes computed palette tokens when data-theme changes', async () => {
    const mockCtx = createMockCanvasContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )
    const controller = createMockMediaQuery(true)
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => controller.mediaQuery),
    )

    vi.stubGlobal('devicePixelRatio', 3)
    vi.stubGlobal('innerWidth', 800)
    vi.stubGlobal('innerHeight', 600)

    const tokenSets: Record<'light' | 'dark', Record<string, string>> = {
      light: {
        '--color-accent-primary': 'Highlight',
        '--color-accent-light': 'LinkText',
        '--color-accent-sky': 'ActiveText',
        '--color-border-ink': 'CanvasText',
      },
      dark: {
        '--color-accent-primary': 'ButtonText',
        '--color-accent-light': 'GrayText',
        '--color-accent-sky': 'Mark',
        '--color-border-ink': 'FieldText',
      },
    }

    const getComputedStyleSpy = vi.spyOn(window, 'getComputedStyle').mockImplementation(
      () =>
        ({
          getPropertyValue: (prop: string) => {
            const currentTheme =
              document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
            return tokenSets[currentTheme][prop] ?? ''
          },
        }) as CSSStyleDeclaration,
    )

    const host = mount(<GlacierMeshCanvas />)
    const canvas = host.querySelector('canvas') as HTMLCanvasElement

    expect(canvas.width).toBe(1600)
    expect(canvas.height).toBe(1200)
    expect(mockCtx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0)
    expect(getComputedStyleSpy).toHaveBeenCalledWith(document.documentElement)
    expect(mockCtx.clearRect).toHaveBeenCalledTimes(1)

    await act(async () => {
      document.documentElement.dataset.theme = 'dark'
      await Promise.resolve()
    })

    expect(getComputedStyleSpy).toHaveBeenCalledTimes(2)
    expect(mockCtx.clearRect).toHaveBeenCalledTimes(2)
  })

  it('ignores synthetic pointermove events with undefined clientX/clientY without corrupting drawing with NaN', () => {
    const mockCtx = createMockCanvasContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )
    const controller = createMockMediaQuery(false)
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => controller.mediaQuery),
    )

    let nextFrameId = 0
    const rafCallbacks: FrameRequestCallback[] = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      rafCallbacks.push(callback)
      return ++nextFrameId
    })
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => {})

    mount(<GlacierMeshCanvas />)

    const initialFirstMove = mockCtx.moveTo.mock.calls[0] as [number, number]
    mockCtx.moveTo.mockClear()
    mockCtx.lineTo.mockClear()
    mockCtx.arc.mockClear()

    act(() => {
      const validPointerEvent = new Event('pointermove')
      Object.defineProperty(validPointerEvent, 'clientX', { value: 1200 })
      Object.defineProperty(validPointerEvent, 'clientY', { value: 760 })
      window.dispatchEvent(validPointerEvent)
      window.dispatchEvent(new Event('pointermove'))
      const tick = rafCallbacks.shift()
      tick?.(performance.now() + 16)
    })

    expect(mockCtx.moveTo).toHaveBeenCalled()
    expect(mockCtx.lineTo).toHaveBeenCalled()
    expect(mockCtx.arc).toHaveBeenCalled()

    const afterFirstMove = mockCtx.moveTo.mock.calls[0] as [number, number]
    expect(afterFirstMove[0]).not.toBeCloseTo(initialFirstMove[0], 3)

    for (const [x, y] of mockCtx.moveTo.mock.calls as [number, number][]) {
      expect(Number.isFinite(x)).toBe(true)
      expect(Number.isFinite(y)).toBe(true)
    }
    for (const [x, y] of mockCtx.lineTo.mock.calls as [number, number][]) {
      expect(Number.isFinite(x)).toBe(true)
      expect(Number.isFinite(y)).toBe(true)
    }
    for (const [x, y, radius] of mockCtx.arc.mock.calls as [number, number, number][]) {
      expect(Number.isFinite(x)).toBe(true)
      expect(Number.isFinite(y)).toBe(true)
      expect(Number.isFinite(radius)).toBe(true)
    }
  })
})

describe('EditorialIllustrations and zero literal color policy', () => {
  it('renders CodeToPitchIllustration and PipelineOrbitIllustration with 2px semantic strokes and zero color literals', () => {
    const host = mount(
      <div>
        <CodeToPitchIllustration className="custom-pitch-thumb" />
        <PipelineOrbitIllustration className="custom-orbit-thumb" />
      </div>,
    )

    const thumbs = Array.from(host.querySelectorAll('.editorial-thumb'))
    expect(thumbs).toHaveLength(2)
    expect(thumbs[0]?.className).toContain('custom-pitch-thumb')
    expect(thumbs[1]?.className).toContain('custom-orbit-thumb')

    for (const thumb of thumbs) {
      expect(thumb.getAttribute('aria-hidden')).toBe('true')
      const svg = thumb.querySelector('svg')
      expect(svg).not.toBeNull()
      expect(svg?.getAttribute('stroke-width')).toBe('2')
      expect(svg?.querySelector('.svg-loop-drift')).not.toBeNull()
      expect(svg?.querySelector('.svg-loop-pulse')).not.toBeNull()
      expect(svg?.querySelector('.svg-loop-trace')).not.toBeNull()

      const markup = thumb.outerHTML
      expect(markup).toContain('var(--color-border-ink)')
      expect(markup).toContain('var(--color-accent-primary)')
      expect(markup).toContain('var(--color-accent-light)')
      expect(markup).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(markup).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
    }
  })

  it('keeps zero hardcoded color literals and zero console calls in Task 3 modules', () => {
    const files = [
      '../lib/meshGeometry.ts',
      '../components/GlacierMeshCanvas.tsx',
      '../components/EditorialIllustrations.tsx',
      '../App.tsx',
    ]

    for (const file of files) {
      const source = readSourceText(file)
      expect(source).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
      expect(source).not.toMatch(/\b(?:rgb|hsl)a?\(/i)
      expect(source).not.toMatch(/\bconsole\./)
      expect(source).not.toContain('dangerouslySetInnerHTML')
    }
  })

  it('mounts persistent GlacierMeshCanvas behind App views across navigation', () => {
    const mockCtx = createMockCanvasContext()
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
      mockCtx as unknown as CanvasRenderingContext2D,
    )
    const controller = createMockMediaQuery(true)
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => controller.mediaQuery),
    )

    const host = mount(<App />)
    const initialCanvas = host.querySelector('canvas.glacier-mesh-canvas.pointer-events-none')
    expect(initialCanvas).not.toBeNull()
    expect(host.querySelector('.app-shell-layer')).not.toBeNull()

    const enterButton = host.querySelector('.landing-logo-button') as HTMLButtonElement | null
    expect(enterButton).not.toBeNull()

    act(() => {
      enterButton?.click()
    })

    expect(host.querySelector('.portal-page')).not.toBeNull()
    const afterNavCanvas = host.querySelector('canvas.glacier-mesh-canvas.pointer-events-none')
    expect(afterNavCanvas).toBe(initialCanvas)
  })
})
