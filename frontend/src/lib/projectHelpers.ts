import { getAuthToken } from './auth'
import type {
  AutonomyMode,
  BusinessSection,
  ExportProjectResult,
  ProjectResult,
  SecurityReport,
} from '../types'

const DOWNLOAD_URL_REVOKE_DELAY_MS = 1_000
const DEFAULT_EXPORT_DOWNLOAD_DELAY_MS = 250

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAutonomyMode(value: unknown): value is AutonomyMode {
  return value === 'AUTOMATE' || value === 'AUGMENT' || value === 'NEEDS_INPUT'
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === 'string')
}

function requireNonEmptyString(value: unknown, fieldName: string): string {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`Respons tidak memiliki ${fieldName} yang valid.`)
  }
  return value
}

function requireFiniteNumber(value: unknown, fieldName: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`Respons tidak memiliki ${fieldName} yang valid.`)
  }
  return value
}

function normalizeSecurityReport(raw: unknown): SecurityReport {
  if (!isRecord(raw)) {
    throw new Error('Respons proyek tidak memiliki security_report yang valid.')
  }

  const scannedFilesCount = requireFiniteNumber(
    raw.scanned_files_count,
    'security_report.scanned_files_count',
  )
  if (scannedFilesCount < 0) {
    throw new Error('security_report.scanned_files_count tidak boleh negatif.')
  }
  if (!isStringArray(raw.blocked_sensitive_files)) {
    throw new Error('security_report.blocked_sensitive_files harus berupa daftar teks.')
  }

  let safeFiles: string[] = []
  if (raw.safe_files !== undefined && raw.safe_files !== null) {
    if (!isStringArray(raw.safe_files)) {
      throw new Error('security_report.safe_files harus berupa daftar teks.')
    }
    safeFiles = [...raw.safe_files]
  }

  return {
    scanned_files_count: scannedFilesCount,
    safe_files: safeFiles,
    blocked_sensitive_files: [...raw.blocked_sensitive_files],
  }
}

function normalizeBusinessSection(raw: unknown): BusinessSection {
  if (!isRecord(raw)) {
    throw new Error('Bagian bisnis dalam respons proyek tidak valid.')
  }

  const sectionId = requireNonEmptyString(raw.section_id, 'section_id')
  if (typeof raw.title !== 'string') {
    throw new Error('title pada bagian bisnis harus berupa teks.')
  }
  if (typeof raw.content !== 'string') {
    throw new Error('content pada bagian bisnis harus berupa teks.')
  }
  const confidenceScore = requireFiniteNumber(raw.confidence_score, 'confidence_score')
  if (!isAutonomyMode(raw.mode)) {
    throw new Error('mode pada bagian bisnis tidak valid.')
  }

  let reviewNote: string | null = null
  if (raw.review_note !== undefined && raw.review_note !== null) {
    if (typeof raw.review_note !== 'string') {
      throw new Error('review_note pada bagian bisnis harus berupa teks atau null.')
    }
    reviewNote = raw.review_note
  }

  return {
    section_id: sectionId,
    title: raw.title,
    content: raw.content,
    confidence_score: confidenceScore,
    mode: raw.mode,
    review_note: reviewNote,
  }
}

export function deriveProjectTitle(repoUrl: string): string {
  const trimmed = repoUrl.trim()
  if (!trimmed) return 'ProyekRapi AI'

  try {
    const parsed = new URL(trimmed)
    const lastSegment = parsed.pathname.split('/').filter(Boolean).pop()
    const cleaned = lastSegment?.replace(/\.git$/i, '').trim()
    return cleaned || 'ProyekRapi AI'
  } catch {
    const lastSegment = trimmed.split('/').filter(Boolean).pop()
    const cleaned = lastSegment?.replace(/\.git$/i, '').trim()
    return cleaned || 'ProyekRapi AI'
  }
}

export function stripSectionPrefix(title: string): string {
  return title.trim().replace(/^(?:Bab\s+\d+:\s*|\d+\.\s*)/i, '')
}

export function normalizeProjectResult(raw: unknown): ProjectResult {
  if (!isRecord(raw)) {
    throw new Error('Format respons proyek tidak valid.')
  }

  const jobId = requireNonEmptyString(raw.job_id, 'job_id')
  const status = requireNonEmptyString(raw.status, 'status')
  const overallConfidence = requireFiniteNumber(raw.overall_confidence, 'overall_confidence')
  if (!isAutonomyMode(raw.autonomy_mode)) {
    throw new Error('Respons proyek memiliki autonomy_mode yang tidak valid.')
  }

  const securityReport = normalizeSecurityReport(raw.security_report)
  const audioTranscript = typeof raw.audio_transcript === 'string' ? raw.audio_transcript : ''

  if (!isRecord(raw.outputs)) {
    throw new Error('Respons proyek tidak memiliki outputs yang valid.')
  }
  if (typeof raw.outputs.technical_readme !== 'string') {
    throw new Error('outputs.technical_readme harus berupa teks.')
  }
  if (!Array.isArray(raw.outputs.business_sections)) {
    throw new Error('outputs.business_sections harus berupa daftar.')
  }

  const businessSections = raw.outputs.business_sections.map((section) =>
    normalizeBusinessSection(section),
  )

  return {
    job_id: jobId,
    status,
    overall_confidence: overallConfidence,
    autonomy_mode: raw.autonomy_mode,
    security_report: securityReport,
    audio_transcript: audioTranscript,
    outputs: {
      technical_readme: raw.outputs.technical_readme,
      business_sections: businessSections,
    },
  }
}

function requireSafeDownloadUrl(value: unknown, fieldName: string): string {
  const url = requireNonEmptyString(value, fieldName).trim()
  const isSafeRelativePath = url.startsWith('/') && !url.startsWith('//')
  const isSafeHttpUrl = /^https?:\/\//i.test(url)
  if (!isSafeRelativePath && !isSafeHttpUrl) {
    throw new Error(`URL unduhan ${fieldName} tidak valid.`)
  }
  return url
}

export function normalizeExportResult(raw: unknown): ExportProjectResult {
  if (!isRecord(raw) || !isRecord(raw.download_urls)) {
    throw new Error('Format respons ekspor tidak valid.')
  }

  const pdfUrl = requireSafeDownloadUrl(raw.download_urls.pdf_url, 'download_urls.pdf_url')
  const readmeUrl = requireSafeDownloadUrl(raw.download_urls.readme_url, 'download_urls.readme_url')

  const pdfFilename =
    typeof raw.download_urls.pdf_filename === 'string' ? raw.download_urls.pdf_filename : ''
  const readmeFilename =
    typeof raw.download_urls.readme_filename === 'string' ? raw.download_urls.readme_filename : ''
  return {
    download_urls: {
      pdf_url: pdfUrl,
      readme_url: readmeUrl,
      ...(pdfFilename ? { pdf_filename: pdfFilename } : {}),
      ...(readmeFilename ? { readme_filename: readmeFilename } : {}),
    },
  }
}

export function buildClarificationNotes(
  baseNotes: string,
  sectionTitle: string,
  clarification: string,
): string {
  const trimmedBase = baseNotes.trim()
  const trimmedTitle = sectionTitle.trim()
  const trimmedClarification = clarification.trim()

  if (!trimmedClarification) return trimmedBase

  const entry = trimmedTitle
    ? `Klarifikasi (${trimmedTitle}): ${trimmedClarification}`
    : `Klarifikasi: ${trimmedClarification}`

  return trimmedBase ? `${trimmedBase}\n\n${entry}` : entry
}

const SECTION_REF_PATTERN = /^sec_(\d+)$/

export function formatSectionRef(sectionId: string): string {
  const match = SECTION_REF_PATTERN.exec(sectionId.trim())
  return match ? `Bab ${match[1]}` : sectionId
}

const CLARIFICATION_HEADING = '### Klarifikasi'

export function appendClarificationBlock(draft: string, clarification: string): string {
  const text = clarification.trim()
  if (!text) return draft

  const trimmed = draft.trimEnd()
  const index = trimmed.lastIndexOf(CLARIFICATION_HEADING)
  if (index !== -1) {
    const after = trimmed.slice(index + CLARIFICATION_HEADING.length)
    const hasLaterHeading = /(^|\n)#{1,6}\s/.test(after)
    if (!hasLaterHeading) {
      return `${trimmed}\n\n${text}`
    }
  }

  if (!trimmed) return `${CLARIFICATION_HEADING}\n\n${text}`
  return `${trimmed}\n\n${CLARIFICATION_HEADING}\n\n${text}`
}

export function isSectionNeedsInputResolved(section: BusinessSection, draft: string): boolean {
  if (section.mode !== 'NEEDS_INPUT') return true

  const trimmedDraft = draft.trim()
  if (!trimmedDraft) return false

  return trimmedDraft !== section.content.trim()
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000/api/v1').replace(
  /\/+$/,
  '',
)

function isApiOrigin(url: string): boolean {
  try {
    return new URL(url, globalThis.location.href).origin === new URL(API_BASE_URL).origin
  } catch {
    return false
  }
}

function buildExportProxyUrl(url: string, filename: string): string {
  return `${API_BASE_URL}/exports/download?url=${encodeURIComponent(url)}&filename=${encodeURIComponent(filename)}`
}

export async function downloadFile(url: string, filename: string): Promise<void> {
  const fetchUrl = isApiOrigin(url) ? url : buildExportProxyUrl(url, filename)
  const authToken = await getAuthToken()
  const headers: HeadersInit | undefined = authToken
    ? { Authorization: `Bearer ${authToken}` }
    : undefined

  let response: Response
  try {
    response = await fetch(fetchUrl, { headers })
  } catch {
    throw new Error(`Berkas ${filename} tidak dapat diunduh. Periksa koneksi ke backend.`)
  }
  if (!response.ok) {
    throw new Error(`Berkas ${filename} gagal diunduh (${response.status}).`)
  }

  let blob: Blob
  try {
    blob = await response.blob()
  } catch {
    throw new Error(`Berkas ${filename} gagal dibaca dari respons server.`)
  }

  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  globalThis.setTimeout(() => URL.revokeObjectURL(objectUrl), DOWNLOAD_URL_REVOKE_DELAY_MS)
}

export async function downloadExportArtifacts(
  urls: ExportProjectResult['download_urls'],
  delayMs = DEFAULT_EXPORT_DOWNLOAD_DELAY_MS,
): Promise<void> {
  await downloadFile(urls.pdf_url, urls.pdf_filename || 'Proposal.pdf')
  if (delayMs > 0) {
    await new Promise<void>((resolve) => {
      globalThis.setTimeout(resolve, delayMs)
    })
  }
  await downloadFile(urls.readme_url, urls.readme_filename || 'README.md')
}
