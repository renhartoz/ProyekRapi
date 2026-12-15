const MERMAID_SQUARE_LABEL_PATTERN = /(\b[A-Za-z_][\w-]*)\[([^[\]\n"]+)\]/g
const MERMAID_LABEL_QUOTE_CHARS = /[(){}]/

function quoteMermaidLabel(match: string, node: string, label: string): string {
  if (!MERMAID_LABEL_QUOTE_CHARS.test(label)) return match
  if (
    (label.startsWith('(') && label.endsWith(')')) ||
    (label.startsWith('/') && label.endsWith('/')) ||
    (label.startsWith('\\') && label.endsWith('\\'))
  ) {
    return match
  }
  return `${node}["${label}"]`
}

export function normalizeMermaidSource(source: string): string {
  return source.replace(MERMAID_SQUARE_LABEL_PATTERN, quoteMermaidLabel)
}
