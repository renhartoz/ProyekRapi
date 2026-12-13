import { describe, expect, it } from 'vitest'
import { applyMarkdownCommand, markdownCommandFromKey } from '../lib/markdownTools'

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

  it('inserts a placeholder when there is no selection or word', () => {
    const result = applyMarkdownCommand('', 0, 0, 'bold')
    expect(result.value).toBe('**teks**')
    expect(result.value.slice(result.selectionStart, result.selectionEnd)).toBe('teks')
  })

  it('wraps the word under the caret when there is no selection', () => {
    expect(applyMarkdownCommand('abc', 1, 1, 'bold').value).toBe('**abc**')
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

describe('markdownCommandFromKey', () => {
  const base = { ctrlKey: false, metaKey: false, shiftKey: false, altKey: false }

  it('maps bold, italic, and underline', () => {
    expect(markdownCommandFromKey({ ...base, key: 'b', ctrlKey: true })).toBe('bold')
    expect(markdownCommandFromKey({ ...base, key: 'B', metaKey: true })).toBe('bold')
    expect(markdownCommandFromKey({ ...base, key: 'i', ctrlKey: true })).toBe('italic')
    expect(markdownCommandFromKey({ ...base, key: 'u', ctrlKey: true })).toBe('underline')
  })

  it('maps strikethrough and bullet variants', () => {
    expect(markdownCommandFromKey({ ...base, key: 'x', ctrlKey: true, shiftKey: true })).toBe(
      'strikethrough',
    )
    expect(markdownCommandFromKey({ ...base, key: '8', ctrlKey: true, shiftKey: true })).toBe(
      'bullet',
    )
    expect(markdownCommandFromKey({ ...base, key: '*', ctrlKey: true, shiftKey: true })).toBe(
      'bullet',
    )
    expect(markdownCommandFromKey({ ...base, key: 'l', ctrlKey: true, shiftKey: true })).toBe(
      'bullet',
    )
  })

  it('ignores alt combinations and plain keys', () => {
    expect(markdownCommandFromKey({ ...base, key: 'b', ctrlKey: true, altKey: true })).toBeNull()
    expect(markdownCommandFromKey({ ...base, key: 'b' })).toBeNull()
  })
})

describe('applyMarkdownCommand toggles existing formatting', () => {
  it('removes bold when the selection is already bold', () => {
    const value = '**bold**'
    expect(applyMarkdownCommand(value, 0, value.length, 'bold').value).toBe('bold')
  })

  it('removes italic, underline, and strikethrough wrappers', () => {
    expect(applyMarkdownCommand('*miring*', 0, 8, 'italic').value).toBe('miring')
    expect(applyMarkdownCommand('<u>garis</u>', 0, 13, 'underline').value).toBe('garis')
    expect(applyMarkdownCommand('~~coret~~', 0, 10, 'strikethrough').value).toBe('coret')
  })

  it('toggles from inside surrounding markers', () => {
    expect(applyMarkdownCommand('**bold**', 2, 6, 'bold').value).toBe('bold')
  })

  it('keeps italic when bold is removed from combined formatting', () => {
    const value = '***both***'
    expect(applyMarkdownCommand(value, 0, value.length, 'bold').value).toBe('*both*')
  })

  it('keeps bold when italic is removed from combined formatting', () => {
    const value = '***both***'
    expect(applyMarkdownCommand(value, 0, value.length, 'italic').value).toBe('**both**')
  })

  it('adds bold or italic without losing the other', () => {
    expect(applyMarkdownCommand('**bold**', 0, 8, 'italic').value).toBe('***bold***')
    expect(applyMarkdownCommand('*miring*', 0, 8, 'bold').value).toBe('***miring***')
  })
})
