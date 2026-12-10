import mockResult from '../mocks/projectResult'
import type {
  ExportProjectInput,
  ExportProjectResult,
  GenerateProjectInput,
  ProjectResult,
  SubmitClarificationInput,
} from '../types'

const apiBaseUrl = (
  import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1'
).replace(/\/+$/, '')

export const isMockApi = import.meta.env.VITE_API_MODE !== 'api'

async function request<T>(path: string, options: RequestInit): Promise<T> {
  let response
  try {
    response = await fetch(`${apiBaseUrl}${path}`, options)
  } catch {
    throw new Error(`Backend tidak dapat dihubungi di ${apiBaseUrl}. Periksa server dan konfigurasi CORS.`)
  }

  const body = await response.text()
  let result: unknown

  try {
    result = JSON.parse(body)
  } catch {
    throw new Error('Backend mengembalikan respons yang tidak valid.')
  }

  if (!response.ok) {
    const message = (
      typeof result === 'object'
      && result !== null
      && 'message' in result
      && typeof result.message === 'string'
    ) ? result.message : `Permintaan backend gagal (${response.status}).`
    throw new Error(message)
  }

  return result as T
}

export async function generateProject({
  repoUrl,
  templateType,
  audioFile,
  textNotes,
  allowedFolders,
}: GenerateProjectInput): Promise<ProjectResult> {
  if (isMockApi) return mockResult

  const formData = new FormData()
  formData.append('repo_url', repoUrl)
  formData.append('template_type', templateType)
  if (audioFile) formData.append('audio_file', audioFile)
  if (textNotes) formData.append('text_notes', textNotes)
  if (allowedFolders) formData.append('allowed_folders', allowedFolders)

  return request<ProjectResult>('/projects/generate', {
    method: 'POST',
    body: formData,
  })
}

export function exportProject({
  jobId,
  templateType,
  projectTitle,
  technicalReadme,
  businessSections,
}: ExportProjectInput): Promise<ExportProjectResult> {
  return request<ExportProjectResult>('/projects/export', {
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
}

export function submitClarification({
  jobId,
  sectionId,
  clarification,
}: SubmitClarificationInput): Promise<ProjectResult> {
  return request<ProjectResult>(`/projects/${encodeURIComponent(jobId)}/clarifications`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      section_id: sectionId,
      clarification,
    }),
  })
}
