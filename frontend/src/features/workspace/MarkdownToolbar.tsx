import { Bold, Italic, List, Strikethrough, Underline } from 'lucide-react'
import type { KeyboardEvent } from 'react'
import { Button } from '../../components/ui/button'
import {
  applyMarkdownCommand,
  markdownCommandFromKey,
  type MarkdownCommand,
} from '../../lib/markdownTools'

export interface MarkdownToolbarProps {
  textareaId: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

const COMMANDS: Array<{
  command: MarkdownCommand
  label: string
  icon: typeof Bold
}> = [
  { command: 'bold', label: 'Tebal', icon: Bold },
  { command: 'italic', label: 'Miring', icon: Italic },
  { command: 'underline', label: 'Garis bawah', icon: Underline },
  { command: 'strikethrough', label: 'Coret', icon: Strikethrough },
  { command: 'bullet', label: 'Daftar butir', icon: List },
]

export function handleMarkdownShortcut(
  event: KeyboardEvent<HTMLTextAreaElement>,
  value: string,
  onChange: (value: string) => void,
): void {
  const command = markdownCommandFromKey(event)
  if (!command) return
  event.preventDefault()
  const textarea = event.currentTarget
  const result = applyMarkdownCommand(
    value,
    textarea.selectionStart,
    textarea.selectionEnd,
    command,
  )
  onChange(result.value)
  requestAnimationFrame(() => {
    textarea.focus()
    textarea.setSelectionRange(result.selectionStart, result.selectionEnd)
  })
}

export function MarkdownToolbar({
  textareaId,
  value,
  onChange,
  disabled = false,
}: MarkdownToolbarProps) {
  const apply = (command: MarkdownCommand) => {
    const textarea = document.getElementById(textareaId) as HTMLTextAreaElement | null
    const start = textarea?.selectionStart ?? value.length
    const end = textarea?.selectionEnd ?? value.length
    const result = applyMarkdownCommand(value, start, end, command)
    onChange(result.value)
    requestAnimationFrame(() => {
      const next = document.getElementById(textareaId) as HTMLTextAreaElement | null
      if (!next) return
      next.focus()
      next.setSelectionRange(result.selectionStart, result.selectionEnd)
    })
  }

  return (
    <div className="markdown-toolbar flex flex-wrap items-center gap-1" role="toolbar">
      {COMMANDS.map(({ command, label, icon: Icon }) => (
        <Button
          key={command}
          className="markdown-toolbar-button"
          variant="ghost"
          size="icon"
          type="button"
          title={label}
          aria-label={label}
          disabled={disabled}
          onClick={() => apply(command)}
        >
          <Icon aria-hidden="true" />
        </Button>
      ))}
    </div>
  )
}
