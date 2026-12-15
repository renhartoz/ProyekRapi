import { describe, expect, it } from 'vitest'
import { normalizeMermaidSource } from '../lib/mermaid'

describe('normalizeMermaidSource', () => {
  it('quotes labels containing parentheses or braces', () => {
    const source = [
      'flowchart LR',
      '  Browser[Browser (React)] --> Nginx[Nginx]',
      '  Nginx --> Config[Config {mode}]',
      '  API["Already (quoted)"] --> DB',
      '  DB[(Database)] --> API',
    ].join('\n')

    expect(normalizeMermaidSource(source)).toBe(
      [
        'flowchart LR',
        '  Browser["Browser (React)"] --> Nginx[Nginx]',
        '  Nginx --> Config["Config {mode}"]',
        '  API["Already (quoted)"] --> DB',
        '  DB[(Database)] --> API',
      ].join('\n'),
    )
  })
})
