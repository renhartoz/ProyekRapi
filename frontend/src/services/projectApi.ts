import { normalizeExportResult, normalizeProjectResult } from '../lib/projectHelpers'
import mockResult from '../mocks/projectResult'
import type {
  ExportProjectInput,
  ExportProjectResult,
  GenerateProjectInput,
  ProjectResult,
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
