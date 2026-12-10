export type TemplateType = 'GEMASTIK' | 'NASA_SPACE_APPS' | 'CLIENT_HANDOVER'
export type AutonomyMode = 'AUGMENT' | 'AUTOMATE' | 'NEEDS_INPUT'

export interface BusinessSection {
  section_id: string
  title: string
  content: string
  confidence_score: number
  mode: AutonomyMode
  review_note: string | null
  clarification_question: string | null
}

export interface ProjectResult {
  job_id: string
  status: string
  overall_confidence: number
  autonomy_mode: AutonomyMode
  security_report: {
    scanned_files_count: number
    safe_files: string[]
    blocked_sensitive_files: string[]
  }
  audio_transcript: string | null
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

export interface SubmitClarificationInput {
  jobId: string
  sectionId: string
  clarification: string
}
