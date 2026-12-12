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

export function metricSourceLabel(metric: ImpactMetric): string {
  return metric.source.trim().toLowerCase() === 'assumption' ? 'Asumsi' : 'User-provided'
}
