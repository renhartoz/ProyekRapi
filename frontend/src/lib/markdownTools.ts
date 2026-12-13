export type MarkdownCommand = 'bold' | 'italic' | 'underline' | 'strikethrough' | 'bullet'

export interface MarkdownEdit {
  value: string
  selectionStart: number
  selectionEnd: number
}

const WRAPPERS: Record<Exclude<MarkdownCommand, 'bullet'>, [string, string]> = {
  bold: ['**', '**'],
  italic: ['*', '*'],
  underline: ['<u>', '</u>'],
  strikethrough: ['~~', '~~'],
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

  const [open, close] = WRAPPERS[command]
  const selected = value.slice(start, end)
  const text = selected || PLACEHOLDER
  const nextValue = value.slice(0, start) + open + text + close + value.slice(end)
  return {
    value: nextValue,
    selectionStart: start + open.length,
    selectionEnd: start + open.length + text.length,
  }
}
