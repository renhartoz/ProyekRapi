import type { HistoryItem } from '../types'

export interface DashboardMetrics {
  projectCount: number
  exportedCount: number
  blockedFileCount: number
  averageConfidence: number | null
}

export function deriveDashboardMetrics(history: HistoryItem[]): DashboardMetrics {
  if (history.length === 0) {
    return {
      projectCount: 0,
      exportedCount: 0,
      blockedFileCount: 0,
      averageConfidence: null,
    }
  }

  const exportedCount = history.filter((item) => item.status === 'Diekspor').length
  const blockedFileCount = history.reduce(
    (total, item) => total + item.result.security_report.blocked_sensitive_files.length,
    0,
  )
  const confidenceTotal = history.reduce((total, item) => total + item.result.overall_confidence, 0)
  const averageConfidence = Math.round((confidenceTotal / history.length) * 10) / 10

  return {
    projectCount: history.length,
    exportedCount,
    blockedFileCount,
    averageConfidence,
  }
}
