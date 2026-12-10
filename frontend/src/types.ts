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
  download_urls: {
    pdf_url: string
    readme_url: string
  }
}

export type Page =
  | 'landing'
  | 'dashboard'
  | 'create'
  | 'plans'
  | 'notifications'
  | 'history'
  | 'settings'
  | 'profile'
  | 'workspace'

export type Theme = 'light' | 'dark'
export type DocumentTab = 'technical' | 'business'
export type Plan = 'project' | 'monthly'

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

export interface HistoryItem {
  id: string
  projectTitle: string
  repoUrl: string
  templateType: TemplateType
  status: string
  updatedAt: string
  result: ProjectResult
  downloadUrls?: ExportProjectResult['download_urls'] | null
  sectionDrafts?: Record<string, string>
  readmeDraft?: string
  textNotes?: string
  allowedFolders?: string
  audioFile?: File | null
}
