import { normalizeExportResult, normalizeProjectResult } from '../lib/projectHelpers'
import mockResult from '../mocks/projectResult'
import type {
  BillingInvoice,
  BillingPlan,
  BillingPlanId,
  BillingPlansResult,
  BillingStatus,
  CheckoutResult,
  CreateProjectInput,
  CreateProjectResult,
  DownloadUrls,
  ExportProjectInput,
  ExportProjectResult,
  GenerateProjectInput,
  ImpactMetric,
  JobStatus,
  JobStatusResponse,
  JobStep,
  ProjectDetail,
  ProjectListResponse,
  ProjectMetrics,
  ProjectResult,
  ProjectSummary,
  ReadmeDraftResult,
  SectionAudit,
  SectionDraftResult,
  TemplateType,
} from '../types'

const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1').replace(
  /\/+$/,
  '',
)

export const isMockApi = import.meta.env.VITE_API_MODE === 'mock'

export type AuthTokenProvider = () => Promise<string | null>
export type UnauthorizedHandler = () => void

let tokenProvider: AuthTokenProvider | null = null
let unauthorizedHandler: UnauthorizedHandler = () => {}

export function configureAuth(config: {
  getToken: AuthTokenProvider
  onUnauthorized: UnauthorizedHandler
}): void {
  tokenProvider = config.getToken
  unauthorizedHandler = config.onUnauthorized
}

function applyAuthorization(
  headers: HeadersInit | undefined,
  token: string,
): Record<string, string> {
  const merged: Record<string, string> = {}
  if (headers instanceof Headers) {
    headers.forEach((value, key) => {
      merged[key] = value
    })
  } else if (Array.isArray(headers)) {
    for (const [key, value] of headers) {
      merged[key] = value
    }
  } else if (headers) {
    Object.assign(merged, headers)
  }
  merged.Authorization = `Bearer ${token}`
  return merged
}

export class ApiClientError extends Error {
  readonly status: number
  readonly errorCode?: string

  constructor(message: string, status: number, errorCode?: string) {
    super(message)
    this.name = 'ApiClientError'
    this.status = status
    this.errorCode = errorCode
  }
}

async function request(path: string, options: RequestInit): Promise<unknown> {
  let response: Response
  try {
    const token = tokenProvider ? await tokenProvider() : null
    const init: RequestInit = token
      ? { ...options, headers: applyAuthorization(options.headers, token) }
      : options
    response = await fetch(`${apiBaseUrl}${path}`, init)
  } catch {
    throw new ApiClientError(
      `Backend tidak dapat dihubungi di ${apiBaseUrl}. Periksa server dan konfigurasi CORS.`,
      0,
    )
  }

  if (response.status === 401) {
    unauthorizedHandler()
  }

  const body = await response.text()
  let result: unknown

  try {
    result = JSON.parse(body)
  } catch {
    if (response.status === 413) {
      throw new ApiClientError(
        'Ukuran berkas atau payload melebihi batas server. Gunakan berkas audio yang lebih kecil.',
        413,
        'PAYLOAD_TOO_LARGE',
      )
    }
    if (response.status === 504) {
      throw new ApiClientError(
        'Waktu proses server habis (timeout). Coba lagi atau batasi folder repositori yang dipindai.',
        504,
        'GATEWAY_TIMEOUT',
      )
    }
    throw new ApiClientError('Backend mengembalikan respons yang tidak valid.', response.status)
  }

  if (!response.ok) {
    const errorCode =
      typeof result === 'object' &&
      result !== null &&
      'error_code' in result &&
      typeof result.error_code === 'string' &&
      result.error_code.trim()
        ? result.error_code.trim()
        : undefined
    const message =
      typeof result === 'object' &&
      result !== null &&
      'message' in result &&
      typeof result.message === 'string' &&
      result.message.trim()
        ? result.message
        : `Permintaan backend gagal (${response.status}).`
    throw new ApiClientError(message, response.status, errorCode)
  }

  return result
}

const jobStatuses: readonly JobStatus[] = ['QUEUED', 'RUNNING', 'COMPLETED', 'FAILED']
const jobSteps: readonly JobStep[] = [
  'QUEUED',
  'SCANNING',
  'TRANSCRIBING',
  'FILTERING',
  'EMBEDDING',
  'RETRIEVING',
  'GENERATING_README',
  'GENERATING_SECTIONS',
  'VERIFYING',
  'PERSISTING',
  'COMPLETED',
  'FAILED',
]
const templateTypes: readonly TemplateType[] = ['GEMASTIK', 'NASA_SPACE_APPS', 'CLIENT_HANDOVER']

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value)
}

function invalidResponse(field: string): Error {
  return new Error(`Respons backend tidak memiliki ${field} yang valid.`)
}

function requireRecord(value: unknown, field: string): Record<string, unknown> {
  if (!isRecord(value)) throw invalidResponse(field)
  return value
}

function requireStringField(record: Record<string, unknown>, field: string): string {
  const value = record[field]
  if (typeof value !== 'string' || !value.trim()) throw invalidResponse(field)
  return value
}

function optionalStringField(record: Record<string, unknown>, field: string): string {
  const value = record[field]
  return typeof value === 'string' ? value : ''
}

function requireNumberField(record: Record<string, unknown>, field: string): number {
  const value = record[field]
  if (typeof value !== 'number' || !Number.isFinite(value)) throw invalidResponse(field)
  return value
}

function requireBooleanField(record: Record<string, unknown>, field: string): boolean {
  const value = record[field]
  if (typeof value !== 'boolean') throw invalidResponse(field)
  return value
}

function nullableStringField(record: Record<string, unknown>, field: string): string | null {
  const value = record[field]
  if (value === undefined || value === null) return null
  if (typeof value !== 'string') throw invalidResponse(field)
  return value
}

function normalizeMetrics(value: unknown): Record<string, unknown> | null {
  if (value === undefined || value === null) return null
  if (!isRecord(value)) throw invalidResponse('metrics')
  return { ...value }
}

function normalizeStringArray(value: unknown, field: string): string[] {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value)) throw invalidResponse(field)
  return value.map((item) => {
    if (typeof item !== 'string') throw invalidResponse(field)
    return item
  })
}

function normalizeImpactMetric(value: unknown): ImpactMetric {
  const record = requireRecord(value, 'impact_metrics')
  const metricValue = requireNumberField(record, 'value')
  if (metricValue < 0) throw invalidResponse('impact_metrics')
  return {
    value: metricValue,
    unit: requireStringField(record, 'unit'),
    source: optionalStringField(record, 'source'),
  }
}

function normalizeBusinessMetrics(value: unknown): ProjectMetrics | null {
  if (value === undefined || value === null) return null
  const record = requireRecord(value, 'business_metrics')
  if (!Array.isArray(record.impact_metrics)) throw invalidResponse('impact_metrics')
  return {
    target_users: optionalStringField(record, 'target_users'),
    problem: optionalStringField(record, 'problem'),
    solution: optionalStringField(record, 'solution'),
    impact_metrics: record.impact_metrics.map((item) => normalizeImpactMetric(item)),
    competitors: normalizeStringArray(record.competitors, 'competitors'),
    assumptions: normalizeStringArray(record.assumptions, 'assumptions'),
  }
}

function normalizeProjectSummary(raw: unknown): ProjectSummary {
  const record = requireRecord(raw, 'ringkasan proyek')
  if (!isOneOf(record.template_type, templateTypes)) throw invalidResponse('template_type')
  if (!isOneOf(record.status, jobStatuses)) throw invalidResponse('status proyek')
  return {
    id: requireStringField(record, 'id'),
    title: requireStringField(record, 'title'),
    repo_url: optionalStringField(record, 'repo_url'),
    template_type: record.template_type,
    status: record.status,
    updated_at: requireStringField(record, 'updated_at'),
    job_id: nullableStringField(record, 'job_id'),
  }
}

function normalizeDraftMap(value: unknown): Record<string, string> {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) throw invalidResponse('section_drafts')
  const drafts: Record<string, string> = {}
  for (const [sectionId, content] of Object.entries(value)) {
    if (typeof content !== 'string') throw invalidResponse('section_drafts')
    drafts[sectionId] = content
  }
  return drafts
}

function normalizeVersionMap(value: unknown): Record<string, number> {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) throw invalidResponse('section_versions')
  const versions: Record<string, number> = {}
  for (const [sectionId, version] of Object.entries(value)) {
    if (typeof version !== 'number' || !Number.isInteger(version) || version < 0) {
      throw invalidResponse('section_versions')
    }
    versions[sectionId] = version
  }
  return versions
}

function normalizeJobStatusResponse(raw: unknown): JobStatusResponse {
  const record = requireRecord(raw, 'status job')
  if (!isOneOf(record.status, jobStatuses)) throw invalidResponse('status job')
  if (!isOneOf(record.step, jobSteps)) throw invalidResponse('step job')
  const progress = requireNumberField(record, 'progress')
  if (progress < 0 || progress > 100) throw invalidResponse('progress job')
  return {
    job_id: requireStringField(record, 'job_id'),
    project_id: requireStringField(record, 'project_id'),
    status: record.status,
    step: record.step,
    progress,
    error_code: nullableStringField(record, 'error_code'),
    message: nullableStringField(record, 'message'),
    result_available: requireBooleanField(record, 'result_available'),
  }
}

function normalizeCreateProjectResult(raw: unknown): CreateProjectResult {
  const record = requireRecord(raw, 'respons pembuatan proyek')
  if (!isOneOf(record.status, jobStatuses)) throw invalidResponse('status job')
  return {
    job_id: requireStringField(record, 'job_id'),
    project_id: requireStringField(record, 'project_id'),
    status: record.status,
  }
}

function normalizeVersionField(record: Record<string, unknown>, field: string): number {
  const value = record[field]
  if (value === undefined || value === null) return 0
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw invalidResponse(field)
  }
  return value
}

const AUDIT_STATUSES = new Set(['PASSED', 'FAILED'])
const AUDIT_MODES = new Set(['AUTOMATE', 'AUGMENT', 'NEEDS_INPUT'])
const AUDIT_SEVERITIES = new Set(['error', 'warning'])

function normalizeAuditFinding(raw: unknown): SectionAudit['findings'][number] {
  const record = requireRecord(raw, 'temuan audit')
  const severity = requireStringField(record, 'severity')
  if (!AUDIT_SEVERITIES.has(severity)) throw invalidResponse('severity audit')
  return {
    code: requireStringField(record, 'code'),
    severity: severity as SectionAudit['findings'][number]['severity'],
    message: requireStringField(record, 'message'),
  }
}

function normalizeSectionAudit(raw: unknown): SectionAudit {
  const record = requireRecord(raw, 'audit bagian')
  const status = requireStringField(record, 'status')
  if (!AUDIT_STATUSES.has(status)) throw invalidResponse('status audit')
  const mode = requireStringField(record, 'mode')
  if (!AUDIT_MODES.has(mode)) throw invalidResponse('mode audit')
  const findings = record.findings
  if (!Array.isArray(findings)) throw invalidResponse('findings audit')
  return {
    section_id: requireStringField(record, 'section_id'),
    status: status as SectionAudit['status'],
    score: requireNumberField(record, 'score'),
    mode: mode as SectionAudit['mode'],
    review_note: optionalStringField(record, 'review_note'),
    findings: findings.map(normalizeAuditFinding),
    content_hash: requireStringField(record, 'content_hash'),
    checked_at: requireStringField(record, 'checked_at'),
    fresh: requireBooleanField(record, 'fresh'),
  }
}

function normalizeSectionAuditMap(value: unknown): Record<string, SectionAudit> {
  if (value === undefined || value === null) return {}
  if (!isRecord(value)) throw invalidResponse('section_audits')
  const audits: Record<string, SectionAudit> = {}
  for (const [sectionId, audit] of Object.entries(value)) {
    audits[sectionId] = normalizeSectionAudit(audit)
  }
  return audits
}

function normalizeProjectDetail(raw: unknown): ProjectDetail {
  const record = requireRecord(raw, 'detail proyek')
  return {
    summary: normalizeProjectSummary(record.summary),
    result: normalizeProjectResult(record.result),
    section_drafts: normalizeDraftMap(record.section_drafts),
    section_versions: normalizeVersionMap(record.section_versions),
    section_audits: normalizeSectionAuditMap(record.section_audits),
    section_contexts: normalizeDraftMap(record.section_contexts),
    readme_draft: optionalStringField(record, 'readme_draft'),
    readme_version: normalizeVersionField(record, 'readme_version'),
    metrics: normalizeMetrics(record.metrics),
    business_metrics: normalizeBusinessMetrics(record.business_metrics),
  }
}

function normalizeSectionDraftResult(raw: unknown): SectionDraftResult {
  const record = requireRecord(raw, 'respons draf bagian')
  const version = requireNumberField(record, 'version')
  if (!Number.isInteger(version) || version < 0) throw invalidResponse('version draf')
  return {
    section_id: requireStringField(record, 'section_id'),
    content: optionalStringField(record, 'content'),
    version,
  }
}

export async function createProject(
  input: CreateProjectInput,
  idempotencyKey: string,
): Promise<CreateProjectResult> {
  const key = idempotencyKey.trim()
  if (!key) {
    throw new ApiClientError(
      'Kunci idempotensi wajib diisi sebelum membuat proyek.',
      0,
      'INVALID_INPUT',
    )
  }

  const raw = await request('/projects', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify({
      repo_url: input.repoUrl.trim(),
      template_type: input.templateType,
      text_notes: input.textNotes,
      allowed_folders: input.allowedFolders ?? '',
      metrics: input.metrics ?? null,
    }),
  })
  return normalizeCreateProjectResult(raw)
}

export async function getJob(jobId: string): Promise<JobStatusResponse> {
  const raw = await request(`/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' })
  return normalizeJobStatusResponse(raw)
}

export const HISTORY_PAGE_SIZE = 100

export async function listProjects(
  page = 1,
  pageSize = HISTORY_PAGE_SIZE,
): Promise<ProjectListResponse> {
  const safePage = Number.isInteger(page) && page > 0 ? page : 1
  const safePageSize =
    Number.isInteger(pageSize) && pageSize > 0 && pageSize <= HISTORY_PAGE_SIZE
      ? pageSize
      : HISTORY_PAGE_SIZE
  const raw = await request(`/projects?page=${safePage}&page_size=${safePageSize}`, {
    method: 'GET',
  })
  const record = requireRecord(raw, 'daftar proyek')
  if (!Array.isArray(record.items)) throw invalidResponse('items proyek')
  const total = requireNumberField(record, 'total')
  if (!Number.isInteger(total) || total < 0) throw invalidResponse('total proyek')
  return {
    items: record.items.map((item) => normalizeProjectSummary(item)),
    total,
  }
}

export async function getProject(projectId: string): Promise<ProjectDetail> {
  const raw = await request(`/projects/${encodeURIComponent(projectId)}`, { method: 'GET' })
  return normalizeProjectDetail(raw)
}

export async function auditProjectSections(
  projectId: string,
  sectionIds?: string[],
): Promise<SectionAudit[]> {
  const raw = await request(`/projects/${encodeURIComponent(projectId)}/audit`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(sectionIds?.length ? { section_ids: sectionIds } : {}),
  })
  const record = requireRecord(raw, 'hasil audit')
  if (!Array.isArray(record.sections)) throw invalidResponse('sections audit')
  return record.sections.map(normalizeSectionAudit)
}

export async function saveSectionContext(
  projectId: string,
  sectionId: string,
  context: string,
): Promise<string> {
  const raw = await request(
    `/projects/${encodeURIComponent(projectId)}/sections/${encodeURIComponent(sectionId)}/context`,
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ context }),
    },
  )
  const record = requireRecord(raw, 'konteks bagian')
  return optionalStringField(record, 'context')
}

export async function rewriteSection(
  projectId: string,
  sectionId: string,
): Promise<{ section_id: string; content: string }> {
  const raw = await request(
    `/projects/${encodeURIComponent(projectId)}/sections/${encodeURIComponent(sectionId)}/rewrite`,
    { method: 'POST' },
  )
  const record = requireRecord(raw, 'hasil tulis ulang')
  return {
    section_id: requireStringField(record, 'section_id'),
    content: requireStringField(record, 'content'),
  }
}

export async function saveSectionDraft(
  projectId: string,
  sectionId: string,
  content: string,
  version: number,
): Promise<SectionDraftResult> {
  let raw: unknown
  try {
    raw = await request(
      `/projects/${encodeURIComponent(projectId)}/sections/${encodeURIComponent(sectionId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, version }),
      },
    )
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 409) {
      throw new ApiClientError(
        'Draf sudah diperbarui di server. Muat ulang draf terbaru sebelum menyimpan.',
        409,
        'CONFLICT',
      )
    }
    throw error
  }
  return normalizeSectionDraftResult(raw)
}

function normalizeReadmeDraftResult(raw: unknown): ReadmeDraftResult {
  const record = requireRecord(raw, 'respons draf README')
  const version = requireNumberField(record, 'version')
  if (!Number.isInteger(version) || version < 0) throw invalidResponse('version README')
  return {
    content: optionalStringField(record, 'content'),
    version,
  }
}

export async function saveReadmeDraft(
  projectId: string,
  content: string,
  version: number,
): Promise<ReadmeDraftResult> {
  let raw: unknown
  try {
    raw = await request(`/projects/${encodeURIComponent(projectId)}/readme`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content, version }),
    })
  } catch (error) {
    if (error instanceof ApiClientError && error.status === 409) {
      throw new ApiClientError(
        'README sudah diperbarui di server. Muat ulang draf terbaru sebelum menyimpan.',
        409,
        'CONFLICT',
      )
    }
    throw error
  }
  return normalizeReadmeDraftResult(raw)
}

export async function createExport(
  projectId: string,
  options: { acknowledgeUnverified?: boolean; idempotencyKey: string },
): Promise<DownloadUrls> {
  const key = options.idempotencyKey.trim()
  if (!key) {
    throw new ApiClientError(
      'Kunci idempotensi wajib diisi sebelum mengekspor dokumen.',
      0,
      'INVALID_INPUT',
    )
  }
  const query = options.acknowledgeUnverified ? '?acknowledge_unverified=true' : ''
  const raw = await request(`/projects/${encodeURIComponent(projectId)}/exports${query}`, {
    method: 'POST',
    headers: { 'Idempotency-Key': key },
  })
  return normalizeExportResult(raw).download_urls
}

export async function generateProject({
  repoUrl,
  templateType,
  audioFile,
  textNotes,
  allowedFolders,
}: GenerateProjectInput): Promise<ProjectResult> {
  if (isMockApi) return normalizeProjectResult(mockResult)

  const formData = new FormData()
  formData.append('repo_url', repoUrl)
  formData.append('template_type', templateType)
  if (audioFile) formData.append('audio_file', audioFile)
  if (textNotes) formData.append('text_notes', textNotes)
  if (allowedFolders) formData.append('allowed_folders', allowedFolders)

  const raw = await request('/projects/generate', {
    method: 'POST',
    body: formData,
  })
  return normalizeProjectResult(raw)
}

export async function exportProject({
  jobId,
  templateType,
  projectTitle,
  technicalReadme,
  businessSections,
}: ExportProjectInput): Promise<ExportProjectResult> {
  const raw = await request('/projects/export', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      job_id: jobId,
      template_type: templateType,
      project_title: projectTitle,
      technical_readme: technicalReadme,
      business_sections: businessSections,
    }),
  })
  return normalizeExportResult(raw)
}

const billingPlanIds: BillingPlanId[] = ['free', 'pro', 'project_pack', 'internal']

function normalizeBillingPlan(raw: unknown): BillingPlan {
  const record = requireRecord(raw, 'paket')
  if (!isOneOf(record.plan, billingPlanIds)) throw invalidResponse('plan')
  const interval = record.interval
  if (interval !== 'month' && interval !== 'one_time' && interval !== 'none') {
    throw invalidResponse('interval')
  }
  return {
    plan: record.plan,
    name: requireStringField(record, 'name'),
    price_idr: requireNumberField(record, 'price_idr'),
    interval,
    projects: requireNumberField(record, 'projects'),
    exports: requireNumberField(record, 'exports'),
    unlimited: requireBooleanField(record, 'unlimited'),
  }
}

function normalizeBillingInvoice(raw: unknown): BillingInvoice {
  const record = requireRecord(raw, 'invoice')
  if (!isOneOf(record.plan, billingPlanIds)) throw invalidResponse('plan invoice')
  return {
    id: requireStringField(record, 'id'),
    plan: record.plan,
    status: requireStringField(record, 'status'),
    amount: requireNumberField(record, 'amount'),
    currency: requireStringField(record, 'currency'),
    invoice_url: requireStringField(record, 'invoice_url'),
    expires_at: nullableStringField(record, 'expires_at'),
    paid_at: nullableStringField(record, 'paid_at'),
    created_at: requireStringField(record, 'created_at'),
  }
}

function normalizeBillingStatus(raw: unknown): BillingStatus {
  const record = requireRecord(raw, 'status billing')
  if (!isOneOf(record.plan, billingPlanIds)) throw invalidResponse('plan billing')
  const source = record.source
  if (
    source !== 'free' &&
    source !== 'invoice' &&
    source !== 'subscription' &&
    source !== 'internal'
  ) {
    throw invalidResponse('source billing')
  }
  const invoices = Array.isArray(record.invoices)
    ? record.invoices.map(normalizeBillingInvoice)
    : []
  return {
    plan: record.plan,
    source,
    status: requireStringField(record, 'status langganan'),
    current_period_end: nullableStringField(record, 'current_period_end'),
    cancel_at_period_end: requireBooleanField(record, 'cancel_at_period_end'),
    projects_used: requireNumberField(record, 'projects_used'),
    projects_limit: requireNumberField(record, 'projects_limit'),
    exports_used: requireNumberField(record, 'exports_used'),
    exports_limit: requireNumberField(record, 'exports_limit'),
    unlimited: requireBooleanField(record, 'unlimited'),
    invoices,
  }
}

export async function getBillingPlans(): Promise<BillingPlansResult> {
  const raw = await request('/billing/plans', { method: 'GET' })
  const record = requireRecord(raw, 'paket billing')
  if (!Array.isArray(record.items)) throw invalidResponse('items billing')
  if (!isOneOf(record.current_plan, billingPlanIds)) throw invalidResponse('current_plan')
  return {
    items: record.items.map(normalizeBillingPlan),
    current_plan: record.current_plan,
    internal: requireBooleanField(record, 'internal'),
    subscriptions_enabled: requireBooleanField(record, 'subscriptions_enabled'),
  }
}

export async function getBillingStatus(): Promise<BillingStatus> {
  const raw = await request('/billing/status', { method: 'GET' })
  return normalizeBillingStatus(raw)
}

export async function startCheckout(
  plan: 'pro' | 'project_pack',
  mode: 'invoice' | 'subscription',
  idempotencyKey: string,
): Promise<CheckoutResult> {
  const key = idempotencyKey.trim()
  if (!key) throw new ApiClientError('Kunci idempotensi wajib diisi.', 0, 'INVALID_INPUT')
  const raw = await request('/billing/checkout', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': key,
    },
    body: JSON.stringify({ plan, mode }),
  })
  const record = requireRecord(raw, 'checkout billing')
  if (record.mode !== 'invoice' && record.mode !== 'subscription') {
    throw invalidResponse('mode checkout')
  }
  return {
    invoice_id: requireStringField(record, 'invoice_id'),
    invoice_url: requireStringField(record, 'invoice_url'),
    expires_at: nullableStringField(record, 'expires_at'),
    mode: record.mode,
  }
}

export async function cancelSubscription(): Promise<BillingStatus['cancel_at_period_end']> {
  const raw = await request('/billing/cancel', { method: 'POST' })
  const record = requireRecord(raw, 'pembatalan billing')
  return requireBooleanField(record, 'cancel_at_period_end')
}
