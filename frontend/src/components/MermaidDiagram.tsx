import { useEffect, useId, useRef, useState } from 'react'
import { normalizeMermaidSource } from '../lib/mermaid'

export interface MermaidDiagramProps {
  source: string
}

export function MermaidDiagram({ source }: MermaidDiagramProps) {
  const reactId = useId()
  const containerRef = useRef<HTMLDivElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const elementId = `mermaid-${reactId.replace(/[^a-zA-Z0-9_-]/g, '')}`
    void import('mermaid')
      .then(async ({ default: mermaid }) => {
        mermaid.initialize({
          startOnLoad: false,
          securityLevel: 'strict',
          theme: 'neutral',
        })
        const { svg } = await mermaid.render(elementId, normalizeMermaidSource(source))
        if (cancelled) return
        const parsed = new DOMParser().parseFromString(svg, 'image/svg+xml')
        const root = parsed.documentElement
        root.querySelectorAll('script').forEach((node) => node.remove())
        containerRef.current?.replaceChildren(document.importNode(root, true))
      })
      .catch(() => {
        if (!cancelled) setFailed(true)
      })
    return () => {
      cancelled = true
    }
  }, [reactId, source])

  if (failed) {
    return (
      <figure className="mermaid-fallback my-3 overflow-x-auto rounded-md border border-border bg-muted/40 p-3">
        <pre className="text-xs leading-relaxed">
          <code>{source}</code>
        </pre>
        <figcaption className="mt-2 text-xs text-muted-foreground">
          Diagram tidak dapat dirender. Periksa sintaks Mermaid.
        </figcaption>
      </figure>
    )
  }

  return (
    <figure className="mermaid-figure my-3 overflow-x-auto rounded-md border border-border bg-background p-3">
      <div ref={containerRef} role="img" aria-label="Diagram Mermaid" />
    </figure>
  )
}
