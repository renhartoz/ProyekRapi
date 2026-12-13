import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { ProjectDetail, ProjectSummary } from '../types'

const CACHE_VERSION = 1

export interface ProjectCache {
  getProjects(): Promise<ProjectSummary[]>
  putProject(summary: ProjectSummary): Promise<void>
  getDetail(projectId: string): Promise<ProjectDetail | null>
  putDetail(detail: ProjectDetail): Promise<void>
  putDrafts(
    projectId: string,
    sectionDrafts: Record<string, string>,
    readmeDraft?: string,
    version?: number,
  ): Promise<void>
  putReadme(projectId: string, readmeDraft: string, version: number): Promise<void>
  clear(): Promise<void>
}

interface CachedProjectDetail extends ProjectDetail {
  draft_version: number | null
}

interface ProjectCacheSchema extends DBSchema {
  projects: { key: string; value: ProjectSummary }
  details: { key: string; value: CachedProjectDetail }
}

const connections = new Map<string, Promise<IDBPDatabase<ProjectCacheSchema>>>()

function databaseName(userId: string): string {
  const trimmed = userId.trim()
  if (!trimmed) throw new Error('ID pengguna wajib diisi untuk membuka cache proyek.')
  return `proyekrapi-cache-${trimmed}`
}

function openCacheDatabase(userId: string): Promise<IDBPDatabase<ProjectCacheSchema>> {
  const name = databaseName(userId)
  const existing = connections.get(name)
  if (existing) return existing

  const connection = openDB<ProjectCacheSchema>(name, CACHE_VERSION, {
    upgrade(database, oldVersion) {
      if (oldVersion < 1) {
        if (!database.objectStoreNames.contains('projects')) {
          database.createObjectStore('projects', { keyPath: 'id' })
        }
        if (!database.objectStoreNames.contains('details')) {
          database.createObjectStore('details', { keyPath: 'summary.id' })
        }
      }
    },
  }).catch((error: unknown) => {
    connections.delete(name)
    throw error
  })
  connections.set(name, connection)
  return connection
}

function parseTimestamp(value: string): number {
  const time = Date.parse(value)
  return Number.isNaN(time) ? 0 : time
}

function isCurrentOrNewer(incoming: string, existing: string): boolean {
  return parseTimestamp(incoming) >= parseTimestamp(existing)
}

function hasSameDrafts(left: Record<string, string>, right: Record<string, string>): boolean {
  const keys = Object.keys(left)
  if (keys.length !== Object.keys(right).length) return false
  return keys.every((key) => right[key] === left[key])
}

function toSummary(record: ProjectSummary): ProjectSummary {
  return {
    id: record.id,
    title: record.title,
    repo_url: record.repo_url,
    template_type: record.template_type,
    status: record.status,
    updated_at: record.updated_at,
    job_id: record.job_id ?? null,
  }
}

function toDetail(record: ProjectDetail): ProjectDetail {
  return {
    summary: toSummary(record.summary),
    result: {
      job_id: record.result.job_id,
      status: record.result.status,
      overall_confidence: record.result.overall_confidence,
      autonomy_mode: record.result.autonomy_mode,
      security_report: {
        scanned_files_count: record.result.security_report.scanned_files_count,
        safe_files: [...record.result.security_report.safe_files],
        blocked_sensitive_files: [...record.result.security_report.blocked_sensitive_files],
      },
      audio_transcript: record.result.audio_transcript,
      outputs: {
        technical_readme: record.result.outputs.technical_readme,
        business_sections: record.result.outputs.business_sections.map((section) => ({
          section_id: section.section_id,
          title: section.title,
          content: section.content,
          confidence_score: section.confidence_score,
          mode: section.mode,
          review_note: section.review_note,
        })),
      },
    },
    section_drafts: { ...record.section_drafts },
    section_versions: { ...(record.section_versions ?? {}) },
    section_audits: { ...(record.section_audits ?? {}) },
    section_contexts: { ...(record.section_contexts ?? {}) },
    readme_draft: record.readme_draft,
    readme_version: record.readme_version ?? 0,
    metrics: record.metrics ? { ...record.metrics } : null,
    business_metrics: record.business_metrics
      ? {
          target_users: record.business_metrics.target_users,
          problem: record.business_metrics.problem,
          solution: record.business_metrics.solution,
          impact_metrics: record.business_metrics.impact_metrics.map((metric) => ({
            value: metric.value,
            unit: metric.unit,
            source: metric.source,
          })),
          competitors: [...record.business_metrics.competitors],
          assumptions: [...record.business_metrics.assumptions],
        }
      : null,
  }
}

function buildSummaryRecord(summary: ProjectSummary): ProjectSummary {
  return toSummary(summary)
}

function buildDetailRecord(
  detail: ProjectDetail,
  draftVersion: number | null,
): CachedProjectDetail {
  return { ...toDetail(detail), draft_version: draftVersion }
}

export function createProjectCache(userId: string): ProjectCache {
  databaseName(userId)

  return {
    async getProjects() {
      try {
        const database = await openCacheDatabase(userId)
        const records = await database.getAll('projects')
        return records
          .sort((left, right) => parseTimestamp(right.updated_at) - parseTimestamp(left.updated_at))
          .map((record) => toSummary(record))
      } catch {
        return []
      }
    },

    async putProject(summary) {
      try {
        const database = await openCacheDatabase(userId)
        const transaction = database.transaction('projects', 'readwrite')
        const store = transaction.objectStore('projects')
        const existing = await store.get(summary.id)
        if (!existing || isCurrentOrNewer(summary.updated_at, existing.updated_at)) {
          await store.put(buildSummaryRecord(summary))
        }
        await transaction.done
      } catch {
        return
      }
    },

    async getDetail(projectId) {
      try {
        const database = await openCacheDatabase(userId)
        const record = await database.get('details', projectId)
        return record ? toDetail(record) : null
      } catch {
        return null
      }
    },

    async putDetail(detail) {
      try {
        const database = await openCacheDatabase(userId)
        const transaction = database.transaction(['details', 'projects'], 'readwrite')
        const detailStore = transaction.objectStore('details')
        const existing = await detailStore.get(detail.summary.id)
        if (!existing || isCurrentOrNewer(detail.summary.updated_at, existing.summary.updated_at)) {
          const incoming = toDetail(detail)
          const draftVersion =
            existing && hasSameDrafts(existing.section_drafts, incoming.section_drafts)
              ? existing.draft_version
              : null
          await detailStore.put(buildDetailRecord(incoming, draftVersion))
          await transaction.objectStore('projects').put(buildSummaryRecord(incoming.summary))
        }
        await transaction.done
      } catch {
        return
      }
    },

    async putDrafts(projectId, sectionDrafts, readmeDraft, version) {
      try {
        const database = await openCacheDatabase(userId)
        const transaction = database.transaction('details', 'readwrite')
        const store = transaction.objectStore('details')
        const existing = await store.get(projectId)
        if (!existing) {
          await transaction.done
          return
        }
        if (
          version !== undefined &&
          existing.draft_version !== null &&
          version < existing.draft_version
        ) {
          await transaction.done
          return
        }
        const merged: ProjectDetail = {
          ...toDetail(existing),
          section_drafts: { ...existing.section_drafts, ...sectionDrafts },
          section_versions: { ...(existing.section_versions ?? {}) },
          readme_draft: readmeDraft ?? existing.readme_draft,
        }
        if (version !== undefined) {
          for (const sectionId of Object.keys(sectionDrafts)) {
            merged.section_versions[sectionId] = version
          }
        }
        await store.put(buildDetailRecord(merged, version ?? existing.draft_version))
        await transaction.done
      } catch {
        return
      }
    },

    async putReadme(projectId, readmeDraft, version) {
      try {
        const database = await openCacheDatabase(userId)
        const transaction = database.transaction('details', 'readwrite')
        const store = transaction.objectStore('details')
        const existing = await store.get(projectId)
        if (!existing) {
          await transaction.done
          return
        }
        if (version < (existing.readme_version ?? 0)) {
          await transaction.done
          return
        }
        const merged: ProjectDetail = {
          ...toDetail(existing),
          readme_draft: readmeDraft,
          readme_version: version,
        }
        await store.put(buildDetailRecord(merged, existing.draft_version))
        await transaction.done
      } catch {
        return
      }
    },

    async clear() {
      try {
        const database = await openCacheDatabase(userId)
        const transaction = database.transaction(['projects', 'details'], 'readwrite')
        await transaction.objectStore('projects').clear()
        await transaction.objectStore('details').clear()
        await transaction.done
      } catch {
        return
      }
    },
  }
}
