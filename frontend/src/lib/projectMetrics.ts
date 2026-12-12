import type { ImpactMetric, ProjectMetrics } from '../types'

export function createEmptyMetrics(): ProjectMetrics {
  return {
    target_users: '',
    problem: '',
    solution: '',
    impact_metrics: [],
    competitors: [],
    assumptions: [],
  }
}

const ASSUMPTION_SOURCES = new Set(['assumption', 'assumptions', 'asumsi'])

export function metricSourceLabel(metric: ImpactMetric): string {
  return ASSUMPTION_SOURCES.has(metric.source.trim().toLowerCase()) ? 'Asumsi' : 'User-provided'
}
