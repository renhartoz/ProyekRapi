import type {
  HistoryItem,
  HistoryItemOrigin,
  JobStatus,
  ProjectDetail,
  ProjectResult,
  ProjectSummary,
} from '../types'
import { normalizeSectionDrafts } from './markdown'
import { isSectionNeedsInputResolved } from './projectHelpers'

export function createSectionDrafts(result: ProjectResult): Record<string, string> {
  return normalizeSectionDrafts(
    Object.fromEntries(
      result.outputs.business_sections.map((section) => [section.section_id, section.content]),
    ),
  )
}

export function createClarificationDrafts(result: ProjectResult): Record<string, string> {
  return Object.fromEntries(
    result.outputs.business_sections
      .filter((section) => section.mode === 'NEEDS_INPUT')
      .map((section) => [section.section_id, '']),
  )
}

export function computeHistoryStatus(
  result: ProjectResult,
  sectionDrafts: Record<string, string>,
  isExported = false,
): string {
  if (isExported) return 'Diekspor'

  const hasPendingNeedsInput = result.outputs.business_sections.some(
    (section) =>
      !isSectionNeedsInputResolved(section, sectionDrafts[section.section_id] ?? section.content),
  )
  if (hasPendingNeedsInput) return 'Menunggu klarifikasi'

  const hasAugment = result.outputs.business_sections.some((section) => section.mode === 'AUGMENT')
  return hasAugment ? 'Siap ditinjau' : 'Terverifikasi'
}

function statusLabelForJob(status: JobStatus): string {
  if (status === 'COMPLETED') return 'Terverifikasi'
  if (status === 'FAILED') return 'Gagal diproses'
  if (status === 'RUNNING') return 'Sedang diproses'
  return 'Menunggu antrean'
}

export function formatHistoryTimestamp(value: string): string {
  const time = Date.parse(value)
  if (Number.isNaN(time)) return value
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(time)
}

function createPlaceholderResult(summary: ProjectSummary): ProjectResult {
  return {
    job_id: `pending-${summary.id}`,
    status: summary.status,
    overall_confidence: 0,
    autonomy_mode: 'AUTOMATE',
    security_report: {
      scanned_files_count: 0,
      safe_files: [],
      blocked_sensitive_files: [],
    },
    audio_transcript: '',
    outputs: {
      technical_readme: '',
      business_sections: [],
    },
  }
}

export interface BuildHistoryItemOptions {
  id?: string
  origin?: HistoryItemOrigin
}

export function buildHistoryItem(
  summary: ProjectSummary,
  detail: ProjectDetail | null,
  options: BuildHistoryItemOptions = {},
): HistoryItem {
  const origin = options.origin ?? 'server'
  const sectionDrafts = detail ? normalizeSectionDrafts(detail.section_drafts) : undefined
  const status = detail
    ? computeHistoryStatus(detail.result, sectionDrafts ?? {})
    : statusLabelForJob(summary.status)

  return {
    id: options.id ?? summary.id,
    projectId: summary.id,
    jobId: summary.job_id ?? null,
    jobStatus: summary.status,
    origin,
    hasDetail: Boolean(detail),
    projectTitle: summary.title || summary.repo_url || 'Proyek tanpa judul',
    repoUrl: summary.repo_url,
    templateType: summary.template_type,
    status,
    updatedAt: formatHistoryTimestamp(summary.updated_at),
    result: detail ? detail.result : createPlaceholderResult(summary),
    downloadUrls: null,
    sectionDrafts,
    sectionVersions: detail ? { ...detail.section_versions } : undefined,
    sectionAudits: detail ? { ...detail.section_audits } : undefined,
    sectionContexts: detail ? { ...detail.section_contexts } : undefined,
    readmeDraft: detail?.readme_draft,
    readmeVersion: detail?.readme_version,
    textNotes: '',
    allowedFolders: '',
    audioFile: null,
    businessMetrics: detail?.business_metrics ?? null,
  }
}

export function mergeServerHistory(
  current: HistoryItem[],
  serverItems: HistoryItem[],
  options: { keepCachedPage?: boolean } = {},
): HistoryItem[] {
  const serverKeys = new Set(serverItems.map((item) => item.projectId ?? item.id))
  const localOnly = current.filter(
    (item) => (item.origin ?? 'local') === 'local' && !serverKeys.has(item.projectId ?? item.id),
  )
  if (!options.keepCachedPage) return [...serverItems, ...localOnly]

  const seen = new Set([...serverItems, ...localOnly].map((item) => item.projectId ?? item.id))
  const cachedPage = current.filter((item) => {
    const key = item.projectId ?? item.id
    if ((item.origin ?? 'server') !== 'server' || seen.has(key)) return false
    seen.add(key)
    return true
  })
  return [...serverItems, ...cachedPage, ...localOnly]
}
