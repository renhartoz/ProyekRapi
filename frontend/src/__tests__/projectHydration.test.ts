import { describe, expect, it } from 'vitest'
import { createSectionDrafts } from '../lib/projectHydration'
import type { ProjectResult } from '../types'

function resultWithSection(content: string): ProjectResult {
  return {
    outputs: {
      business_sections: [{ section_id: 'sec_1', content }],
    },
  } as unknown as ProjectResult
}

describe('createSectionDrafts', () => {
  it('turns literal backslash-n into real newlines', () => {
    const drafts = createSectionDrafts(
      resultWithSection('| Dampak | Indikator |\\n| --- | --- |\\n| Risiko | Turun |'),
    )

    expect(drafts.sec_1).toContain('\n')
    expect(drafts.sec_1).not.toContain('\\n')
  })
})
