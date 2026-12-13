import { describe, expect, it } from 'vitest'
import { applyMarkdownCommand } from '../lib/markdownTools'

describe('applyMarkdownCommand', () => {
  it('wraps the selection in bold markers', () => {
    expect(applyMarkdownCommand('Halo dunia', 5, 10, 'bold')).toEqual({
      value: 'Halo **dunia**',
      selectionStart: 7,
      selectionEnd: 12,
    })
  })

  it('uses italic, underline, and strikethrough markers', () => {
    expect(applyMarkdownCommand('abc', 0, 3, 'italic').value).toBe('*abc*')
    expect(applyMarkdownCommand('abc', 0, 3, 'underline').value).toBe('<u>abc</u>')
    expect(applyMarkdownCommand('abc', 0, 3, 'strikethrough').value).toBe('~~abc~~')
  })

  it('inserts a placeholder when there is no selection', () => {
    const result = applyMarkdownCommand('abc', 1, 1, 'bold')
    expect(result.value).toBe('a**teks**bc')
    expect(result.value.slice(result.selectionStart, result.selectionEnd)).toBe('teks')
  })

  it('prefixes selected lines with a bullet', () => {
    const result = applyMarkdownCommand('satu\ndua', 0, 8, 'bullet')
    expect(result.value).toBe('- satu\n- dua')
    expect(result.selectionEnd).toBe(12)
  })

  it('does not duplicate an existing bullet', () => {
    const result = applyMarkdownCommand('- satu\ndua', 0, 10, 'bullet')
    expect(result.value).toBe('- satu\n- dua')
  })
})
