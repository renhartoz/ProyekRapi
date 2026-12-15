import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react'
import { MarkdownPreview } from './components/MarkdownPreview'
import { Button } from './components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './components/ui/dialog'
import { CreateProjectView } from './features/generator/CreateProjectView'
import { GeneratingView } from './features/generator/GeneratingView'
import { OverviewView } from './features/overview/OverviewView'
import { PortalViews } from './features/portal/PortalViews'
import { WorkspaceView } from './features/workspace/WorkspaceView'
import { useAuthProfile, useSessionUserId } from './lib/authSession'
import { convertRecordingToWav, validateAudioFile } from './lib/audio'
import {
  appendClarificationBlock,
  deriveProjectTitle,
  formatSectionRef,
} from './lib/projectHelpers'
import {
  buildHistoryItem,
  computeHistoryStatus,
  createClarificationDrafts,
  createSectionDrafts,
  mergeServerHistory,
} from './lib/projectHydration'
import { normalizeSectionDrafts } from './lib/markdown'
import { createProjectCache } from './lib/projectCache'
import { createEmptyMetrics } from './lib/projectMetrics'
import mockResult from './mocks/projectResult'
import { pollJob } from './lib/polling'
import {
  ApiClientError,
  auditProjectSections,
  cancelSubscription,
  createExport,
  createProject,
  generateProject,
  getBillingPlans,
  getBillingStatus,
  getProject,
  HISTORY_PAGE_SIZE,
  isMockApi,
  listProjects,
  rewriteSection,
  saveReadmeDraft,
  saveSectionContext,
  saveSectionDraft,
  startCheckout,
} from './services/projectApi'
import type {
  AppNotification,
  BillingPlan,
  BillingStatus,
  DocumentTab,
  ExportProjectResult,
  HistoryItem,
  JobStatusResponse,
  Page,
  Plan,
  ProjectDetail,
  ProjectMetrics,
  ProjectResult,
  SectionAudit,
  TemplateType,
  Theme,
} from './types'

const JOB_FAILED_NOTICE = 'Proses pembuatan dokumen gagal di server. Silakan coba lagi.'
const JOB_STATUS_FAILED_NOTICE =
  'Status pekerjaan tidak dapat dipantau saat ini. Silakan coba lagi sebentar lagi.'
const DETAIL_LOAD_FAILED_NOTICE =
  'Dokumen selesai diproses tetapi detail proyek gagal dimuat. Silakan coba lagi.'
const SESSION_EXPIRED_NOTICE = 'Sesi Anda berakhir. Silakan masuk kembali untuk melanjutkan.'
const AUDIO_SYNC_NOTICE =
  'Memo suara masih diproses melalui alur sinkron karena input audio belum tersedia di alur pekerjaan asinkron.'
const PROJECT_OPEN_FAILED_NOTICE =
  'Detail proyek gagal dimuat. Periksa koneksi lalu coba buka kembali proyek ini.'
const DRAFT_CONFLICT_NOTICE =
  'Draf sudah diperbarui di server. Perubahan Anda tetap tersimpan di editor; periksa draf terbaru lalu coba simpan lagi.'
const DRAFT_SAVE_FAILED_NOTICE =
  'Draf belum tersimpan ke server. Perubahan tetap terlihat selama sesi ini.'
const README_CONFLICT_NOTICE =
  'README sudah diperbarui di server. Perubahan Anda tetap tersimpan di editor; periksa versi terbaru lalu coba simpan lagi.'
const DRAFT_SAVE_DEBOUNCE_MS = 700

function isSectionAuditPassed(audit: SectionAudit | undefined): boolean {
  return Boolean(audit?.fresh && audit.status === 'PASSED')
}

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `idem-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}

function describeGenerationFailure(error: unknown): string {
  if (error instanceof ApiClientError && error.status === 401) return SESSION_EXPIRED_NOTICE
  return error instanceof Error ? error.message : 'Dokumen gagal dibuat.'
}

function describeAsyncFailure(error: unknown, phase: 'create' | 'status' | 'detail'): string {
  if (error instanceof ApiClientError && error.status === 401) return SESSION_EXPIRED_NOTICE
  if (phase === 'status') return JOB_STATUS_FAILED_NOTICE
  if (phase === 'detail') return DETAIL_LOAD_FAILED_NOTICE
  return describeGenerationFailure(error)
}

function buildSubmissionFingerprint(input: {
  repoUrl: string
  templateType: TemplateType
  textNotes: string
  allowedFolders: string
  audioFile: File | null
  metrics: ProjectMetrics | null
}): string {
  const audioSignature = input.audioFile
    ? [input.audioFile.name, input.audioFile.size, input.audioFile.lastModified]
    : null
  return JSON.stringify([
    input.repoUrl,
    input.templateType,
    input.textNotes,
    input.allowedFolders,
    input.metrics,
    audioSignature,
  ])
}

function hasMetricsContent(metrics: ProjectMetrics): boolean {
  return Boolean(
    metrics.target_users.trim() ||
    metrics.problem.trim() ||
    metrics.solution.trim() ||
    metrics.impact_metrics.length > 0 ||
    metrics.competitors.length > 0 ||
    metrics.assumptions.length > 0,
  )
}

function formatSessionTimestamp(): string {
  return new Intl.DateTimeFormat('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date())
}

function buildGenerateNotifications(
  result: ProjectResult,
  projectTitle: string,
  historyId: string,
): AppNotification[] {
  const timestamp = formatSessionTimestamp()
  const needsInputCount = result.outputs.business_sections.filter(
    (section) => section.mode === 'NEEDS_INPUT',
  ).length
  const augmentCount = result.outputs.business_sections.filter(
    (section) => section.mode === 'AUGMENT',
  ).length

  const summaryNotification: AppNotification =
    needsInputCount > 0
      ? {
          id: `${historyId}-review-${Date.now()}`,
          title: `Klarifikasi diperlukan · ${projectTitle}`,
          message: `${needsInputCount} bagian membutuhkan informasi tambahan sebelum dokumen diekspor.`,
          time: timestamp,
          kind: 'review',
          unread: true,
          destination: 'workspace',
          historyId,
        }
      : augmentCount > 0
        ? {
            id: `${historyId}-review-${Date.now()}`,
            title: `Draf proposal siap ditinjau · ${projectTitle}`,
            message: `${augmentCount} bagian AUGMENT disarankan untuk diperiksa sebelum ekspor.`,
            time: timestamp,
            kind: 'review',
            unread: true,
            destination: 'workspace',
            historyId,
          }
        : {
            id: `${historyId}-ready-${Date.now()}`,
            title: `Dokumen siap diekspor · ${projectTitle}`,
            message: 'Seluruh bagian proposal telah terverifikasi otomatis.',
            time: timestamp,
            kind: 'document',
            unread: true,
            destination: 'workspace',
            historyId,
          }

  const securityNotification: AppNotification = {
    id: `${historyId}-security-${Date.now()}`,
    title: `Pemindaian keamanan selesai · ${projectTitle}`,
    message: `${result.security_report.scanned_files_count} berkas dipindai dan ${result.security_report.blocked_sensitive_files.length} berkas sensitif diblokir.`,
    time: timestamp,
    kind: 'security',
    unread: true,
    destination: 'workspace',
    historyId,
  }

  return [summaryNotification, securityNotification]
}

function App() {
  const [page, setPage] = useState<Page>('dashboard')
  const [theme, setTheme] = useState<Theme>(() =>
    window.localStorage.getItem('proyeksi-rapi-theme') === 'dark' ? 'dark' : 'light',
  )
  const [template, setTemplate] = useState<TemplateType>('GEMASTIK')
  const [repoUrl, setRepoUrl] = useState('')
  const [notes, setNotes] = useState('')
  const [allowedFolders, setAllowedFolders] = useState('')
  const [projectMetrics, setProjectMetrics] = useState<ProjectMetrics>(() => createEmptyMetrics())
  const [businessMetrics, setBusinessMetrics] = useState<ProjectMetrics | null>(null)
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [isPreparingRecording, setIsPreparingRecording] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [jobStatus, setJobStatus] = useState<JobStatusResponse | null>(null)
  const [syncGenerationNotice, setSyncGenerationNotice] = useState('')
  const [isExporting, setIsExporting] = useState(false)
  const [isSubmittingClarification, setIsSubmittingClarification] = useState(false)
  const [isAuditing, setIsAuditing] = useState(false)
  const [sectionAudits, setSectionAudits] = useState<Record<string, SectionAudit>>({})
  const [sectionContexts, setSectionContexts] = useState<Record<string, string>>({})
  const [isRewriting, setIsRewriting] = useState(false)
  const [rewritePreview, setRewritePreview] = useState<{
    sectionId: string
    content: string
  } | null>(null)
  const [pendingExportWarning, setPendingExportWarning] = useState<string[] | null>(null)
  const [downloadUrls, setDownloadUrls] = useState<ExportProjectResult['download_urls'] | null>(
    null,
  )
  const [projectResult, setProjectResult] = useState<ProjectResult>(mockResult)
  const [activeHistoryId, setActiveHistoryId] = useState<string | null>(null)
  const [activeJobTitle, setActiveJobTitle] = useState('ProyekRapi AI')
  const [showAllSafeFiles, setShowAllSafeFiles] = useState(false)
  const [activeTab, setActiveTab] = useState<DocumentTab>('business')
  const [activeSection, setActiveSection] = useState(
    mockResult.outputs.business_sections[0]?.section_id ?? '',
  )
  const [sectionDrafts, setSectionDrafts] = useState<Record<string, string>>(() =>
    createSectionDrafts(mockResult),
  )
  const [clarificationDrafts, setClarificationDrafts] = useState<Record<string, string>>(() =>
    createClarificationDrafts(mockResult),
  )
  const [readmeDraft, setReadmeDraft] = useState(mockResult.outputs.technical_readme)
  const [notice, setNotice] = useState('')
  const [selectedPlan, setSelectedPlan] = useState<Plan>('project')
  const [billingPlans, setBillingPlans] = useState<BillingPlan[]>([])
  const [billingStatus, setBillingStatus] = useState<BillingStatus | null>(null)
  const [subscriptionsEnabled, setSubscriptionsEnabled] = useState(false)
  const [isBillingBusy, setIsBillingBusy] = useState(false)
  const authProfile = useAuthProfile()
  const [profileNameDraft, setProfileNameDraft] = useState<string | null>(null)
  const [profileEmailDraft, setProfileEmailDraft] = useState<string | null>(null)
  const [profileImageOverride, setProfileImageOverride] = useState<string | null>(null)
  const [profileRole, setProfileRole] = useState('')
  const profileName = profileNameDraft ?? authProfile.name
  const profileEmail = profileEmailDraft ?? authProfile.email
  const profileImageUrl = profileImageOverride ?? authProfile.imageUrl
  const [history, setHistory] = useState<HistoryItem[]>([])
  const [notifications, setNotifications] = useState<AppNotification[]>([])

  const userId = useSessionUserId()
  const projectCache = useMemo(() => createProjectCache(userId), [userId])
  const shellPlan: Plan = isMockApi
    ? selectedPlan
    : billingStatus && (billingStatus.plan === 'pro' || billingStatus.plan === 'internal')
      ? 'monthly'
      : 'project'

  useEffect(() => {
    if (isMockApi || !userId || page !== 'plans') return
    let cancelled = false
    void Promise.all([getBillingPlans(), getBillingStatus()])
      .then(([plans, status]) => {
        if (cancelled) return
        setBillingPlans(plans.items)
        setSubscriptionsEnabled(plans.subscriptions_enabled)
        setBillingStatus(status)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [userId, page])

  const refreshBillingStatus = async () => {
    try {
      setBillingStatus(await getBillingStatus())
    } catch {
      setNotice('Status penagihan belum dapat dimuat.')
    }
  }

  const handleCheckout = async (
    plan: 'pro' | 'project_pack',
    mode: 'invoice' | 'subscription' = 'invoice',
  ) => {
    setIsBillingBusy(true)
    setNotice('')
    try {
      const result = await startCheckout(plan, mode, createIdempotencyKey())
      window.location.assign(result.invoice_url)
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Checkout tidak dapat dimulai. Coba lagi.')
    } finally {
      setIsBillingBusy(false)
    }
  }

  const handleCancelSubscription = async () => {
    setIsBillingBusy(true)
    try {
      await cancelSubscription()
      await refreshBillingStatus()
      setNotice('Perpanjangan dibatalkan. Akses tetap aktif sampai akhir periode.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Pembatalan gagal diproses.')
    } finally {
      setIsBillingBusy(false)
    }
  }

  const audioRecorderRef = useRef<MediaRecorder | null>(null)
  const audioStreamRef = useRef<MediaStream | null>(null)
  const recordingChunksRef = useRef<Blob[]>([])
  const recordingRequestedRef = useRef(false)
  const mountedRef = useRef(true)
  const workspaceSessionRef = useRef(0)
  const generationAbortRef = useRef<AbortController | null>(null)
  const submissionKeyRef = useRef<{ fingerprint: string; key: string } | null>(null)
  const profileImageUrlRef = useRef('')
  const activeProjectIdRef = useRef<string | null>(null)
  const sectionVersionsRef = useRef<Record<string, number>>({})
  const sectionDraftsRef = useRef<Record<string, string>>(sectionDrafts)
  const sectionContextsRef = useRef<Record<string, string>>(sectionContexts)
  const contextSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const readmeVersionRef = useRef(0)
  const draftSaveTimersRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({})
  const readmeSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const openingHistoryRef = useRef(false)
  const exportLockRef = useRef<symbol | null>(null)
  const exportIdempotencyKeyRef = useRef<{ projectId: string; key: string } | null>(null)

  const unreadNotifications = notifications.filter((notification) => notification.unread).length
  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('proyeksi-rapi-theme', theme)
  }, [theme])

  useEffect(
    () => () => {
      if (profileImageUrlRef.current) URL.revokeObjectURL(profileImageUrlRef.current)
    },
    [],
  )

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      generationAbortRef.current?.abort()
      generationAbortRef.current = null
      if (audioRecorderRef.current?.state === 'recording') audioRecorderRef.current.stop()
      audioStreamRef.current?.getTracks().forEach((track) => track.stop())
      Object.values(draftSaveTimersRef.current).forEach((timer) => clearTimeout(timer))
      draftSaveTimersRef.current = {}
      if (readmeSaveTimerRef.current) clearTimeout(readmeSaveTimerRef.current)
      readmeSaveTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    if (isMockApi) return
    let cancelled = false

    const hydrate = async () => {
      const cachedProjects = await projectCache.getProjects()
      if (!cancelled && cachedProjects.length > 0) {
        const cachedItems = await Promise.all(
          cachedProjects.map(async (summary) =>
            buildHistoryItem(summary, await projectCache.getDetail(summary.id)),
          ),
        )
        if (!cancelled) {
          setHistory((items) => mergeServerHistory(items, cachedItems))
        }
      }

      // Interim pagination: fetch the backend maximum (100) and keep cached rows
      // as an extra page while more server pages exist. Full load-more is Phase 3.
      const response = await listProjects(1, HISTORY_PAGE_SIZE).catch(() => null)
      if (!response || cancelled) return

      const serverItems = await Promise.all(
        response.items.map(async (summary) => {
          await projectCache.putProject(summary)
          return buildHistoryItem(summary, await projectCache.getDetail(summary.id))
        }),
      )
      if (!cancelled) {
        setHistory((items) =>
          mergeServerHistory(items, serverItems, {
            keepCachedPage: response.total > response.items.length,
          }),
        )
      }
    }

    void hydrate()
    return () => {
      cancelled = true
    }
  }, [projectCache])

  const cancelGeneration = () => {
    generationAbortRef.current?.abort()
    generationAbortRef.current = null
    workspaceSessionRef.current += 1
    setIsGenerating(false)
    setJobStatus(null)
    setSyncGenerationNotice('')
  }

  const navigateTo = (nextPage: Page) => {
    if (isGenerating) cancelGeneration()
    setNotice('')
    setPage(nextPage)
  }

  const startAudioRecording = async () => {
    if (recordingRequestedRef.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Browser ini tidak mendukung perekaman memo suara.')
      return
    }

    recordingRequestedRef.current = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      if (!mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop())
        recordingRequestedRef.current = false
        return
      }
      audioStreamRef.current = stream
      const preferredMimeType = ['audio/webm;codecs=opus', 'audio/mp4'].find((mimeType) =>
        MediaRecorder.isTypeSupported(mimeType),
      )
      const recorder = new MediaRecorder(
        stream,
        preferredMimeType ? { mimeType: preferredMimeType } : undefined,
      )
      recordingChunksRef.current = []
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data)
      }
      recorder.onstop = () => {
        const recording = new Blob(recordingChunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        })
        recordingChunksRef.current = []
        stream.getTracks().forEach((track) => track.stop())
        if (audioStreamRef.current === stream) audioStreamRef.current = null
        audioRecorderRef.current = null
        recordingRequestedRef.current = false
        if (mountedRef.current) {
          setIsRecording(false)
          setIsPreparingRecording(true)
        }
        if (!recording.size) {
          if (mountedRef.current) {
            setIsPreparingRecording(false)
            setNotice('Rekaman kosong. Silakan coba rekam memo kembali.')
          }
          return
        }

        void convertRecordingToWav(recording)
          .then((file) => {
            if (!mountedRef.current) return
            setAudioFile(file)
            setNotice('Memo suara siap diunggah dalam format WAV.')
          })
          .catch((error: unknown) => {
            if (!mountedRef.current) return
            setNotice(error instanceof Error ? error.message : 'Rekaman gagal dikonversi ke WAV.')
          })
          .finally(() => {
            if (mountedRef.current) setIsPreparingRecording(false)
          })
      }
      recorder.onerror = () => {
        stream.getTracks().forEach((track) => track.stop())
        if (audioStreamRef.current === stream) audioStreamRef.current = null
        audioRecorderRef.current = null
        recordingRequestedRef.current = false
        if (mountedRef.current) {
          setIsRecording(false)
          setNotice('Perekaman gagal. Periksa izin mikrofon lalu coba lagi.')
        }
      }
      audioRecorderRef.current = recorder
      recorder.start()
      setNotice('')
      setIsRecording(true)
    } catch (error) {
      audioStreamRef.current?.getTracks().forEach((track) => track.stop())
      audioStreamRef.current = null
      recordingRequestedRef.current = false
      if (mountedRef.current) {
        setNotice(
          error instanceof Error
            ? `Mikrofon tidak dapat diakses: ${error.message}`
            : 'Mikrofon tidak dapat diakses. Periksa izin browser.',
        )
      }
    }
  }

  const stopAudioRecording = () => {
    if (audioRecorderRef.current?.state === 'recording') {
      audioRecorderRef.current.stop()
    }
  }

  const handleAudioFileSelect = (file: File | null) => {
    if (!file) {
      setAudioFile(null)
      return
    }
    const validationError = validateAudioFile(file)
    if (validationError) {
      setNotice(validationError)
      return
    }
    setNotice('')
    setAudioFile(file)
  }

  const handleProfileImageChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setNotice('Pilih berkas gambar untuk foto profil.')
      return
    }

    const nextImageUrl = URL.createObjectURL(file)
    if (profileImageUrlRef.current) URL.revokeObjectURL(profileImageUrlRef.current)
    profileImageUrlRef.current = nextImageUrl
    setProfileImageOverride(nextImageUrl)
    setNotice('Foto profil diperbarui selama sesi prototype ini.')
  }

  const handleProfileImageError = () => {
    if (profileImageUrlRef.current) {
      URL.revokeObjectURL(profileImageUrlRef.current)
      profileImageUrlRef.current = ''
    }
    setProfileImageOverride('')
    setNotice('Foto profil gagal dimuat. Pilih berkas gambar lain.')
  }

  const applyGeneratedWorkspace = (
    result: ProjectResult,
    metadata: {
      repoUrl: string
      templateType: TemplateType
      projectTitle: string
      textNotes: string
      allowedFolders: string
      audioFile: File | null
      historyId: string
      projectId?: string | null
      preferredSectionId?: string
      sectionDrafts?: Record<string, string>
      sectionVersions?: Record<string, number>
      sectionAudits?: Record<string, SectionAudit>
      sectionContexts?: Record<string, string>
      readmeDraft?: string
      readmeVersion?: number
      businessMetrics?: ProjectMetrics | null
    },
  ) => {
    const nextSectionDrafts = normalizeSectionDrafts({
      ...createSectionDrafts(result),
      ...(metadata.sectionDrafts ?? {}),
    })
    const nextClarificationDrafts = createClarificationDrafts(result)
    const nextReadmeDraft = metadata.readmeDraft?.trim()
      ? metadata.readmeDraft
      : result.outputs.technical_readme
    const nextActiveSection =
      metadata.preferredSectionId &&
      result.outputs.business_sections.some(
        (section) => section.section_id === metadata.preferredSectionId,
      )
        ? metadata.preferredSectionId
        : (result.outputs.business_sections[0]?.section_id ?? '')

    setProjectResult(result)
    setActiveHistoryId(metadata.historyId)
    setActiveJobTitle(metadata.projectTitle)
    setShowAllSafeFiles(false)
    setDownloadUrls(null)
    sectionDraftsRef.current = nextSectionDrafts
    setSectionDrafts(nextSectionDrafts)
    setSectionAudits(metadata.sectionAudits ?? {})
    sectionContextsRef.current = metadata.sectionContexts ?? {}
    setSectionContexts(metadata.sectionContexts ?? {})
    setClarificationDrafts(nextClarificationDrafts)
    setReadmeDraft(nextReadmeDraft)
    setActiveTab('business')
    setActiveSection(nextActiveSection)
    setBusinessMetrics(metadata.businessMetrics ?? null)
    activeProjectIdRef.current = metadata.projectId ?? null
    sectionVersionsRef.current = { ...(metadata.sectionVersions ?? {}) }
    readmeVersionRef.current = metadata.readmeVersion ?? 0

    return {
      nextSectionDrafts,
      nextReadmeDraft,
    }
  }

  const applyProjectDetail = (detail: ProjectDetail, historyId: string) => {
    applyGeneratedWorkspace(detail.result, {
      repoUrl: detail.summary.repo_url,
      templateType: detail.summary.template_type,
      projectTitle: detail.summary.title || detail.summary.repo_url || 'Proyek',
      textNotes: '',
      allowedFolders: '',
      audioFile: null,
      historyId,
      projectId: detail.summary.id,
      sectionDrafts: detail.section_drafts,
      sectionVersions: detail.section_versions,
      sectionAudits: detail.section_audits,
      sectionContexts: detail.section_contexts,
      readmeDraft: detail.readme_draft,
      readmeVersion: detail.readme_version,
      businessMetrics: detail.business_metrics,
    })
  }

  const persistHistoryDetail = (historyId: string, detail: ProjectDetail) => {
    setHistory((items) =>
      items.map((item) =>
        item.id === historyId
          ? {
              ...buildHistoryItem(detail.summary, detail, {
                id: item.id,
                origin: item.origin ?? 'server',
              }),
              downloadUrls: item.downloadUrls ?? null,
            }
          : item,
      ),
    )
  }

  const saveDraftToServer = async (
    projectId: string,
    sectionId: string,
    content: string,
    version: number,
  ) => {
    const requestToken = workspaceSessionRef.current
    const isActiveRequest = () =>
      mountedRef.current &&
      workspaceSessionRef.current === requestToken &&
      activeProjectIdRef.current === projectId

    const persistSavedDraft = async (saved: { content: string; version: number }) => {
      sectionVersionsRef.current[sectionId] = saved.version
      setHistory((items) =>
        items.map((item) =>
          item.projectId === projectId
            ? {
                ...item,
                sectionVersions: {
                  ...(item.sectionVersions ?? {}),
                  [sectionId]: saved.version,
                },
              }
            : item,
        ),
      )
      await projectCache.putDrafts(
        projectId,
        { [sectionId]: saved.content },
        undefined,
        saved.version,
      )
    }

    try {
      const saved = await saveSectionDraft(projectId, sectionId, content, version)
      if (!isActiveRequest()) return false
      await persistSavedDraft(saved)
      return true
    } catch (error) {
      if (!isActiveRequest()) return false
      if (!(error instanceof ApiClientError) || error.status !== 409) {
        setNotice(DRAFT_SAVE_FAILED_NOTICE)
        return false
      }

      // Reconciler: learn only the conflicted section's latest version, keep the
      // user's text, and retry once. Never replace the whole workspace here.
      const detail = await getProject(projectId).catch(() => null)
      if (!isActiveRequest()) return false
      const latestVersion = detail?.section_versions[sectionId]
      if (latestVersion === undefined) {
        setNotice(DRAFT_CONFLICT_NOTICE)
        return false
      }

      sectionVersionsRef.current[sectionId] = latestVersion
      try {
        const retried = await saveSectionDraft(projectId, sectionId, content, latestVersion)
        if (!isActiveRequest()) return false
        await persistSavedDraft(retried)
        return true
      } catch {
        if (!isActiveRequest()) return false
        setNotice(DRAFT_CONFLICT_NOTICE)
        return false
      }
    }
  }

  const scheduleDraftSave = (projectId: string, sectionId: string, content: string) => {
    const timerKey = `${projectId}:${sectionId}`
    const existingTimer = draftSaveTimersRef.current[timerKey]
    if (existingTimer) clearTimeout(existingTimer)
    // Capture the version with the timer so switching projects cannot swap maps
    // before the debounced request is sent.
    const version = sectionVersionsRef.current[sectionId] ?? 0
    draftSaveTimersRef.current[timerKey] = setTimeout(() => {
      delete draftSaveTimersRef.current[timerKey]
      void saveDraftToServer(projectId, sectionId, content, version)
    }, DRAFT_SAVE_DEBOUNCE_MS)
  }

  const persistSavedReadme = async (projectId: string, content: string, version: number) => {
    readmeVersionRef.current = version
    setHistory((items) =>
      items.map((item) =>
        item.projectId === projectId
          ? { ...item, readmeDraft: content, readmeVersion: version }
          : item,
      ),
    )
    await projectCache.putReadme(projectId, content, version)
  }

  const saveReadmeToServer = async (projectId: string, content: string, version: number) => {
    const requestToken = workspaceSessionRef.current
    const isActiveRequest = () =>
      mountedRef.current &&
      workspaceSessionRef.current === requestToken &&
      activeProjectIdRef.current === projectId

    try {
      const saved = await saveReadmeDraft(projectId, content, version)
      if (!isActiveRequest()) return false
      await persistSavedReadme(projectId, saved.content, saved.version)
      return true
    } catch (error) {
      if (!isActiveRequest()) return false
      if (!(error instanceof ApiClientError) || error.status !== 409) {
        setNotice(DRAFT_SAVE_FAILED_NOTICE)
        return false
      }

      const detail = await getProject(projectId).catch(() => null)
      if (!isActiveRequest()) return false
      const latestVersion = detail?.readme_version
      if (latestVersion === undefined) {
        setNotice(README_CONFLICT_NOTICE)
        return false
      }

      readmeVersionRef.current = latestVersion
      try {
        const retried = await saveReadmeDraft(projectId, content, latestVersion)
        if (!isActiveRequest()) return false
        await persistSavedReadme(projectId, retried.content, retried.version)
        return true
      } catch {
        if (!isActiveRequest()) return false
        setNotice(README_CONFLICT_NOTICE)
        return false
      }
    }
  }

  const scheduleReadmeSave = (projectId: string, content: string) => {
    if (readmeSaveTimerRef.current) clearTimeout(readmeSaveTimerRef.current)
    const version = readmeVersionRef.current
    readmeSaveTimerRef.current = setTimeout(() => {
      readmeSaveTimerRef.current = null
      void saveReadmeToServer(projectId, content, version)
    }, DRAFT_SAVE_DEBOUNCE_MS)
  }

  const handleGenerate = async () => {
    if (isGenerating) return
    const trimmedRepoUrl = repoUrl.trim()
    const trimmedNotes = notes.trim()
    const trimmedFolders = allowedFolders.trim()

    if (!trimmedRepoUrl) {
      setNotice('Masukkan URL repositori GitHub terlebih dahulu.')
      return
    }
    if (audioFile) {
      const audioValidationError = validateAudioFile(audioFile)
      if (audioValidationError) {
        setNotice(audioValidationError)
        return
      }
    }

    const submission = {
      repoUrl: trimmedRepoUrl,
      templateType: template,
      textNotes: trimmedNotes,
      allowedFolders: trimmedFolders,
      audioFile,
    }
    const submissionMetrics = hasMetricsContent(projectMetrics) ? projectMetrics : null
    const usesSyncGeneration = isMockApi || Boolean(audioFile)

    generationAbortRef.current?.abort()
    const controller = new AbortController()
    generationAbortRef.current = controller

    const requestToken = ++workspaceSessionRef.current
    exportLockRef.current = null
    exportIdempotencyKeyRef.current = null
    setIsExporting(false)
    setIsSubmittingClarification(false)
    setNotice('')
    setDownloadUrls(null)
    setJobStatus(null)
    setSyncGenerationNotice(!isMockApi && audioFile ? AUDIO_SYNC_NOTICE : '')
    setIsGenerating(true)
    let failurePhase: 'create' | 'status' | 'detail' = 'create'
    try {
      let result: ProjectResult
      let projectTitle = deriveProjectTitle(trimmedRepoUrl)
      let projectRepoUrl = trimmedRepoUrl
      let projectTemplate = template
      let serverSectionDrafts: Record<string, string> | undefined
      let serverSectionVersions: Record<string, number> | undefined
      let serverReadmeDraft: string | undefined
      let serverReadmeVersion: number | undefined
      let serverProjectId: string | undefined
      let serverJobId: string | undefined
      let generatedBusinessMetrics: ProjectMetrics | null = null

      if (usesSyncGeneration) {
        result = await generateProject(submission)
      } else {
        const fingerprint = buildSubmissionFingerprint({
          ...submission,
          metrics: submissionMetrics,
        })
        if (submissionKeyRef.current?.fingerprint !== fingerprint) {
          submissionKeyRef.current = { fingerprint, key: createIdempotencyKey() }
        }
        const idempotencyKey = submissionKeyRef.current.key
        const created = await createProject(
          {
            repoUrl: trimmedRepoUrl,
            templateType: template,
            textNotes: trimmedNotes,
            allowedFolders: trimmedFolders,
            metrics: submissionMetrics,
          },
          idempotencyKey,
        )
        failurePhase = 'status'
        const finalStatus = await pollJob(
          created.job_id,
          (status) => {
            if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
            setJobStatus(status)
          },
          controller.signal,
        )
        if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
        if (finalStatus.status !== 'COMPLETED' || !finalStatus.result_available) {
          submissionKeyRef.current = null
          setJobStatus(null)
          setPage('create')
          setNotice(JOB_FAILED_NOTICE)
          return
        }

        failurePhase = 'detail'
        const detail = await getProject(finalStatus.project_id || created.project_id)
        if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
        result = detail.result
        projectTitle = detail.summary.title || projectTitle
        projectRepoUrl = detail.summary.repo_url || projectRepoUrl
        projectTemplate = detail.summary.template_type
        serverSectionDrafts = detail.section_drafts
        serverSectionVersions = detail.section_versions
        serverReadmeDraft = detail.readme_draft
        serverReadmeVersion = detail.readme_version
        serverProjectId = detail.summary.id
        serverJobId = finalStatus.job_id || created.job_id
        generatedBusinessMetrics = detail.business_metrics
        await projectCache.putDetail(detail)
      }
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return

      const historyId = `${result.job_id}-${Date.now()}`
      const { nextSectionDrafts, nextReadmeDraft } = applyGeneratedWorkspace(result, {
        repoUrl: projectRepoUrl,
        templateType: projectTemplate,
        projectTitle,
        textNotes: trimmedNotes,
        allowedFolders: trimmedFolders,
        audioFile,
        historyId,
        projectId: serverProjectId ?? null,
        sectionDrafts: serverSectionDrafts,
        sectionVersions: serverSectionVersions,
        readmeDraft: serverReadmeDraft,
        readmeVersion: serverReadmeVersion,
        businessMetrics: generatedBusinessMetrics,
      })

      const newHistoryItem: HistoryItem = {
        id: historyId,
        projectId: serverProjectId,
        jobId: serverJobId ?? result.job_id,
        jobStatus: 'COMPLETED',
        origin: 'local',
        hasDetail: true,
        projectTitle,
        repoUrl: projectRepoUrl,
        templateType: projectTemplate,
        status: computeHistoryStatus(result, nextSectionDrafts),
        updatedAt: formatSessionTimestamp(),
        result,
        downloadUrls: null,
        sectionDrafts: nextSectionDrafts,
        sectionVersions: serverSectionVersions,
        readmeDraft: nextReadmeDraft,
        readmeVersion: serverReadmeVersion,
        textNotes: trimmedNotes,
        allowedFolders: trimmedFolders,
        audioFile,
        businessMetrics: generatedBusinessMetrics,
      }

      setHistory((items) => [newHistoryItem, ...items])
      setNotifications((items) => [
        ...buildGenerateNotifications(result, projectTitle, historyId),
        ...items,
      ])
      submissionKeyRef.current = null
      setJobStatus(null)
      setPage('workspace')
    } catch (error) {
      if (controller.signal.aborted) return
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      setJobStatus(null)
      setPage('create')
      setNotice(describeAsyncFailure(error, failurePhase))
    } finally {
      if (generationAbortRef.current === controller) generationAbortRef.current = null
      if (mountedRef.current && workspaceSessionRef.current === requestToken) {
        setIsGenerating(false)
      }
    }
  }

  const handleSectionDraftChange = (sectionId: string, value: string) => {
    const nextDrafts = { ...sectionDrafts, [sectionId]: value }
    sectionDraftsRef.current = nextDrafts
    const nextAudits = sectionAudits[sectionId]
      ? { ...sectionAudits, [sectionId]: { ...sectionAudits[sectionId], fresh: false } }
      : sectionAudits
    setSectionDrafts(nextDrafts)
    setSectionAudits(nextAudits)
    if (activeHistoryId) {
      const timestamp = formatSessionTimestamp()
      setHistory((items) =>
        items.map((item) =>
          item.id === activeHistoryId
            ? {
                ...item,
                sectionDrafts: nextDrafts,
                sectionAudits: nextAudits,
                hasDetail: true,
                status: computeHistoryStatus(item.result, nextDrafts, Boolean(item.downloadUrls)),
                updatedAt: timestamp,
              }
            : item,
        ),
      )
    }
    const projectId = activeProjectIdRef.current
    if (!isMockApi && projectId && activeHistoryId) {
      void projectCache.putDrafts(projectId, { [sectionId]: value })
      scheduleDraftSave(projectId, sectionId, value)
    }
  }

  const saveContextToServer = async (
    projectId: string,
    sectionId: string,
    context: string,
  ): Promise<boolean> => {
    try {
      await saveSectionContext(projectId, sectionId, context)
      return true
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Konteks bagian gagal disimpan.')
      return false
    }
  }

  const scheduleContextSave = (projectId: string, sectionId: string, context: string) => {
    const timerKey = `${projectId}:${sectionId}`
    const existing = contextSaveTimersRef.current[timerKey]
    if (existing) clearTimeout(existing)
    contextSaveTimersRef.current[timerKey] = setTimeout(() => {
      delete contextSaveTimersRef.current[timerKey]
      void saveContextToServer(projectId, sectionId, context)
    }, DRAFT_SAVE_DEBOUNCE_MS)
  }

  const handleSectionContextChange = (sectionId: string, value: string) => {
    const next = { ...sectionContexts, [sectionId]: value }
    sectionContextsRef.current = next
    setSectionContexts(next)
    if (activeHistoryId) {
      setHistory((items) =>
        items.map((item) =>
          item.id === activeHistoryId
            ? {
                ...item,
                sectionContexts: next,
                updatedAt: formatSessionTimestamp(),
              }
            : item,
        ),
      )
    }
    const projectId = activeProjectIdRef.current
    if (!isMockApi && projectId) {
      scheduleContextSave(projectId, sectionId, value)
    }
  }

  const handleRewriteSection = async (sectionId: string) => {
    if (isRewriting) return
    if (isMockApi) {
      setNotice('Mode demo: tulis ulang AI tersedia setelah API backend diaktifkan.')
      return
    }
    const projectId = activeProjectIdRef.current
    if (!projectId) {
      setNotice('Simpan proyek ke server sebelum menulis ulang.')
      return
    }
    const section = projectResult.outputs.business_sections.find(
      (candidate) => candidate.section_id === sectionId,
    )
    if (!section) return
    const content = sectionDraftsRef.current[sectionId] ?? section.content
    if (!content.trim()) {
      setNotice('Isi bagian terlebih dahulu sebelum menulis ulang.')
      return
    }

    const timerKey = `${projectId}:${sectionId}`
    const timer = contextSaveTimersRef.current[timerKey]
    if (timer) {
      clearTimeout(timer)
      delete contextSaveTimersRef.current[timerKey]
    }

    setIsRewriting(true)
    try {
      const saved = await flushSectionDraft(projectId, sectionId, content)
      if (!saved) return
      const contextSaved = await saveContextToServer(
        projectId,
        sectionId,
        sectionContextsRef.current[sectionId] ?? '',
      )
      if (!contextSaved) return
      const result = await rewriteSection(projectId, sectionId)
      setRewritePreview({ sectionId: result.section_id || sectionId, content: result.content })
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Bagian gagal ditulis ulang.')
    } finally {
      setIsRewriting(false)
    }
  }

  const applyRewritePreview = () => {
    const preview = rewritePreview
    if (!preview) return
    setRewritePreview(null)
    handleSectionDraftChange(preview.sectionId, preview.content)
    if (!isMockApi) {
      void handleAuditSections([preview.sectionId], { [preview.sectionId]: preview.content })
    }
  }

  const handleReadmeChange = (value: string) => {
    setReadmeDraft(value)
    if (activeHistoryId) {
      setHistory((items) =>
        items.map((item) =>
          item.id === activeHistoryId
            ? {
                ...item,
                readmeDraft: value,
                updatedAt: formatSessionTimestamp(),
              }
            : item,
        ),
      )
    }
    const projectId = activeProjectIdRef.current
    if (!isMockApi && projectId) {
      void projectCache.putReadme(projectId, value, readmeVersionRef.current)
      scheduleReadmeSave(projectId, value)
    }
  }

  const flushSectionDraft = async (
    projectId: string,
    sectionId: string,
    content: string,
  ): Promise<boolean> => {
    const timerKey = `${projectId}:${sectionId}`
    const timer = draftSaveTimersRef.current[timerKey]
    if (timer) {
      clearTimeout(timer)
      delete draftSaveTimersRef.current[timerKey]
    }
    const version = sectionVersionsRef.current[sectionId] ?? 0
    return saveDraftToServer(projectId, sectionId, content, version)
  }

  const flushReadmeDraft = async (projectId: string): Promise<boolean> => {
    if (readmeSaveTimerRef.current) {
      clearTimeout(readmeSaveTimerRef.current)
      readmeSaveTimerRef.current = null
    }
    return saveReadmeToServer(projectId, readmeDraft, readmeVersionRef.current)
  }

  const flushAllDrafts = async (projectId: string): Promise<boolean> => {
    const readmeSaved = await flushReadmeDraft(projectId)
    if (!readmeSaved) return false
    for (const section of projectResult.outputs.business_sections) {
      const content = sectionDraftsRef.current[section.section_id] ?? section.content
      const saved = await flushSectionDraft(projectId, section.section_id, content)
      if (!saved) return false
    }
    return true
  }

  const handleAuditSections = async (
    sectionIds?: string[],
    overrides?: Record<string, string>,
  ): Promise<Record<string, SectionAudit> | null> => {
    if (isAuditing || isExporting) return null
    if (isMockApi) {
      setNotice('Mode demo: audit bagian tersedia setelah API backend diaktifkan.')
      return null
    }
    const projectId = activeProjectIdRef.current
    if (!projectId) {
      setNotice('Simpan proyek ke server sebelum menjalankan audit.')
      return null
    }

    const targets =
      sectionIds ?? projectResult.outputs.business_sections.map((section) => section.section_id)
    const auditedContents: Record<string, string> = {}
    setIsAuditing(true)
    try {
      for (const sectionId of targets) {
        const section = projectResult.outputs.business_sections.find(
          (candidate) => candidate.section_id === sectionId,
        )
        if (!section) continue
        const content =
          overrides?.[sectionId] ?? sectionDraftsRef.current[sectionId] ?? section.content
        auditedContents[sectionId] = content
        const saved = await flushSectionDraft(projectId, sectionId, content)
        if (!saved) return null
      }

      const audits = await auditProjectSections(projectId, sectionIds)
      const nextAudits = { ...sectionAudits }
      for (const audit of audits) {
        const changed =
          sectionDraftsRef.current[audit.section_id] !== auditedContents[audit.section_id]
        nextAudits[audit.section_id] = changed ? { ...audit, fresh: false } : audit
      }
      setSectionAudits(nextAudits)
      if (activeHistoryId) {
        setHistory((items) =>
          items.map((item) =>
            item.id === activeHistoryId
              ? { ...item, sectionAudits: nextAudits, updatedAt: formatSessionTimestamp() }
              : item,
          ),
        )
      }
      return nextAudits
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Audit bagian gagal dijalankan.')
      return null
    } finally {
      setIsAuditing(false)
    }
  }

  const handleAuditSection = (sectionId: string) => {
    void handleAuditSections([sectionId])
  }

  const handleAuditAll = () => {
    void handleAuditSections()
  }

  const handleQuickFix = (sectionId: string, clarification: string) => {
    const trimmed = clarification.trim()
    if (!trimmed) {
      setNotice('Isi jawaban klarifikasi terlebih dahulu.')
      return
    }
    const section = projectResult.outputs.business_sections.find(
      (candidate) => candidate.section_id === sectionId,
    )
    if (!section) return
    const nextDraft = appendClarificationBlock(sectionDrafts[sectionId] ?? section.content, trimmed)
    setClarificationDrafts((current) => ({ ...current, [sectionId]: '' }))
    handleSectionDraftChange(sectionId, nextDraft)
    if (isMockApi) {
      setNotice('Mode demo: klarifikasi diterapkan ke draf. Audit aktif di mode API.')
      return
    }
    void handleAuditSections([sectionId], { [sectionId]: nextDraft })
  }

  const performExport = async (
    projectId: string,
    audits: Record<string, SectionAudit>,
    acknowledgeUnverified: boolean,
  ) => {
    const requestToken = workspaceSessionRef.current
    const existingKey = exportIdempotencyKeyRef.current
    const idempotencyKey =
      existingKey?.projectId === projectId ? existingKey.key : createIdempotencyKey()
    exportIdempotencyKeyRef.current = { projectId, key: idempotencyKey }
    setNotice('')
    setDownloadUrls(null)
    try {
      const downloadUrls = await createExport(projectId, {
        acknowledgeUnverified,
        idempotencyKey,
      })
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      exportIdempotencyKeyRef.current = null

      setDownloadUrls(downloadUrls)
      const timestamp = formatSessionTimestamp()
      if (activeHistoryId) {
        setHistory((items) =>
          items.map((item) =>
            item.id === activeHistoryId
              ? {
                  ...item,
                  status: 'Diekspor',
                  updatedAt: timestamp,
                  downloadUrls,
                  sectionDrafts: { ...sectionDrafts },
                  sectionAudits: { ...audits },
                  readmeDraft,
                }
              : item,
          ),
        )
      }
      setNotifications((items) => [
        {
          id: `${projectResult.job_id}-export-${Date.now()}`,
          title: `Ekspor selesai · ${activeJobTitle}`,
          message: 'Proposal PDF dan README.md telah disiapkan untuk diunduh.',
          time: timestamp,
          kind: 'document',
          unread: true,
          destination: 'workspace',
          historyId: activeHistoryId ?? undefined,
        },
        ...items,
      ])

      setNotice('Dokumen final siap diunduh.')
    } catch (error) {
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      setNotice(error instanceof Error ? error.message : 'Dokumen gagal diekspor.')
    }
  }

  const handleExport = async () => {
    if (exportLockRef.current || isExporting || isSubmittingClarification || isAuditing) return
    if (isMockApi) {
      setNotice('Mode demo: ekspor tersedia setelah API backend diaktifkan.')
      return
    }
    const projectId = activeProjectIdRef.current
    if (!projectId) {
      setNotice('Simpan proyek ke server sebelum mengekspor dokumen.')
      return
    }

    const lock = Symbol('export')
    exportLockRef.current = lock
    setIsExporting(true)
    try {
      const flushed = await flushAllDrafts(projectId)
      if (!flushed) return
      const sectionIds = projectResult.outputs.business_sections.map(
        (section) => section.section_id,
      )
      let audits = sectionAudits
      if (sectionIds.some((sectionId) => !isSectionAuditPassed(audits[sectionId]))) {
        const audited = await handleAuditSections()
        if (!audited) return
        audits = audited
      }
      const failingSections = sectionIds.filter(
        (sectionId) => !isSectionAuditPassed(audits[sectionId]),
      )
      if (failingSections.length > 0) {
        setActiveSection(failingSections[0])
        setPendingExportWarning(failingSections)
        return
      }
      await performExport(projectId, audits, false)
    } finally {
      if (exportLockRef.current === lock) {
        exportLockRef.current = null
        if (mountedRef.current) setIsExporting(false)
      }
    }
  }

  const confirmUnverifiedExport = () => {
    if (exportLockRef.current) return
    const projectId = activeProjectIdRef.current
    const sections = pendingExportWarning
    setPendingExportWarning(null)
    if (!projectId || !sections) return
    const lock = Symbol('export')
    exportLockRef.current = lock
    setIsExporting(true)
    void performExport(projectId, sectionAudits, true).finally(() => {
      if (exportLockRef.current === lock) {
        exportLockRef.current = null
        if (mountedRef.current) setIsExporting(false)
      }
    })
  }

  const openHistoryItemLocally = (item: HistoryItem) => {
    workspaceSessionRef.current += 1
    exportLockRef.current = null
    exportIdempotencyKeyRef.current = null
    setIsExporting(false)
    setIsSubmittingClarification(false)
    setProjectResult(item.result)
    setActiveHistoryId(item.id)
    activeProjectIdRef.current = item.projectId ?? null
    sectionVersionsRef.current = { ...(item.sectionVersions ?? {}) }
    setActiveJobTitle(item.projectTitle)
    const nextDrafts = normalizeSectionDrafts(
      item.sectionDrafts ?? createSectionDrafts(item.result),
    )
    sectionDraftsRef.current = nextDrafts
    setSectionDrafts(nextDrafts)
    setSectionAudits(item.sectionAudits ?? {})
    sectionContextsRef.current = item.sectionContexts ?? {}
    setSectionContexts(item.sectionContexts ?? {})
    setClarificationDrafts(createClarificationDrafts(item.result))
    setReadmeDraft(item.readmeDraft ?? item.result.outputs.technical_readme)
    readmeVersionRef.current = item.readmeVersion ?? 0
    setBusinessMetrics(item.businessMetrics ?? null)
    setDownloadUrls(item.downloadUrls ?? null)
    setShowAllSafeFiles(false)
    setActiveTab('business')
    setActiveSection(item.result.outputs.business_sections[0]?.section_id ?? '')
    setNotice('')
    setPage('workspace')
  }

  const openHistoryItemFromServer = async (item: HistoryItem) => {
    const projectId = item.projectId
    if (!projectId) {
      openHistoryItemLocally(item)
      return
    }
    if (openingHistoryRef.current) return
    openingHistoryRef.current = true

    const requestToken = ++workspaceSessionRef.current
    const isPendingJob =
      (item.jobStatus === 'QUEUED' || item.jobStatus === 'RUNNING') && Boolean(item.jobId)
    let controller: AbortController | null = null
    exportLockRef.current = null
    exportIdempotencyKeyRef.current = null
    setIsExporting(false)
    setIsSubmittingClarification(false)
    setNotice('')
    try {
      if (isPendingJob && item.jobId) {
        controller = new AbortController()
        generationAbortRef.current = controller
        setSyncGenerationNotice('')
        setJobStatus(null)
        setIsGenerating(true)
        const finalStatus = await pollJob(
          item.jobId,
          (status) => {
            if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
            setJobStatus(status)
          },
          controller.signal,
        )
        if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
        setIsGenerating(false)
        setJobStatus(null)
        if (finalStatus.status !== 'COMPLETED' || !finalStatus.result_available) {
          setNotice(
            finalStatus.status === 'FAILED' ? JOB_FAILED_NOTICE : PROJECT_OPEN_FAILED_NOTICE,
          )
          return
        }
      }

      const detail = await getProject(projectId)
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      await projectCache.putDetail(detail)
      applyProjectDetail(detail, item.id)
      persistHistoryDetail(item.id, detail)
      setPage('workspace')
    } catch (error) {
      if (controller?.signal.aborted) return
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      const cachedDetail = await projectCache.getDetail(projectId)
      if (!mountedRef.current || workspaceSessionRef.current !== requestToken) return
      if (cachedDetail) {
        applyProjectDetail(cachedDetail, item.id)
        persistHistoryDetail(item.id, cachedDetail)
        setPage('workspace')
        return
      }
      setNotice(
        error instanceof ApiClientError && error.status === 401
          ? SESSION_EXPIRED_NOTICE
          : PROJECT_OPEN_FAILED_NOTICE,
      )
    } finally {
      if (controller) {
        if (generationAbortRef.current === controller) generationAbortRef.current = null
        if (mountedRef.current && workspaceSessionRef.current === requestToken) {
          setIsGenerating(false)
          setJobStatus(null)
        }
      }
      openingHistoryRef.current = false
    }
  }

  const openHistoryItem = (item: HistoryItem) => {
    if (openingHistoryRef.current) return
    if (isGenerating) cancelGeneration()
    const canOpenLocally =
      isMockApi ||
      !item.projectId ||
      ((item.origin ?? 'local') === 'local' && item.hasDetail !== false)
    if (canOpenLocally) {
      openHistoryItemLocally(item)
      return
    }
    void openHistoryItemFromServer(item)
  }

  const openNotification = (notification: AppNotification) => {
    if (isGenerating) cancelGeneration()
    setNotifications((items) =>
      items.map((item) => (item.id === notification.id ? { ...item, unread: false } : item)),
    )
    if (notification.destination === 'workspace') {
      const targetHistory = notification.historyId
        ? history.find((item) => item.id === notification.historyId)
        : undefined
      if (targetHistory) {
        openHistoryItem(targetHistory)
        return
      }
      workspaceSessionRef.current += 1
      exportLockRef.current = null
      exportIdempotencyKeyRef.current = null
      setIsExporting(false)
      setIsSubmittingClarification(false)
      setNotice('')
      setPage('workspace')
      return
    }
    navigateTo(notification.destination)
  }

  const markAllNotificationsRead = () => {
    setNotifications((items) => items.map((item) => ({ ...item, unread: false })))
  }

  const activeView = isGenerating ? (
    <GeneratingView
      hasAudio={Boolean(audioFile)}
      isGenerating={isGenerating}
      jobStatus={jobStatus}
      simulateProgress={isMockApi}
      syncNotice={syncGenerationNotice}
      unreadCount={unreadNotifications}
      profileImageUrl={profileImageUrl}
      theme={theme}
      onThemeChange={setTheme}
      plan={shellPlan}
      profileName={profileName}
      onNavigate={navigateTo}
      onProfileImageError={handleProfileImageError}
    />
  ) : page === 'workspace' ? (
    <WorkspaceView
      projectResult={projectResult}
      businessMetrics={businessMetrics}
      activeTab={activeTab}
      activeSection={activeSection}
      sectionDrafts={sectionDrafts}
      clarificationDrafts={clarificationDrafts}
      readmeDraft={readmeDraft}
      showAllSafeFiles={showAllSafeFiles}
      isExporting={isExporting}
      isSubmittingClarification={isSubmittingClarification}
      isAuditing={isAuditing}
      isRewriting={isRewriting}
      sectionAudits={sectionAudits}
      sectionContexts={sectionContexts}
      downloadUrls={downloadUrls}
      notice={notice}
      unreadCount={unreadNotifications}
      profileImageUrl={profileImageUrl}
      theme={theme}
      onThemeChange={setTheme}
      plan={shellPlan}
      profileName={profileName}
      onNavigate={navigateTo}
      onProfileImageError={handleProfileImageError}
      onTabChange={setActiveTab}
      onSectionSelect={setActiveSection}
      onSectionDraftChange={handleSectionDraftChange}
      onClarificationDraftChange={(sectionId, value) =>
        setClarificationDrafts((drafts) => ({ ...drafts, [sectionId]: value }))
      }
      onReadmeChange={handleReadmeChange}
      isApiMode={!isMockApi}
      onToggleSafeFiles={() => setShowAllSafeFiles((expanded) => !expanded)}
      onExport={() => void handleExport()}
      onAuditSection={handleAuditSection}
      onAuditAll={handleAuditAll}
      onQuickFix={handleQuickFix}
      onSectionContextChange={handleSectionContextChange}
      onRewriteSection={handleRewriteSection}
      onNoticeChange={setNotice}
    />
  ) : page === 'create' ? (
    <CreateProjectView
      repoUrl={repoUrl}
      allowedFolders={allowedFolders}
      template={template}
      audioFile={audioFile}
      notes={notes}
      metrics={projectMetrics}
      notice={notice}
      isRecording={isRecording}
      isPreparingRecording={isPreparingRecording}
      isGenerating={isGenerating}
      unreadCount={unreadNotifications}
      profileImageUrl={profileImageUrl}
      theme={theme}
      onThemeChange={setTheme}
      plan={shellPlan}
      profileName={profileName}
      onRepoUrlChange={setRepoUrl}
      onAllowedFoldersChange={setAllowedFolders}
      onTemplateChange={setTemplate}
      onAudioFileSelect={handleAudioFileSelect}
      onNotesChange={setNotes}
      onMetricsChange={setProjectMetrics}
      onStartRecording={() => void startAudioRecording()}
      onStopRecording={stopAudioRecording}
      onGenerate={() => void handleGenerate()}
      onNavigate={navigateTo}
      onProfileImageError={handleProfileImageError}
    />
  ) : page === 'dashboard' ? (
    <OverviewView
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      history={history}
      notifications={notifications}
      unreadCount={unreadNotifications}
      selectedPlan={selectedPlan}
      theme={theme}
      isMockApi={isMockApi}
      onNavigate={navigateTo}
      onThemeChange={setTheme}
      onOpenHistoryItem={openHistoryItem}
      onOpenNotification={openNotification}
      onProfileImageError={handleProfileImageError}
    />
  ) : (
    <PortalViews
      page={page}
      theme={theme}
      selectedPlan={selectedPlan}
      billingPlans={billingPlans}
      billingStatus={billingStatus}
      isApiMode={!isMockApi}
      isBillingBusy={isBillingBusy}
      subscriptionsEnabled={subscriptionsEnabled}
      onCheckout={(plan, mode) => void handleCheckout(plan, mode)}
      onCancel={() => void handleCancelSubscription()}
      profileName={profileName}
      profileEmail={profileEmail}
      profileRole={profileRole}
      profileImageUrl={profileImageUrl}
      notifications={notifications}
      history={history}
      notice={notice}
      onNavigate={navigateTo}
      onThemeChange={setTheme}
      onPlanSelect={setSelectedPlan}
      onOpenNotification={openNotification}
      onMarkAllNotificationsRead={markAllNotificationsRead}
      onOpenHistoryItem={openHistoryItem}
      onProfileNameChange={setProfileNameDraft}
      onProfileEmailChange={setProfileEmailDraft}
      onProfileRoleChange={setProfileRole}
      onProfileImageChange={handleProfileImageChange}
      onProfileImageError={handleProfileImageError}
      onProfileSave={() => setNotice('Perubahan profil tersimpan di sesi prototype.')}
      onNoticeChange={setNotice}
    />
  )

  return (
    <>
      {activeView}
      <Dialog
        open={rewritePreview !== null}
        onOpenChange={(open) => {
          if (!open) setRewritePreview(null)
        }}
      >
        <DialogContent className="rewrite-preview-dialog sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Pratinjau tulis ulang AI</DialogTitle>
            <DialogDescription>
              Periksa hasilnya. Draf saat ini belum berubah sampai Anda menekan Terapkan.
            </DialogDescription>
          </DialogHeader>
          <div className="max-h-[50vh] overflow-y-auto rounded-md border border-border p-3">
            <MarkdownPreview content={rewritePreview?.content ?? ''} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRewritePreview(null)}>
              Batal
            </Button>
            <Button className="apply-rewrite-button" onClick={applyRewritePreview}>
              Terapkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog
        open={pendingExportWarning !== null}
        onOpenChange={(open) => {
          if (!open) setPendingExportWarning(null)
        }}
      >
        <DialogContent className="export-warning-dialog sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Ekspor dokumen belum terverifikasi?</DialogTitle>
            <DialogDescription>
              Bagian berikut belum lulus audit. Dokumen tetap dapat diekspor, tetapi klaim di bagian
              tersebut belum terverifikasi.
            </DialogDescription>
          </DialogHeader>
          <ul className="ml-5 list-disc space-y-1 text-sm text-muted-foreground">
            {(pendingExportWarning ?? []).map((sectionId) => (
              <li key={sectionId}>{formatSectionRef(sectionId)}</li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPendingExportWarning(null)}>
              Batal
            </Button>
            <Button className="export-anyway-button" onClick={confirmUnverifiedExport}>
              Tetap ekspor
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

export default App
