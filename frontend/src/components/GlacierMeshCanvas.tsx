import { useEffect, useRef } from 'react'
import { projectRibbonLattice } from '../lib/meshGeometry'

interface MeshPalette {
  accentPrimary: string
  accentLight: string
  accentSky: string
  borderInk: string
}

function readCssToken(styles: CSSStyleDeclaration, tokenName: string): string {
  const value = styles.getPropertyValue(tokenName).trim()
  return value || 'currentColor'
}

function readMeshPalette(): MeshPalette {
  const styles = getComputedStyle(document.documentElement)
  return {
    accentPrimary: readCssToken(styles, '--color-accent-primary'),
    accentLight: readCssToken(styles, '--color-accent-light'),
    accentSky: readCssToken(styles, '--color-accent-sky'),
    borderInk: readCssToken(styles, '--color-border-ink'),
  }
}

function getReducedMotionQuery(): MediaQueryList | null {
  if (typeof window.matchMedia !== 'function') return null
  return window.matchMedia('(prefers-reduced-motion: reduce)')
}

export function GlacierMeshCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let palette = readMeshPalette()
    const motionQuery = getReducedMotionQuery()
    let prefersReducedMotion = Boolean(motionQuery?.matches)

    let width = Math.max(window.innerWidth || 1280, 1)
    let height = Math.max(window.innerHeight || 800, 1)
    let dpr = Math.min(window.devicePixelRatio || 1, 2)
    let rafId: number | null = null
    let targetPointerX = 0
    let targetPointerY = 0
    let currentPointerX = 0
    let currentPointerY = 0
    let targetScrollY = prefersReducedMotion ? 0 : window.scrollY || 0
    let currentScrollY = targetScrollY
    let startTime = performance.now()

    const updateCanvasSize = () => {
      width = Math.max(window.innerWidth || 1280, 1)
      height = Math.max(window.innerHeight || 800, 1)
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
    }

    const drawFrame = (time: number, pointerX: number, pointerY: number, scrollY: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, width, height)

      const { nodes, edges } = projectRibbonLattice({
        width,
        height,
        time,
        pointerX,
        pointerY,
        scrollY,
      })

      ctx.lineWidth = 1
      for (const edge of edges) {
        ctx.strokeStyle =
          edge.depthFactor > 0.72
            ? palette.accentPrimary
            : edge.depthFactor > 0.44
              ? palette.accentSky
              : palette.accentLight
        ctx.globalAlpha = 0.08 + edge.depthFactor * 0.24
        ctx.beginPath()
        ctx.moveTo(edge.from.x, edge.from.y)
        ctx.lineTo(edge.to.x, edge.to.y)
        ctx.stroke()
      }

      for (const node of nodes) {
        ctx.fillStyle =
          node.depthFactor > 0.75
            ? palette.accentPrimary
            : node.depthFactor > 0.45
              ? palette.accentSky
              : palette.borderInk
        ctx.globalAlpha = 0.14 + node.depthFactor * 0.36
        const radius = 1.1 + node.depthFactor * 1.4
        ctx.beginPath()
        ctx.arc(node.x, node.y, radius, 0, Math.PI * 2)
        ctx.fill()
      }

      ctx.globalAlpha = 1
    }

    const stopLoop = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId)
        rafId = null
      }
    }

    const renderStaticFrame = () => {
      drawFrame(0, 0, 0, 0)
    }

    const tick = (now: number) => {
      if (prefersReducedMotion) {
        rafId = null
        return
      }
      currentPointerX += (targetPointerX - currentPointerX) * 0.08
      currentPointerY += (targetPointerY - currentPointerY) * 0.08
      currentScrollY += (targetScrollY - currentScrollY) * 0.1
      const elapsedSeconds = (now - startTime) * 0.001
      drawFrame(elapsedSeconds, currentPointerX, currentPointerY, currentScrollY)
      rafId = window.requestAnimationFrame(tick)
    }

    const startLoop = () => {
      if (prefersReducedMotion || rafId !== null) return
      rafId = window.requestAnimationFrame(tick)
    }

    const handlePointerMove = (event: PointerEvent) => {
      if (prefersReducedMotion) return
      if (!Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return
      targetPointerX = (event.clientX / Math.max(width, 1)) * 2 - 1
      targetPointerY = (event.clientY / Math.max(height, 1)) * 2 - 1
    }

    const handleScroll = () => {
      if (prefersReducedMotion) return
      targetScrollY = window.scrollY || 0
    }

    const handleResize = () => {
      updateCanvasSize()
      if (prefersReducedMotion) {
        renderStaticFrame()
      }
    }

    const handleMotionChange = (event: MediaQueryListEvent) => {
      prefersReducedMotion = event.matches
      if (prefersReducedMotion) {
        stopLoop()
        targetPointerX = 0
        targetPointerY = 0
        currentPointerX = 0
        currentPointerY = 0
        targetScrollY = 0
        currentScrollY = 0
        renderStaticFrame()
      } else {
        targetScrollY = window.scrollY || 0
        currentScrollY = targetScrollY
        startTime = performance.now()
        startLoop()
      }
    }

    const themeObserver =
      typeof MutationObserver === 'function'
        ? new MutationObserver(() => {
            palette = readMeshPalette()
            if (prefersReducedMotion) {
              renderStaticFrame()
            }
          })
        : null

    themeObserver?.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })

    window.addEventListener('pointermove', handlePointerMove, { passive: true })
    window.addEventListener('scroll', handleScroll, { passive: true })
    window.addEventListener('resize', handleResize)
    if (motionQuery && typeof motionQuery.addEventListener === 'function') {
      motionQuery.addEventListener('change', handleMotionChange)
    }

    updateCanvasSize()
    if (prefersReducedMotion) {
      renderStaticFrame()
    } else {
      drawFrame(0, 0, 0, currentScrollY)
      startLoop()
    }

    return () => {
      stopLoop()
      window.removeEventListener('pointermove', handlePointerMove)
      window.removeEventListener('scroll', handleScroll)
      window.removeEventListener('resize', handleResize)
      if (motionQuery && typeof motionQuery.removeEventListener === 'function') {
        motionQuery.removeEventListener('change', handleMotionChange)
      }
      themeObserver?.disconnect()
    }
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="glacier-mesh-canvas pointer-events-none"
      aria-hidden="true"
    />
  )
}
