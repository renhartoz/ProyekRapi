export type MarkdownCommand = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'bullet'

export interface MarkdownEdit {
  value: string
  selectionStart: number
  selectionEnd: number
}

type WrapperStyle = Exclude<MarkdownCommand, 'bullet'>

interface WrapperDefinition {
  style: WrapperStyle
  open: string
  close: string
}

const WRAPPER_DEFINITIONS: WrapperDefinition[] = [
  { style: 'bold', open: '**', close: '**' },
  { style: 'italic', open: '*', close: '*' },
  { style: 'underline', open: '<u>', close: '</u>' },
  { style: 'strikethrough', open: '~~', close: '~~' },
]

interface ParsedWrapper {
  content: string
  styles: WrapperStyle[]
}

function wordBounds(value: string, start: number, end: number): [number, number] {
  if (start !== end) return [start, end]
  let left = start
  let right = end
  while (left > 0 && !/\s/.test(value[left - 1])) left -= 1
  while (right < value.length && !/\s/.test(value[right])) right += 1
  return [left, right]
}

function expandSurroundingWrapper(value: string, start: number, end: number): [number, number] {
  const candidates = [
    { open: '***', close: '***' },
    ...WRAPPER_DEFINITIONS.map(({ open, close }) => ({ open, close })),
  ]
  for (const { open, close } of candidates) {
    if (
      start >= open.length &&
      value.slice(start - open.length, start) === open &&
      value.slice(end, end + close.length) === close
    ) {
      return [start - open.length, end + close.length]
    }
  }
  return [start, end]
}

function parseWrapper(text: string): ParsedWrapper {
  if (text.startsWith('***') && text.endsWith('***') && text.length >= 6) {
    return { content: text.slice(3, -3), styles: ['bold', 'italic'] }
  }
  if (text.startsWith('**') && text.endsWith('**') && text.length >= 4) {
    return { content: text.slice(2, -2), styles: ['bold'] }
  }
  if (text.startsWith('*') && text.endsWith('*') && text.length >= 2) {
    return { content: text.slice(1, -1), styles: ['italic'] }
  }
  if (text.startsWith('~~') && text.endsWith('~~') && text.length >= 4) {
    return { content: text.slice(2, -2), styles: ['strikethrough'] }
  }
  if (text.startsWith('<u>') && text.endsWith('</u>') && text.length >= 7) {
    return { content: text.slice(3, -4), styles: ['underline'] }
  }
  return { content: text, styles: [] }
}

function buildWrapped(
  content: string,
  styles: WrapperStyle[],
): { text: string; prefixLength: number } {
  const active = new Set(styles)
  let text = content
  let prefixLength = 0
  if (active.has('italic')) {
    text = `*${text}*`
    prefixLength += 1
  }
  if (active.has('bold')) {
    text = `**${text}**`
    prefixLength += 2
  }
  if (active.has('strikethrough')) {
    text = `~~${text}~~`
    prefixLength += 2
  }
  if (active.has('underline')) {
    text = `<u>${text}</u>`
    prefixLength += 3
  }
  return { text, prefixLength }
}

export interface MarkdownShortcutEvent {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  shiftKey: boolean
  altKey: boolean
}

const PLACEHOLDER = 'teks'

export function markdownCommandFromKey(event: MarkdownShortcutEvent): MarkdownCommand | null {
  if (event.altKey || (!event.ctrlKey && !event.metaKey)) return null
  const key = event.key.toLowerCase()
  if (!event.shiftKey) {
    if (key === 'b') return 'bold'
    if (key === 'i') return 'italic'
    if (key === 'u') return 'underline'
    return null
  }
  if (key === 'x') return 'strikethrough'
  if (key === '8' || key === '*' || key === 'l') return 'bullet'
  return null
}

export function applyMarkdownCommand(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  command: MarkdownCommand,
): MarkdownEdit {
  const start = Math.max(0, Math.min(selectionStart, value.length))
  const end = Math.max(start, Math.min(selectionEnd, value.length))

  if (command === 'bullet') {
    const lineStart = value.lastIndexOf('\n', start - 1) + 1
    const selected = value.slice(lineStart, end)
    const lines = selected.split('\n')
    const prefixed = lines.map((line) => (line.startsWith('- ') ? line : `- ${line}`)).join('\n')
    const nextValue = value.slice(0, lineStart) + prefixed + value.slice(end)
    const added = prefixed.length - selected.length
    return {
      value: nextValue,
      selectionStart: start + (lines[0]?.startsWith('- ') ? 0 : 2),
      selectionEnd: end + added,
    }
  }

  const [wordStart, wordEnd] = wordBounds(value, start, end)
  const [expandedStart, expandedEnd] = expandSurroundingWrapper(value, wordStart, wordEnd)
  const selected = value.slice(expandedStart, expandedEnd)
  const parsed = selected ? parseWrapper(selected) : { content: '', styles: [] }

  if (!parsed.content) {
    const built = buildWrapped(PLACEHOLDER, [command])
    const nextValue = value.slice(0, expandedStart) + built.text + value.slice(expandedEnd)
    return {
      value: nextValue,
      selectionStart: expandedStart + built.prefixLength,
      selectionEnd: expandedStart + built.prefixLength + PLACEHOLDER.length,
    }
  }

  const styles = parsed.styles.includes(command)
    ? parsed.styles.filter((style) => style !== command)
    : [...parsed.styles, command]
  const built = buildWrapped(parsed.content, styles)
  const nextValue = value.slice(0, expandedStart) + built.text + value.slice(expandedEnd)
  return {
    value: nextValue,
    selectionStart: expandedStart + built.prefixLength,
    selectionEnd: expandedStart + built.prefixLength + parsed.content.length,
  }
}
