import { describe, expect, it } from 'vitest'
import { metricSourceLabel } from '../lib/projectMetrics'

describe('metricSourceLabel', () => {
  it('treats every backend assumption spelling as an assumption', () => {
    for (const source of ['assumption', 'assumptions', 'Asumsi', 'ASUMSI']) {
      expect(metricSourceLabel({ value: 1, unit: '%', source })).toBe('Asumsi')
    }
  })

  it('treats other sources as user-provided', () => {
    for (const source of ['', 'survei awal', 'laporan internal']) {
      expect(metricSourceLabel({ value: 1, unit: '%', source })).toBe('User-provided')
    }
  })
})
