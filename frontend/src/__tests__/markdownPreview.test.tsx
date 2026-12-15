// @vitest-environment jsdom
import { act, type ReactElement } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MarkdownPreview } from '../components/MarkdownPreview'
import { DocumentEditor } from '../features/workspace/DocumentEditor'
import type { BusinessSection } from '../types'

const mermaidMock = vi.hoisted(() => ({
  render: vi.fn(),
}))

vi.mock('mermaid', () => ({
  default: {
    initialize: vi.fn(),
    render: mermaidMock.render,
  },
}))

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

async function settle(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

function clickButton(host: HTMLElement, text: string): void {
  const button = Array.from(host.querySelectorAll('button')).find((candidate) =>
    candidate.textContent?.includes(text),
  )
  if (!button) throw new Error(`Button not found: ${text}`)
  act(() => {
    button.click()
  })
}

const section: BusinessSection = {
  section_id: 'sec_1',
  title: 'Bab 1: Ringkasan',
  content: '| Komponen | Peran |\n| --- | --- |\n| FastAPI | API |',
  confidence_score: 95,
  mode: 'AUTOMATE',
  review_note: null,
}

beforeEach(() => {
  mermaidMock.render.mockReset()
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
})

describe('MarkdownPreview', () => {
  it('renders GFM tables', () => {
    const host = mount(
      <MarkdownPreview content={'| Komponen | Peran |\n| --- | --- |\n| FastAPI | API |'} />,
    )

    expect(host.querySelector('table')).not.toBeNull()
    expect(host.textContent).toContain('FastAPI')
    expect(host.textContent).toContain('API')
  })

  it('renders GFM tables when newlines were escaped as literal backslash-n', () => {
    const host = mount(
      <MarkdownPreview content={'| Komponen | Peran |\\n| --- | --- |\\n| FastAPI | API |'} />,
    )

    expect(host.querySelector('table')).not.toBeNull()
    expect(host.textContent).toContain('FastAPI')
  })

  it('only renders safe links as anchors', () => {
    const host = mount(
      <MarkdownPreview content={'[aman](https://example.com) [buruk](javascript:alert(1))'} />,
    )

    const anchors = Array.from(host.querySelectorAll('a'))
    expect(anchors).toHaveLength(1)
    expect(anchors[0].getAttribute('href')).toBe('https://example.com')
    expect(host.textContent).toContain('buruk')
  })

  it('renders relative and protocol-relative links as text', () => {
    const host = mount(<MarkdownPreview content={'[relatif](/docs) [host](//evil.example/path)'} />)

    expect(host.querySelectorAll('a')).toHaveLength(0)
    expect(host.textContent).toContain('relatif')
    expect(host.textContent).toContain('host')
  })

  it('does not render raw HTML from the document', () => {
    const host = mount(
      <MarkdownPreview content={'<script>alert(1)</script><img src=x onerror=alert(1)>'} />,
    )

    expect(host.querySelector('script')).toBeNull()
    expect(host.querySelector('img')).toBeNull()
  })

  it('renders a single newline as a line break', () => {
    const host = mount(<MarkdownPreview content={'Baris satu\nBaris dua'} />)

    expect(host.querySelector('br')).not.toBeNull()
    expect(host.textContent).toContain('Baris satu')
    expect(host.textContent).toContain('Baris dua')
  })

  it('renders underline HTML while stripping unsafe HTML', () => {
    const host = mount(<MarkdownPreview content={'<u>bergaris</u><script>alert(1)</script>'} />)

    expect(host.querySelector('u')?.textContent).toBe('bergaris')
    expect(host.querySelector('script')).toBeNull()
  })

  it('falls back to the source when Mermaid cannot render', async () => {
    mermaidMock.render.mockRejectedValueOnce(new Error('bad diagram'))
    const host = mount(<MarkdownPreview content={'```mermaid\nflowchart LR\n  A --> B\n```'} />)

    await settle()

    expect(host.textContent).toContain('Diagram tidak dapat dirender')
    expect(host.querySelector('pre')?.textContent).toContain('flowchart LR')
  })

  it('renders a Mermaid SVG when rendering succeeds', async () => {
    mermaidMock.render.mockResolvedValueOnce({
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><g id="diagram"></g></svg>',
    })
    const host = mount(<MarkdownPreview content={'```mermaid\nflowchart LR\n  A --> B\n```'} />)

    await settle()

    expect(host.querySelector('figure svg')).not.toBeNull()
  })

  it('normalizes labels with parentheses before rendering Mermaid', async () => {
    mermaidMock.render.mockResolvedValueOnce({
      svg: '<svg xmlns="http://www.w3.org/2000/svg"><g id="diagram"></g></svg>',
    })
    mount(
      <MarkdownPreview
        content={'```mermaid\nflowchart LR\n  Browser[Browser (React)] --> API[FastAPI]\n```'}
      />,
    )

    await settle()

    expect(mermaidMock.render.mock.calls[0]?.[1]).toBe(
      'flowchart LR\n  Browser["Browser (React)"] --> API[FastAPI]',
    )
  })
})

describe('DocumentEditor preview toggle', () => {
  const props = {
    sections: [section],
    activeTab: 'business' as const,
    activeSection: 'sec_1',
    sectionDrafts: {},
    clarificationDrafts: {},
    readmeDraft: '# README',
    isExporting: false,
    isSubmittingClarification: false,
    isMockApi: false,
    isAuditing: false,
    isRewriting: false,
    sectionAudits: {},
    sectionContexts: {},
    onTabChange: () => {},
    onSectionSelect: () => {},
    onSectionDraftChange: () => {},
    onClarificationDraftChange: () => {},
    onReadmeChange: () => {},
    onAuditSection: () => {},
    onQuickFix: () => {},
    onSectionContextChange: () => {},
    onRewriteSection: () => {},
  }

  it('switches between editing and previewing the active section', () => {
    const host = mount(<DocumentEditor {...props} />)

    expect(host.querySelector('textarea.normal-editor')).not.toBeNull()
    clickButton(host, 'Pratinjau')
    expect(host.querySelector('table')).not.toBeNull()
    expect(host.querySelector('textarea.normal-editor')).toBeNull()
    clickButton(host, 'Sunting')
    expect(host.querySelector('textarea.normal-editor')).not.toBeNull()
  })

  it('applies Ctrl+B to the selected text', () => {
    const onSectionDraftChange = vi.fn()
    const host = mount(
      <DocumentEditor
        {...props}
        sections={[{ ...section, content: 'Halo dunia', mode: 'AUTOMATE' }]}
        sectionDrafts={{ sec_1: 'Halo dunia' }}
        onSectionDraftChange={onSectionDraftChange}
      />,
    )
    const textarea = host.querySelector('textarea.normal-editor') as HTMLTextAreaElement
    textarea.setSelectionRange(5, 10)

    act(() => {
      textarea.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'b', ctrlKey: true, bubbles: true }),
      )
    })

    expect(onSectionDraftChange).toHaveBeenCalledWith('sec_1', 'Halo **dunia**')
  })
})
