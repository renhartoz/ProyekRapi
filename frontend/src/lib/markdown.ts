export function normalizeMarkdownNewlines(content: string): string {
  return content
    .replace(/\\r\\n/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\\t/g, '\t')
}

export function normalizeSectionDrafts(drafts: Record<string, string>): Record<string, string> {
  return Object.fromEntries(
    Object.entries(drafts).map(([sectionId, content]) => [
      sectionId,
      normalizeMarkdownNewlines(content),
    ]),
  )
}
