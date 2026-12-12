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

  const detailedHistory = history.filter((item) => item.hasDetail !== false)
  const exportedCount = history.filter((item) => item.status === 'Diekspor').length
  const blockedFileCount = detailedHistory.reduce(
    (total, item) => total + item.result.security_report.blocked_sensitive_files.length,
    0,
  )
  const confidenceTotal = detailedHistory.reduce(
    (total, item) => total + item.result.overall_confidence,
    0,
  )
  const averageConfidence =
    detailedHistory.length > 0
      ? Math.round((confidenceTotal / detailedHistory.length) * 10) / 10
      : null

  return {
    projectCount: history.length,
    exportedCount,
    blockedFileCount,
    averageConfidence,
  }
}
