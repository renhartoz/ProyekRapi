export type TemplateType = 'GEMASTIK' | 'NASA_SPACE_APPS' | 'CLIENT_HANDOVER'
export type AutonomyMode = 'AUTOMATE' | 'AUGMENT' | 'NEEDS_INPUT'
export type ApiErrorCode =
  | 'INVALID_REPO_URL'
  | 'MISSING_CONTEXT'
  | 'INVALID_INPUT'
  | 'NOT_FOUND'
  | 'RATE_LIMIT_EXCEEDED'
  | 'INTERNAL_SERVER_ERROR'

export interface ApiErrorResponse {
  error_code: ApiErrorCode
  message: string
}

export interface BusinessSection {
  section_id: string
  title: string
  content: string
  confidence_score: number
  mode: AutonomyMode
  review_note: string | null
}

export interface SecurityReport {
  scanned_files_count: number
  safe_files: string[]
  blocked_sensitive_files: string[]
}

export type JobStatus = 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED'

export type JobStep =
  | 'QUEUED'
  | 'SCANNING'
  | 'TRANSCRIBING'
  | 'FILTERING'
  | 'EMBEDDING'
  | 'RETRIEVING'
  | 'GENERATING_README'
  | 'GENERATING_SECTIONS'
  | 'VERIFYING'
  | 'PERSISTING'
  | 'COMPLETED'
  | 'FAILED'

export interface JobStatusResponse {
  job_id: string
  project_id: string
  status: JobStatus
  step: JobStep
  progress: number
  error_code: string | null
  message: string | null
  result_available: boolean
}

export interface ProjectSummary {
  id: string
  title: string
  repo_url: string
  template_type: TemplateType
  status: JobStatus
  updated_at: string
  job_id?: string | null
}

export interface ImpactMetric {
  value: number
  unit: string
  source: string
}

export interface ProjectMetrics {
  target_users: string
  problem: string
  solution: string
  impact_metrics: ImpactMetric[]
  competitors: string[]
  assumptions: string[]
}

export interface ProjectListResponse {
  items: ProjectSummary[]
  total: number
}

export type AuditStatus = 'PASSED' | 'FAILED'
export type AuditSeverity = 'error' | 'warning'

export interface AuditFinding {
  code: string
  severity: AuditSeverity
  message: string
}

export interface SectionAudit {
  section_id: string
  status: AuditStatus
  score: number
  mode: AutonomyMode
  review_note: string
  findings: AuditFinding[]
  content_hash: string
  checked_at: string
  fresh: boolean
}

export interface ProjectDetail {
  summary: ProjectSummary
  result: ProjectResult
  section_drafts: Record<string, string>
  section_versions: Record<string, number>
  section_audits: Record<string, SectionAudit>
  section_contexts: Record<string, string>
  readme_draft: string
  readme_version: number
  metrics: Record<string, unknown> | null
  business_metrics: ProjectMetrics | null
}

export interface CreateProjectInput {
  repoUrl: string
  templateType: TemplateType
  textNotes: string
  allowedFolders?: string
  metrics?: ProjectMetrics | null
}

export interface CreateProjectResult {
  job_id: string
  project_id: string
  status: JobStatus
}

export interface SectionDraftResult {
  section_id: string
  content: string
  version: number
}

export interface ReadmeDraftResult {
  content: string
  version: number
}

export interface DownloadUrls {
  pdf_url: string
  readme_url: string
  pdf_filename?: string
  readme_filename?: string
}

export interface ProjectResult {
  job_id: string
  status: string
  overall_confidence: number
  autonomy_mode: AutonomyMode
  security_report: SecurityReport
  audio_transcript: string
  outputs: {
    technical_readme: string
    business_sections: BusinessSection[]
  }
}

export interface GenerateProjectInput {
  repoUrl: string
  templateType: TemplateType
  audioFile: File | null
  textNotes: string
  allowedFolders: string
}

export interface ExportBusinessSection {
  section_id: string
  title: string
  content: string
}

export interface ExportProjectInput {
  jobId: string
  templateType: TemplateType
  projectTitle: string
  technicalReadme: string
  businessSections: ExportBusinessSection[]
}

export interface ExportProjectResult {
  download_urls: DownloadUrls
}

export type Page =
  | 'dashboard'
  | 'create'
  | 'plans'
  | 'notifications'
  | 'history'
  | 'settings'
  | 'profile'
  | 'workspace'

export type BillingPlanId = 'free' | 'pro' | 'project_pack' | 'internal'

export interface BillingPlan {
  plan: BillingPlanId
  name: string
  price_idr: number
  interval: 'month' | 'one_time' | 'none'
  projects: number
  exports: number
  unlimited: boolean
}

export interface BillingInvoice {
  id: string
  plan: BillingPlanId
  status: string
  amount: number
  currency: string
  invoice_url: string
  expires_at: string | null
  paid_at: string | null
  created_at: string
}

export interface BillingStatus {
  plan: BillingPlanId
  source: 'free' | 'invoice' | 'subscription' | 'internal'
  status: string
  current_period_end: string | null
  cancel_at_period_end: boolean
  projects_used: number
  projects_limit: number
  exports_used: number
  exports_limit: number
  unlimited: boolean
  invoices: BillingInvoice[]
}

export interface CheckoutResult {
  invoice_id: string
  invoice_url: string
  expires_at: string | null
  mode: 'invoice' | 'subscription'
}

export type Theme = 'light' | 'dark'
export type DocumentTab = 'technical' | 'business'
export type Plan = 'project' | 'monthly'

export interface BillingStatusResult {
  status: BillingStatus
}

export interface BillingPlansResult {
  items: BillingPlan[]
  current_plan: BillingPlanId
  internal: boolean
  subscriptions_enabled: boolean
}

export interface AppNotification {
  id: string
  title: string
  message: string
  time: string
  kind: 'review' | 'security' | 'document'
  unread: boolean
  destination: 'workspace' | 'history'
  historyId?: string
}

export type HistoryItemOrigin = 'local' | 'server'

export interface HistoryItem {
  id: string
  projectId?: string
  jobId?: string | null
  jobStatus?: JobStatus
  origin?: HistoryItemOrigin
  hasDetail?: boolean
  projectTitle: string
  repoUrl: string
  templateType: TemplateType
  status: string
  updatedAt: string
  result: ProjectResult
  downloadUrls?: ExportProjectResult['download_urls'] | null
  sectionDrafts?: Record<string, string>
  sectionVersions?: Record<string, number>
  sectionAudits?: Record<string, SectionAudit>
  sectionContexts?: Record<string, string>
  readmeDraft?: string
  readmeVersion?: number
  textNotes?: string
  allowedFolders?: string
  audioFile?: File | null
  businessMetrics?: ProjectMetrics | null
}
