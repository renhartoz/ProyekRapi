import { isValidElement, type ReactNode } from 'react'
import Markdown, { type Components } from 'react-markdown'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import remarkBreaks from 'remark-breaks'
import remarkGfm from 'remark-gfm'
import { normalizeMarkdownNewlines } from '../lib/markdown'
import { MermaidDiagram } from './MermaidDiagram'

export interface MarkdownPreviewProps {
  content: string
  className?: string
}

const ABSOLUTE_URL_PATTERN = /^(?:https?:\/\/|mailto:)/i
const SANITIZE_SCHEMA = {
  ...defaultSchema,
  tagNames: [...(defaultSchema.tagNames ?? []), 'u'],
}

function safeHref(href: string | undefined): string | null {
  const value = href?.trim()
  if (!value || !ABSOLUTE_URL_PATTERN.test(value)) return null
  try {
    const parsed = new URL(value)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return value
    if (parsed.protocol === 'mailto:') return value
  } catch {
    return null
  }
  return null
}

function safeImageSource(src: string | undefined): string | null {
  if (!src) return null
  try {
    return new URL(src).protocol === 'https:' ? src : null
  } catch {
    return null
  }
}

function mermaidSource(children: ReactNode): string | null {
  const child = Array.isArray(children) ? children[0] : children
  if (!isValidElement<{ className?: string; children?: ReactNode }>(child)) return null
  const classes = (child.props.className ?? '').split(/\s+/)
  if (!classes.includes('language-mermaid')) return null
  return String(child.props.children ?? '').replace(/\n$/, '')
}

const components: Components = {
  h1: ({ children }) => (
    <h1 className="mb-3 mt-5 text-xl font-semibold tracking-tight first:mt-0">{children}</h1>
  ),
  h2: ({ children }) => (
    <h2 className="mb-2 mt-5 text-lg font-semibold tracking-tight first:mt-0">{children}</h2>
  ),
  h3: ({ children }) => (
    <h3 className="mb-2 mt-4 text-base font-semibold tracking-tight">{children}</h3>
  ),
  p: ({ children }) => <p className="my-2 leading-relaxed">{children}</p>,
  ul: ({ children }) => <ul className="my-2 list-disc space-y-1 pl-5">{children}</ul>,
  ol: ({ children }) => <ol className="my-2 list-decimal space-y-1 pl-5">{children}</ol>,
  li: ({ children }) => <li className="leading-relaxed">{children}</li>,
  blockquote: ({ children }) => (
    <blockquote className="my-3 border-l-2 border-primary/40 pl-3 text-muted-foreground">
      {children}
    </blockquote>
  ),
  code: ({ className, children }) => (
    <code
      className={
        className
          ? `${className} break-words font-mono text-xs`
          : 'break-words rounded-sm bg-muted px-1 py-0.5 font-mono text-[0.85em]'
      }
    >
      {children}
    </code>
  ),
  pre: ({ children }) => {
    const source = mermaidSource(children)
    if (source !== null) return <MermaidDiagram key={source} source={source} />
    return (
      <pre className="my-3 max-w-full overflow-x-auto rounded-md border border-border bg-muted/40 p-3 text-xs leading-relaxed">
        {children}
      </pre>
    )
  },
  table: ({ children }) => (
    <div className="my-3 max-w-full overflow-x-auto rounded-md border border-border">
      <table className="w-full border-collapse text-sm">{children}</table>
    </div>
  ),
  thead: ({ children }) => <thead className="bg-muted/60">{children}</thead>,
  th: ({ children }) => (
    <th className="border-b border-border px-3 py-2 text-left font-semibold">{children}</th>
  ),
  td: ({ children }) => <td className="border-b border-border px-3 py-2 align-top">{children}</td>,
  a: ({ href, children }) => {
    const safe = safeHref(href)
    if (!safe) return <span>{children}</span>
    return (
      <a
        className="text-primary underline underline-offset-2"
        href={safe}
        target="_blank"
        rel="noreferrer noopener"
      >
        {children}
      </a>
    )
  },
  img: ({ src, alt }) => {
    const safe = safeImageSource(src)
    if (!safe) return <span>{alt ?? ''}</span>
    return (
      <img
        className="my-3 max-w-full rounded-md border border-border"
        src={safe}
        alt={alt ?? ''}
        loading="lazy"
      />
    )
  },
  hr: () => <hr className="my-4 border-border" />,
}

export function MarkdownPreview({ content, className }: MarkdownPreviewProps) {
  return (
    <div
      className={['min-w-0 max-w-full break-words text-sm text-foreground', className]
        .filter(Boolean)
        .join(' ')}
    >
      <Markdown
        remarkPlugins={[remarkGfm, remarkBreaks]}
        rehypePlugins={[rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA]]}
        components={components}
      >
        {normalizeMarkdownNewlines(content)}
      </Markdown>
    </div>
  )
}
