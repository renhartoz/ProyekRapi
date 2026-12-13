import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { describe, expect, it } from 'vitest'
import { createProjectCache } from '../lib/projectCache'
import type { ProjectDetail, ProjectSummary } from '../types'

function makeSummary(overrides: Partial<ProjectSummary> = {}): ProjectSummary {
  return {
    id: 'project-1',
    title: 'ProyekRapi AI',
    repo_url: 'https://github.com/user/repo',
    template_type: 'GEMASTIK',
    status: 'COMPLETED',
    updated_at: '2026-12-12T10:00:00Z',
    ...overrides,
  }
}

function makeDetail(
  summary: ProjectSummary = makeSummary(),
  sectionDrafts: Record<string, string> = { sec_1: 'Draf awal' },
): ProjectDetail {
  return {
    summary,
    result: {
      job_id: 'job-1',
      status: 'COMPLETED',
      overall_confidence: 90,
      autonomy_mode: 'AUTOMATE',
      security_report: {
        scanned_files_count: 2,
        safe_files: ['src/main.ts'],
        blocked_sensitive_files: ['.env'],
      },
      audio_transcript: 'Transkrip proyek.',
      outputs: {
        technical_readme: '# ProyekRapi AI',
        business_sections: [],
      },
    },
    section_drafts: sectionDrafts,
    section_versions: { sec_1: 0 },
    section_audits: {},
    section_contexts: {},
    readme_draft: '# ProyekRapi AI',
    readme_version: 0,
    metrics: { duration_ms: 9000 },
    business_metrics: null,
  }
}

describe('projectCache', () => {
  it('scopes cached projects by Clerk user', async () => {
    const alice = createProjectCache('user_alice_scope')
    const bob = createProjectCache('user_bob_scope')

    await alice.putProject(makeSummary({ id: 'project-alice', title: 'Milik Alice' }))
    await alice.putDetail(makeDetail(makeSummary({ id: 'project-alice', title: 'Milik Alice' })))

    await expect(alice.getProjects()).resolves.toHaveLength(1)
    await expect(alice.getDetail('project-alice')).resolves.toMatchObject({
      summary: { title: 'Milik Alice' },
    })
    await expect(bob.getProjects()).resolves.toEqual([])
    await expect(bob.getDetail('project-alice')).resolves.toBeNull()
  })

  it('round-trips non-null business metrics through the cache', async () => {
    const cache = createProjectCache('user_metrics_roundtrip')
    const detail = makeDetail(makeSummary({ id: 'project-metrics' }))
    detail.business_metrics = {
      target_users: 'UMKM kuliner',
      problem: 'Stok masih manual.',
      solution: 'Aplikasi inventaris.',
      impact_metrics: [{ value: 25, unit: '%', source: 'asumsi' }],
      competitors: ['Stokku'],
      assumptions: ['Biaya server belum divalidasi.'],
    }

    await cache.putDetail(detail)

    await expect(cache.getDetail('project-metrics')).resolves.toMatchObject({
      business_metrics: {
        target_users: 'UMKM kuliner',
        impact_metrics: [{ value: 25, unit: '%', source: 'asumsi' }],
        assumptions: ['Biaya server belum divalidasi.'],
      },
    })
  })

  it('keeps the newest summary and detail by updated_at', async () => {
    const cache = createProjectCache('user_merge_newer')
    const older = makeSummary({ id: 'project-merge', title: 'Versi lama' })
    const newer = makeSummary({
      id: 'project-merge',
      title: 'Versi baru',
      updated_at: '2026-12-12T12:00:00Z',
    })

    await cache.putProject(older)
    await cache.putProject(newer)
    await expect(cache.getProjects()).resolves.toMatchObject([{ title: 'Versi baru' }])

    await cache.putProject(older)
    await expect(cache.getProjects()).resolves.toMatchObject([{ title: 'Versi baru' }])

    await cache.putDetail(makeDetail(older))
    await cache.putDetail(makeDetail(newer))
    await expect(cache.getDetail('project-merge')).resolves.toMatchObject({
      summary: { title: 'Versi baru' },
    })

    await cache.putDetail(makeDetail(older))
    await expect(cache.getDetail('project-merge')).resolves.toMatchObject({
      summary: { title: 'Versi baru' },
    })
  })

  it('lists projects newest first', async () => {
    const cache = createProjectCache('user_sort_projects')

    await cache.putProject(makeSummary({ id: 'older', updated_at: '2026-12-10T10:00:00Z' }))
    await cache.putProject(makeSummary({ id: 'newer', updated_at: '2026-12-12T10:00:00Z' }))

    const projects = await cache.getProjects()
    expect(projects.map((project) => project.id)).toEqual(['newer', 'older'])
  })

  it('merges drafts into the cached detail and ignores stale versions', async () => {
    const cache = createProjectCache('user_put_drafts')
    const summary = makeSummary({ id: 'project-drafts' })
    await cache.putDetail(makeDetail(summary))

    await cache.putDrafts('project-drafts', { sec_1: 'Draf v3', sec_2: 'Bagian baru' }, '# Baru', 3)
    await expect(cache.getDetail('project-drafts')).resolves.toMatchObject({
      section_drafts: { sec_1: 'Draf v3', sec_2: 'Bagian baru' },
      section_versions: { sec_1: 3, sec_2: 3 },
      readme_draft: '# Baru',
    })

    await cache.putDrafts('project-drafts', { sec_1: 'Draf usang' }, '# Usang', 2)
    await expect(cache.getDetail('project-drafts')).resolves.toMatchObject({
      section_drafts: { sec_1: 'Draf v3', sec_2: 'Bagian baru' },
      section_versions: { sec_1: 3, sec_2: 3 },
      readme_draft: '# Baru',
    })
  })

  it('persists README content with its version and ignores stale versions', async () => {
    const cache = createProjectCache('user_put_readme')
    const summary = makeSummary({ id: 'project-readme-cache' })
    await cache.putDetail(makeDetail(summary))

    await cache.putReadme('project-readme-cache', '# README v2', 2)
    await expect(cache.getDetail('project-readme-cache')).resolves.toMatchObject({
      readme_draft: '# README v2',
      readme_version: 2,
    })

    await cache.putReadme('project-readme-cache', '# README v1', 1)
    await expect(cache.getDetail('project-readme-cache')).resolves.toMatchObject({
      readme_draft: '# README v2',
      readme_version: 2,
    })
  })

  it('ignores drafts for a project without a cached detail', async () => {
    const cache = createProjectCache('user_put_drafts_missing')

    await cache.putDrafts('project-missing', { sec_1: 'Draf' }, '# README', 1)

    await expect(cache.getDetail('project-missing')).resolves.toBeNull()
  })

  it('preserves draft_version only when a refreshed detail matches cached drafts', async () => {
    const cache = createProjectCache('user_draft_version')
    const summary = makeSummary({ id: 'project-version' })

    await cache.putDetail(makeDetail(summary))
    await cache.putDrafts('project-version', { sec_1: 'Draf v3' }, undefined, 3)

    await cache.putDetail(makeDetail(summary, { sec_1: 'Draf v3' }))
    await cache.putDrafts('project-version', { sec_1: 'Draf v2' }, undefined, 2)
    await expect(cache.getDetail('project-version')).resolves.toMatchObject({
      section_drafts: { sec_1: 'Draf v3' },
    })

    await cache.putDetail(makeDetail(summary, { sec_1: 'Versi server lain' }))
    await cache.putDrafts('project-version', { sec_1: 'Draf v2' }, undefined, 2)
    await expect(cache.getDetail('project-version')).resolves.toMatchObject({
      section_drafts: { sec_1: 'Draf v2' },
    })
  })

  it('clears all cached projects and details for a user', async () => {
    const cache = createProjectCache('user_clear_cache')
    const summary = makeSummary({ id: 'project-clear' })

    await cache.putDetail(makeDetail(summary))
    await cache.putProject(summary)
    await cache.clear()

    await expect(cache.getProjects()).resolves.toEqual([])
    await expect(cache.getDetail('project-clear')).resolves.toBeNull()
  })

  it('never persists audio blobs or files', async () => {
    const cache = createProjectCache('user_audio_cache')
    const summary = makeSummary({ id: 'project-audio' })
    const detailWithAudio = {
      ...makeDetail(summary),
      audioFile: new File(['audio-bytes'], 'memo-suara.wav', { type: 'audio/wav' }),
    } as unknown as ProjectDetail

    await cache.putDetail(detailWithAudio)

    const database = await openDB('proyekrapi-cache-user_audio_cache')
    const record = await database.get('details', 'project-audio')
    database.close()

    expect(record).not.toHaveProperty('audioFile')
    expect(JSON.stringify(record)).not.toContain('audio-bytes')
  })
})
