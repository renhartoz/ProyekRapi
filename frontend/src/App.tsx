import { useEffect, useRef, useState, type PointerEvent, type ChangeEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import pageAwalanCircuit from './assets/page-awalan-circuit.svg'
import pageAwalanLogoNavy from './assets/page-awalan-logo.png'
import pageAwalanLogoSky from './assets/page-awalan-logo-sky.png'
import { buildClarificationNotes } from './lib/projectHelpers'
import mockResult from './mocks/projectResult'
import { exportProject, generateProject, isMockApi } from './services/projectApi'
import type { ExportProjectResult, ProjectResult, TemplateType } from './types'
import {
  ArrowRight,
  AudioLines,
  Bell,
  Check,
  CheckCheck,
  CircleAlert,
  Download,
  FileCode2,
  FileText,
  FolderGit,
  FolderLock,
  History,
  Info,
  LayoutDashboard,
  LayoutTemplate,
  LoaderCircle,
  LockKeyhole,
  CircleUserRound,
  Mic,
  CreditCard,
  ShieldCheck,
  Settings,
  Sparkles,
  Square,
  Sun,
  Moon,
  Upload,
  X,
} from 'lucide-react'
import './App.css'

const MAX_AUDIO_BYTES = 25 * 1024 * 1024
const DOWNLOAD_URL_REVOKE_DELAY_MS = 1_000

type Page = 'landing' | 'dashboard' | 'create' | 'plans' | 'notifications' | 'history' | 'settings' | 'profile' | 'workspace'
type Theme = 'light' | 'dark'
type DocumentTab = 'technical' | 'business'
type Plan = 'project' | 'monthly'

interface AppNotification {
  id: string
  title: string
  message: string
  time: string
  kind: 'review' | 'security' | 'document'
  unread: boolean
  destination: 'workspace' | 'history'
}

interface AppHeaderProps {
  activePage: Page
  onNavigate: (page: Page) => void
  unreadCount?: number
  logoSrc: string
  profileImageUrl: string
}

function audioBufferToWav(audioBuffer: AudioBuffer): Blob {
  const channelCount = audioBuffer.numberOfChannels
  const bytesPerSample = 2
  const dataSize = audioBuffer.length * channelCount * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)
  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, audioBuffer.sampleRate, true)
  view.setUint32(28, audioBuffer.sampleRate * channelCount * bytesPerSample, true)
  view.setUint16(32, channelCount * bytesPerSample, true)
  view.setUint16(34, bytesPerSample * 8, true)
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  const channels = Array.from(
    { length: channelCount },
    (_, channel) => audioBuffer.getChannelData(channel),
  )
  let offset = 44
  for (let frame = 0; frame < audioBuffer.length; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const sample = Math.max(-1, Math.min(1, channels[channel][frame]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += bytesPerSample
    }
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

async function convertRecordingToWav(recording: Blob): Promise<File> {
  const audioContext = new AudioContext()
  try {
    const audioBuffer = await audioContext.decodeAudioData(await recording.arrayBuffer())
    const wav = audioBufferToWav(audioBuffer)
    if (wav.size > MAX_AUDIO_BYTES) {
      throw new Error('Rekaman melebihi batas 25 MB setelah dikonversi ke WAV. Rekam memo yang lebih singkat.')
    }
    return new File([wav], 'memo-suara.wav', { type: 'audio/wav' })
  } finally {
    await audioContext.close()
  }
}

async function downloadFile(url: string, filename: string): Promise<void> {
  let response: Response
  try {
    response = await fetch(url)
  } catch {
    throw new Error(`Berkas ${filename} tidak dapat diunduh. Periksa koneksi ke backend.`)
  }
  if (!response.ok) {
    throw new Error(`Berkas ${filename} gagal diunduh (${response.status}).`)
  }

  const objectUrl = URL.createObjectURL(await response.blob())
  const link = document.createElement('a')
  link.href = objectUrl
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), DOWNLOAD_URL_REVOKE_DELAY_MS)
}

const templates = [
  { id: 'GEMASTIK', title: 'GEMASTIK', description: 'Proposal kompetisi nasional', icon: LayoutTemplate },
  { id: 'NASA_SPACE_APPS', title: 'NASA Space Apps', description: 'Format inovasi & dampak', icon: Sparkles },
  { id: 'CLIENT_HANDOVER', title: 'Client Handover', description: 'Dokumentasi serah-terima', icon: FileText },
] satisfies { id: TemplateType; title: string; description: string; icon: LucideIcon }[]

const navigationItems = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'create', label: 'Buat Dokumen', icon: FileText },
  { id: 'plans', label: 'Paket', icon: CreditCard },
  { id: 'history', label: 'Riwayat', icon: History },
] satisfies { id: Page; label: string; icon: LucideIcon }[]

const featureCards = [
  { id: 'create', title: 'Buat Dokumen', label: 'GENERASI AI', description: 'Ubah repositori GitHub dan konteks proyek menjadi README serta proposal.', icon: FileCode2 },
  { id: 'history', title: 'Riwayat', label: 'ARSIP PROYEK', description: 'Buka kembali draf, lanjutkan tinjauan, dan temukan dokumen sebelumnya.', icon: History },
  { id: 'profile', title: 'Profil', label: 'AKUN ANDA', description: 'Atur nama tampilan, email, serta informasi peran atau organisasi.', icon: CircleUserRound },
] satisfies { id: Page; title: string; label: string; description: string; icon: LucideIcon }[]

function AppHeader({ activePage, onNavigate, unreadCount = 0, logoSrc, profileImageUrl }: AppHeaderProps) {
  return (
    <header className="app-header app-shell-header">
      <button className="brand" type="button" aria-label="ProyekRapi beranda" onClick={() => onNavigate('dashboard')}>
        <span className="brand-mark rainbow-interactive" aria-hidden="true"><img src={logoSrc} alt="" /></span>
        <span className="brand-name">Proyek<span>Rapi</span></span>
      </button>
      <nav className="app-navigation" aria-label="Navigasi utama">
        {navigationItems.map((item) => {
          const Icon = item.icon
          return (
            <button
              className={`top-nav-item rainbow-interactive ${activePage === item.id ? 'active' : ''}`}
              type="button"
              key={item.id}
              onClick={() => onNavigate(item.id)}
            >
              <Icon size={15} />
              {item.label}
            </button>
          )
        })}
      </nav>
      <div className="header-account-actions">
        <button className={`notification-button rainbow-interactive ${activePage === 'notifications' ? 'active' : ''}`} type="button" onClick={() => onNavigate('notifications')} aria-label={`Buka notifikasi, ${unreadCount} belum dibaca`}>
          <Bell size={17} />
          {unreadCount > 0 && <span className="notification-indicator">{unreadCount}</span>}
        </button>
        <button className={`notification-button settings-button rainbow-interactive ${activePage === 'settings' ? 'active' : ''}`} type="button" onClick={() => onNavigate('settings')} aria-label="Buka pengaturan">
          <Settings size={17} />
        </button>
        <button className={`avatar-button rainbow-interactive ${activePage === 'profile' ? 'active' : ''}`} type="button" onClick={() => onNavigate('profile')} aria-label="Buka profil">
          {profileImageUrl ? <img src={profileImageUrl} alt="" /> : 'P'}
        </button>
      </div>
    </header>
  )
}

function App() {
  const [view, setView] = useState<'setup' | 'workspace'>('setup')
  const [page, setPage] = useState<Page>('landing')
  const [theme, setTheme] = useState<Theme>(() => (
    window.localStorage.getItem('proyeksi-rapi-theme') === 'light' ? 'light' : 'dark'
  ))
  const [template, setTemplate] = useState<TemplateType>('GEMASTIK')
  const [repoUrl, setRepoUrl] = useState('')
  const [notes, setNotes] = useState('')
  const [allowedFolders, setAllowedFolders] = useState('')
  const [audioFile, setAudioFile] = useState<File | null>(null)
  const [isRecording, setIsRecording] = useState(false)
  const [isPreparingRecording, setIsPreparingRecording] = useState(false)
  const [isGenerating, setIsGenerating] = useState(false)
  const [isExporting, setIsExporting] = useState(false)
  const [isSubmittingClarification, setIsSubmittingClarification] = useState(false)
  const [downloadUrls, setDownloadUrls] = useState<ExportProjectResult['download_urls'] | null>(null)
  const [projectResult, setProjectResult] = useState<ProjectResult>(mockResult)
  const [showAllSafeFiles, setShowAllSafeFiles] = useState(false)
  const [activeTab, setActiveTab] = useState<DocumentTab>('business')
  const [activeSection, setActiveSection] = useState('sec_1')
  const [sectionDrafts, setSectionDrafts] = useState<Record<string, string>>(
    Object.fromEntries(mockResult.outputs.business_sections.map((section) => [section.section_id, section.content]))
  )
  const [clarificationDrafts, setClarificationDrafts] = useState<Record<string, string>>(
    Object.fromEntries(mockResult.outputs.business_sections
      .filter((section) => section.mode === 'NEEDS_INPUT')
      .map((section) => [section.section_id, '']))
  )
  const [readmeDraft, setReadmeDraft] = useState(mockResult.outputs.technical_readme)
  const [notice, setNotice] = useState('')
  const [selectedPlan, setSelectedPlan] = useState<Plan>('project')
  const [profileName, setProfileName] = useState('Pengguna ProyekRapi')
  const [profileEmail, setProfileEmail] = useState('pengguna@email.com')
  const [profileRole, setProfileRole] = useState('')
  const [profileImageUrl, setProfileImageUrl] = useState('')
  const [notifications, setNotifications] = useState<AppNotification[]>([
    { id: 'review', title: 'Draf proposal siap ditinjau', message: 'Ada bagian AUGMENT yang perlu diperiksa sebelum dokumen diekspor.', time: 'Baru saja', kind: 'review', unread: true, destination: 'workspace' },
    { id: 'security', title: 'Pemindaian keamanan selesai', message: '24 berkas dipindai dan 3 berkas sensitif diblokir.', time: '1 jam lalu', kind: 'security', unread: true, destination: 'workspace' },
    { id: 'export', title: 'Contoh dokumen tersedia', message: 'Lihat pratinjau README dan proposal pada workspace contoh.', time: 'Kemarin', kind: 'document', unread: false, destination: 'history' },
  ])
  const unreadNotifications = notifications.filter((notification) => notification.unread).length
  const audioInputRef = useRef<HTMLInputElement>(null)
  const audioRecorderRef = useRef<MediaRecorder | null>(null)
  const audioStreamRef = useRef<MediaStream | null>(null)
  const recordingChunksRef = useRef<Blob[]>([])
  const recordingRequestedRef = useRef(false)
  const mountedRef = useRef(true)
  const profileImageInputRef = useRef<HTMLInputElement>(null)
  const profileImageUrlRef = useRef('')
  const appLogo = theme === 'dark' ? pageAwalanLogoSky : pageAwalanLogoNavy
  const landingLogo = theme === 'dark' ? pageAwalanLogoNavy : pageAwalanLogoSky
  const pendingClarifications = projectResult.outputs.business_sections.filter(
    (section) => section.mode === 'NEEDS_INPUT',
  )
  const hasPendingClarifications = pendingClarifications.length > 0

  useEffect(() => {
    document.documentElement.dataset.theme = theme
    window.localStorage.setItem('proyeksi-rapi-theme', theme)
  }, [theme])

  useEffect(() => () => {
    if (profileImageUrlRef.current) URL.revokeObjectURL(profileImageUrlRef.current)
  }, [])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      if (audioRecorderRef.current?.state === 'recording') audioRecorderRef.current.stop()
      audioStreamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const startAudioRecording = async () => {
    if (recordingRequestedRef.current) return
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setNotice('Browser ini tidak mendukung perekaman memo suara.')
      return
    }

    recordingRequestedRef.current = true
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
      audioStreamRef.current = stream
      const preferredMimeType = ['audio/webm;codecs=opus', 'audio/mp4']
        .find((mimeType) => MediaRecorder.isTypeSupported(mimeType))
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
      setNotice(error instanceof Error
        ? `Mikrofon tidak dapat diakses: ${error.message}`
        : 'Mikrofon tidak dapat diakses. Periksa izin browser.')
    }
  }

  const stopAudioRecording = () => {
    if (audioRecorderRef.current?.state === 'recording') {
      audioRecorderRef.current.stop()
    }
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
    setProfileImageUrl(nextImageUrl)
    setNotice('Foto profil diperbarui selama sesi prototype ini.')
  }

  const handleProfileImageError = () => {
    if (!profileImageUrlRef.current) return
    URL.revokeObjectURL(profileImageUrlRef.current)
    profileImageUrlRef.current = ''
    setProfileImageUrl('')
    setNotice('Foto profil gagal dimuat. Pilih berkas gambar lain.')
  }

  const handleSpotlight = (event: PointerEvent<HTMLElement>) => {
    const surface = event.currentTarget
    const rect = surface.getBoundingClientRect()
    surface.style.setProperty('--mouse-x', `${event.clientX - rect.left}px`)
    surface.style.setProperty('--mouse-y', `${event.clientY - rect.top}px`)
  }

  const handleGenerate = async () => {
    if (!repoUrl.trim()) {
      setNotice('Masukkan URL repositori GitHub terlebih dahulu.')
      return
    }
    if (!audioFile && !notes.trim()) {
      setNotice('Tambahkan catatan teks atau unggah memo suara.')
      return
    }

    if (audioFile) {
      const extension = audioFile.name.split('.').pop()?.toLowerCase()
      if (!extension || !['mp3', 'wav', 'm4a'].includes(extension)) {
        setNotice('Unggah memo suara berformat MP3, WAV, atau M4A.')
        return
      }
      if (audioFile.size > MAX_AUDIO_BYTES) {
        setNotice('Ukuran memo suara maksimal 25 MB.')
        return
      }
    }

    setNotice('')
    setDownloadUrls(null)
    setIsGenerating(true)
    try {
      const result = await generateProject({
        repoUrl: repoUrl.trim(),
        templateType: template,
        audioFile,
        textNotes: notes.trim(),
        allowedFolders: allowedFolders.trim(),
      })

      setProjectResult(result)
      setShowAllSafeFiles(false)
      setSectionDrafts(Object.fromEntries(
        result.outputs.business_sections.map((section) => [section.section_id, section.content])
      ))
      setClarificationDrafts(Object.fromEntries(result.outputs.business_sections
        .filter((section) => section.mode === 'NEEDS_INPUT')
        .map((section) => [section.section_id, ''])))
      setReadmeDraft(result.outputs.technical_readme)
      setActiveSection(result.outputs.business_sections[0]?.section_id || '')
      setView('workspace')
      setPage('workspace')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Dokumen gagal dibuat.')
    } finally {
      setIsGenerating(false)
    }
  }

  const navigateTo = (nextPage: Page) => {
    setPage(nextPage)
    if (nextPage === 'create') setView('setup')
  }

  const openNotification = (notification: AppNotification) => {
    setNotifications((items) => items.map((item) => item.id === notification.id ? { ...item, unread: false } : item))
    if (notification.destination === 'workspace') {
      setView('workspace')
      setPage('workspace')
    } else {
      navigateTo(notification.destination)
    }
  }

  const markAllNotificationsRead = () => {
    setNotifications((items) => items.map((item) => ({ ...item, unread: false })))
  }

  const handleSubmitClarification = async (sectionId: string) => {
    const clarification = clarificationDrafts[sectionId]?.trim()
    if (!clarification) {
      setNotice('Isi jawaban klarifikasi terlebih dahulu.')
      return
    }
    if (isMockApi) {
      setNotice('Mode demo: pengiriman klarifikasi aktif setelah API backend diaktifkan.')
      return
    }
    if (!repoUrl.trim()) {
      setNotice('Masukkan URL repositori GitHub terlebih dahulu.')
      return
    }

    setNotice('')
    setIsSubmittingClarification(true)
    try {
      const section = projectResult.outputs.business_sections.find(
        (item) => item.section_id === sectionId,
      )
      const updatedNotes = buildClarificationNotes(
        notes,
        section?.title ?? sectionId,
        clarification,
      )
      const result = await generateProject({
        repoUrl: repoUrl.trim(),
        templateType: template,
        audioFile,
        textNotes: updatedNotes,
        allowedFolders: allowedFolders.trim(),
      })
      setNotes(updatedNotes)
      setProjectResult(result)
      setSectionDrafts(Object.fromEntries(
        result.outputs.business_sections.map((section) => [section.section_id, section.content])
      ))
      setClarificationDrafts(Object.fromEntries(result.outputs.business_sections
        .filter((section) => section.mode === 'NEEDS_INPUT')
        .map((section) => [section.section_id, ''])))
      setReadmeDraft(result.outputs.technical_readme)
      setDownloadUrls(null)
      setActiveTab('business')
      setActiveSection(sectionId)
      setNotice('Klarifikasi dikirim dan draf diperbarui.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Klarifikasi gagal dikirim.')
    } finally {
      setIsSubmittingClarification(false)
    }
  }

  const handleExport = async () => {
    if (hasPendingClarifications) {
      setNotice('Selesaikan semua klarifikasi sebelum mengekspor dokumen.')
      return
    }
    if (isMockApi) {
      setNotice('Mode demo: ekspor tersedia setelah API backend diaktifkan.')
      return
    }

    setNotice('')
    setDownloadUrls(null)
    setIsExporting(true)
    try {
      const projectTitle = repoUrl.split('/').filter(Boolean).pop()?.replace(/\.git$/, '') || 'ProyekRapi AI'
      const result = await exportProject({
        jobId: projectResult.job_id,
        templateType: template,
        projectTitle,
        technicalReadme: readmeDraft,
        businessSections: projectResult.outputs.business_sections.map((section) => ({
          section_id: section.section_id,
          title: section.title,
          content: sectionDrafts[section.section_id] ?? section.content,
        })),
      })

      setDownloadUrls(result.download_urls)
      await Promise.all([
        downloadFile(result.download_urls.pdf_url, 'Proposal.pdf'),
        downloadFile(result.download_urls.readme_url, 'README.md'),
      ])
      setNotice('Dokumen final siap diunduh.')
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Dokumen gagal diekspor.')
    } finally {
      setIsExporting(false)
    }
  }

  if (page === 'landing') {
    return (
      <main className="landing-page spotlight-surface" onPointerMove={handleSpotlight}>
        <img className="landing-circuit-art" src={pageAwalanCircuit} alt="" aria-hidden="true" />
        <img className="landing-circuit-art landing-circuit-glow" src={pageAwalanCircuit} alt="" aria-hidden="true" />
        <button className="landing-logo-button" type="button" aria-label="Buka Home" onClick={() => navigateTo('dashboard')}>
          <img className="landing-logo" src={landingLogo} alt="" />
        </button>
      </main>
    )
  }

  if (isGenerating) {
    return (
      <div className="generating-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="create" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="generating-card">
          <div className="progress-orbit">
            <LoaderCircle className="orbit-spinner" size={42} />
            <Sparkles className="orbit-spark" size={20} />
          </div>
          <p className="eyebrow">SEDANG MEMPROSES</p>
          <h1>Menyiapkan dokumentasi Anda</h1>
          <p className="generating-subtitle">AI sedang memproses repositori dan konteks proyek.</p>
          <div className="generation-steps">
            <div className="generation-step"><span>1</span><p>Scanning Repo</p></div>
            <div className="generation-step"><span>2</span><p>Filtering Security</p></div>
            <div className="generation-step">
              <span>3</span>
              <p>Transcribing Audio<small>{audioFile ? 'Memo suara diproses' : 'Dilewati: tanpa audio'}</small></p>
            </div>
            <div className="generation-step"><span>4</span><p>Generating Docs</p></div>
          </div>
        </main>
      </div>
    )
  }

  if (view === 'workspace' && page === 'workspace') {
    const currentSection = projectResult.outputs.business_sections.find((section) => section.section_id === activeSection)

    return (
      <div className="workspace-page">
        <header className="workspace-header app-shell-header">
          <div className="header-left">
            <button className="brand" type="button" aria-label="ProyekRapi beranda" onClick={() => navigateTo('dashboard')}>
              <span className="brand-mark rainbow-interactive" aria-hidden="true"><img src={appLogo} alt="" /></span>
              <span className="brand-name">Proyek<span>Rapi</span></span>
            </button>
          </div>
          <nav className="app-navigation" aria-label="Navigasi utama">
            {navigationItems.map((item) => {
              const Icon = item.icon
              return <button className={`top-nav-item rainbow-interactive ${item.id === 'create' ? 'active' : ''}`} type="button" key={item.id} onClick={() => navigateTo(item.id)}><Icon size={15} />{item.label}</button>
            })}
          </nav>
          <div className="workspace-actions">
            <button className="export-button rainbow-interactive" type="button" onClick={handleExport} disabled={isExporting}>
              <Download size={17} />{isExporting ? 'Menyiapkan ekspor...' : 'Export PDF & Markdown'}
            </button>
            <button className="notification-button rainbow-interactive" type="button" onClick={() => navigateTo('notifications')} aria-label={`Buka notifikasi, ${unreadNotifications} belum dibaca`}><Bell size={17} />{unreadNotifications > 0 && <span className="notification-indicator">{unreadNotifications}</span>}</button>
            <button className="notification-button settings-button rainbow-interactive" type="button" onClick={() => navigateTo('settings')} aria-label="Buka pengaturan"><Settings size={17} /></button>
            <button className="avatar-button rainbow-interactive" type="button" onClick={() => navigateTo('profile')} aria-label="Buka profil">
              {profileImageUrl ? <img src={profileImageUrl} alt="" onError={handleProfileImageError} /> : 'P'}
            </button>
          </div>
        </header>

        {notice && (
          <div className="toast">
            <Check size={16} />
            <span>{notice}</span>
            {downloadUrls && (
              <span className="toast-downloads">
                <a
                  href={downloadUrls.pdf_url}
                  onClick={(event) => {
                    event.preventDefault()
                    void downloadFile(downloadUrls.pdf_url, 'Proposal.pdf')
                      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'PDF gagal diunduh.'))
                  }}
                >
                  PDF
                </a>
                <a
                  href={downloadUrls.readme_url}
                  onClick={(event) => {
                    event.preventDefault()
                    void downloadFile(downloadUrls.readme_url, 'README.md')
                      .catch((error: unknown) => setNotice(error instanceof Error ? error.message : 'README gagal diunduh.'))
                  }}
                >
                  README.md
                </a>
              </span>
            )}
            <button className="rainbow-interactive" type="button" onClick={() => setNotice('')} aria-label="Tutup notifikasi"><X size={14} /></button>
          </div>
        )}

        <main className="workspace-grid">
          <aside className="context-panel">
            <div className="panel-heading">
              <div>
                <p className="panel-kicker">PROSES SELESAI</p>
                <h2>Konteks Proyek</h2>
              </div>
              <span className="status-dot" />
            </div>

            <section className="security-card">
              <div className="security-icon"><ShieldCheck size={20} /></div>
              <div>
                <strong>Aman: berkas sensitif diblokir</strong>
                <p>{projectResult.security_report.scanned_files_count} dipindai · {projectResult.security_report.safe_files.length} aman · {projectResult.security_report.blocked_sensitive_files.length} diblokir</p>
              </div>
            </section>

            <section className="context-section">
              <div className="context-section-heading">
                <h3><FolderGit size={16} /> Berkas Aman</h3>
                <span>{projectResult.security_report.safe_files.length}</span>
              </div>
              <div className="safe-list" id="safe-files-list">
                {projectResult.security_report.safe_files
                  .slice(0, showAllSafeFiles ? projectResult.security_report.safe_files.length : 4)
                  .map((file) => (
                    <div className="safe-file" key={file}><FileCode2 size={14} /><code>{file}</code></div>
                  ))}
              </div>
              {projectResult.security_report.safe_files.length > 4 && (
                <button
                  className="safe-list-toggle rainbow-interactive"
                  type="button"
                  onClick={() => setShowAllSafeFiles((expanded) => !expanded)}
                  aria-expanded={showAllSafeFiles}
                  aria-controls="safe-files-list"
                >
                  {showAllSafeFiles
                    ? 'Sembunyikan daftar'
                    : `Tampilkan semua ${projectResult.security_report.safe_files.length} berkas`}
                </button>
              )}
            </section>

            <section className="context-section">
              <div className="context-section-heading">
                <h3><FolderLock size={16} /> Berkas Diblokir</h3>
                <span>{projectResult.security_report.blocked_sensitive_files.length}</span>
              </div>
              <div className="blocked-list">
                {projectResult.security_report.blocked_sensitive_files.map((file) => (
                  <div className="blocked-file" key={file}><LockKeyhole size={14} /><code>{file}</code></div>
                ))}
              </div>
            </section>

            <section className="context-section">
              <h3><AudioLines size={16} /> Transkrip Audio</h3>
              <div className="transcript-card">
                <div className="audio-wave" aria-hidden="true">
                  {[12, 18, 9, 22, 15, 26, 12, 19, 28, 16, 10, 22, 14, 18].map((height, index) => (
                    <i key={index} style={{ height }} />
                  ))}
                </div>
                <p>{projectResult.audio_transcript || 'Tidak ada transkrip audio untuk proyek ini.'}</p>
              </div>
            </section>

            <section className="confidence-summary">
              <div>
                <span>Confidence keseluruhan</span>
                <strong>{projectResult.overall_confidence}%</strong>
              </div>
              <div className="confidence-track"><span style={{ width: `${projectResult.overall_confidence}%` }} /></div>
            </section>
          </aside>

          <section className="editor-panel">
            <div className="editor-toolbar">
              <div className="document-tabs" role="tablist">
                <button type="button" className={`rainbow-interactive ${activeTab === 'technical' ? 'active' : ''}`} onClick={() => setActiveTab('technical')}>
                  <FileCode2 size={16} /> Technical
                </button>
                <button type="button" className={`rainbow-interactive ${activeTab === 'business' ? 'active' : ''}`} onClick={() => setActiveTab('business')}>
                  <FileText size={16} /> Business
                </button>
              </div>
              <div className="editor-actions">
                <span className="autosave"><Check size={13} /> Tersimpan otomatis</span>
              </div>
            </div>

            {activeTab === 'technical' ? (
              <div className="technical-editor">
                <textarea
                  value={readmeDraft}
                  onChange={(event) => setReadmeDraft(event.target.value)}
                  aria-label="Editor README teknis"
                />
              </div>
            ) : (
              <div className="business-editor">
                <nav className="section-nav" aria-label="Bagian dokumen">
                  {projectResult.outputs.business_sections.map((section, index) => (
                    <button
                      type="button"
                      key={section.section_id}
                      className={`rainbow-interactive ${activeSection === section.section_id ? 'active' : ''}`}
                      onClick={() => setActiveSection(section.section_id)}
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <strong>{section.title.replace(/^Bab \d+: /, '')}</strong>
                        <small>
                          {section.mode === 'AUTOMATE'
                            ? 'Terverifikasi otomatis'
                            : section.mode === 'AUGMENT' ? 'Perlu tinjauan' : 'Menunggu klarifikasi'}
                        </small>
                      </div>
                      {section.mode === 'AUTOMATE'
                        ? <Check className="section-check" size={15} />
                        : <CircleAlert className="section-alert" size={15} />}
                    </button>
                  ))}
                </nav>

                <div className="section-content">
                  {currentSection && (
                    <>
                      <div className="section-title-row">
                        <div>
                          <p>SECTION {String(projectResult.outputs.business_sections.indexOf(currentSection) + 1).padStart(2, '0')}</p>
                          <h2>{currentSection.title}</h2>
                        </div>
                        <div className={`score-badge ${currentSection.mode.toLowerCase()}`}>
                          {currentSection.mode === 'AUTOMATE'
                            ? <ShieldCheck size={14} />
                            : currentSection.mode === 'AUGMENT' ? <Info size={14} /> : <CircleAlert size={14} />}
                          {currentSection.confidence_score}% · {currentSection.mode}
                        </div>
                      </div>

                      {currentSection.mode === 'AUGMENT' && (
                        <div className="review-banner">
                          <CircleAlert size={17} />
                          <div>
                            <strong>Perlu tinjauan manusia</strong>
                            <p>{currentSection.review_note}</p>
                          </div>
                        </div>
                      )}

                      {currentSection.mode === 'NEEDS_INPUT' ? (
                        <>
                          <div className="clarification-banner">
                            <CircleAlert size={17} />
                            <div>
                              <strong>Klarifikasi diperlukan</strong>
                              <p>{currentSection.review_note || 'Sistem membutuhkan informasi tambahan untuk menyelesaikan bagian ini.'}</p>
                            </div>
                          </div>
                          <textarea
                            className="normal-editor clarification-preview"
                            value={sectionDrafts[currentSection.section_id] ?? currentSection.content}
                            readOnly
                            aria-label={`Pratinjau draf ${currentSection.title}`}
                          />
                          <div className="clarification-form">
                            <label htmlFor={`clarification-${currentSection.section_id}`}>Jawaban Anda</label>
                            <textarea
                              id={`clarification-${currentSection.section_id}`}
                              value={clarificationDrafts[currentSection.section_id] ?? ''}
                              onChange={(event) => setClarificationDrafts((drafts) => ({
                                ...drafts,
                                [currentSection.section_id]: event.target.value,
                              }))}
                              placeholder="Tambahkan konteks yang dibutuhkan..."
                            />
                            {isMockApi && <p>Pengiriman jawaban aktif setelah API backend diaktifkan.</p>}
                            <button
                              className="clarification-submit rainbow-interactive"
                              type="button"
                              onClick={() => void handleSubmitClarification(currentSection.section_id)}
                              disabled={isSubmittingClarification || !clarificationDrafts[currentSection.section_id]?.trim() || isMockApi}
                            >
                              {isSubmittingClarification ? 'Mengirim...' : 'Kirim klarifikasi'}
                            </button>
                          </div>
                        </>
                      ) : (
                        <textarea
                          className={currentSection.mode === 'AUGMENT' ? 'augment-editor' : 'normal-editor'}
                          value={sectionDrafts[currentSection.section_id] ?? currentSection.content}
                          onChange={(event) => setSectionDrafts((drafts) => ({
                            ...drafts,
                            [currentSection.section_id]: event.target.value,
                          }))}
                          aria-label={`Editor ${currentSection.title}`}
                        />
                      )}
                    </>
                  )}
                </div>
              </div>
            )}
          </section>
        </main>
      </div>
    )
  }

  if (page === 'dashboard') {
    return (
      <div className="portal-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="dashboard" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main">
          <section className="portal-welcome">
            <div>
              <p className="eyebrow">RUANG KERJA AI ANDA</p>
              <h1>Dokumentasi rapi,<br /><span>fokus tetap terjaga.</span></h1>
              <p>Ubah repositori dan ide proyek menjadi dokumen teknis dan proposal yang siap ditinjau.</p>
              <button className="generate-button rainbow-interactive" type="button" onClick={() => navigateTo('create')}>Buat dokumen baru <ArrowRight size={17} /></button>
            </div>
            <div className="welcome-visual" aria-hidden="true">
              <div className="visual-orbit orbit-one" />
              <div className="visual-orbit orbit-two" />
              <div className="visual-document"><FileText size={32} /><span>README.md</span><i /><i /><i /></div>
              <div className="visual-glow" />
            </div>
          </section>

          <section className="feature-grid" aria-label="Fitur ProyekRapi">
            {featureCards.map((feature) => {
              const Icon = feature.icon
              return (
                <button className="portal-card feature-card rainbow-interactive" type="button" key={feature.id} onClick={() => navigateTo(feature.id)}>
                  <span className="feature-icon"><Icon size={18} /></span>
                  <span className="feature-label">{feature.label}</span>
                  <strong>{feature.title}</strong>
                  <span className="feature-description">{feature.description}</span>
                  <ArrowRight className="feature-arrow" size={15} />
                </button>
              )
            })}
          </section>

          <section className="portal-lower-grid">
            <article className="portal-card notification-preview">
              <div className="portal-card-heading">
                <div><p className="eyebrow">PEMBARUAN AKUN</p><h2>Notifikasi</h2></div>
                <button className="text-action rainbow-interactive" type="button" onClick={() => navigateTo('notifications')}>Lihat semua <ArrowRight size={14} /></button>
              </div>
              {notifications.slice(0, 2).map((notification) => {
                const Icon = notification.kind === 'security' ? ShieldCheck : FileText
                return (
                  <button className={`notification-row rainbow-interactive ${notification.unread ? 'unread' : ''}`} type="button" key={notification.id} onClick={() => openNotification(notification)}>
                    <span className={`notification-icon ${notification.kind}`}><Icon size={17} /></span>
                    <span className="notification-copy"><strong>{notification.title}</strong><span>{notification.message}</span></span>
                    <span className="notification-time">{notification.time}</span>
                    {notification.unread && <i className="unread-dot" />}
                  </button>
                )
              })}
            </article>
            <article className="portal-card plan-summary">
              <span className="stat-icon"><CreditCard size={17} /></span>
              <p className="eyebrow">PAKET ANDA</p>
              <h2>Paket Penyelesaian Proyek</h2>
              <div className="plan-price">Rp25.000 <small>/ proyek</small></div>
              <p>Satu generasi dokumen teknis dan proposal dari repositori.</p>
              <button className="text-action rainbow-interactive" type="button" onClick={() => navigateTo('plans')}>Lihat semua paket <ArrowRight size={14} /></button>
            </article>
          </section>
        </main>
      </div>
    )
  }

  if (page === 'plans') {
    return (
      <div className="portal-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="plans" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main plans-main">
          <section className="page-intro"><p className="eyebrow">PAKET PROYEKRAPI</p><h1>Pilih cara kerja<br /><span>yang cocok untukmu.</span></h1><p>Pilih kebutuhan satu proyek atau revisi berulang setiap bulan.</p></section>
          <div className="pricing-grid">
            <article className={`pricing-card ${selectedPlan === 'project' ? 'selected' : ''}`}>
              <div className="pricing-card-top"><span className="pricing-icon"><FileText size={20} /></span><span className="plan-label">SEKALI PAKAI</span></div>
              <h2>Paket Penyelesaian Proyek</h2>
              <p className="pricing-description">Untuk kebutuhan dokumentasi satu proyek.</p>
              <div className="pricing-amount">Rp25.000 <small>/ proyek</small></div>
              <div className="pricing-rule" />
              <ul>
                <li><Check size={15} />Satu kali integrasi repositori</li>
                <li><Check size={15} />README teknis siap ditinjau</li>
                <li><Check size={15} />Proposal bisnis dalam template pilihan</li>
                <li><Check size={15} />Ekspor Markdown dan PDF</li>
              </ul>
              <button className="plan-button rainbow-interactive" type="button" onClick={() => { setSelectedPlan('project'); navigateTo('create') }}>Gunakan paket ini <ArrowRight size={16} /></button>
            </article>
            <article className={`pricing-card featured-plan ${selectedPlan === 'monthly' ? 'selected' : ''}`}>
              <div className="popular-tag">FLEKSIBEL UNTUK PROYEK AKTIF</div>
              <div className="pricing-card-top"><span className="pricing-icon"><Sparkles size={20} /></span><span className="plan-label">BERLANGGANAN</span></div>
              <h2>Langganan Bulanan</h2>
              <p className="pricing-description">Untuk developer dengan kebutuhan revisi berulang.</p>
              <div className="pricing-amount">Rp50.000 <small>/ bulan</small></div>
              <div className="pricing-rule" />
              <ul>
                <li><Check size={15} />Fleksibilitas revisi dokumen berulang</li>
                <li><Check size={15} />Cocok untuk proyek yang terus berkembang</li>
                <li><Check size={15} />README dan proposal dalam satu alur</li>
                <li><Check size={15} />Dukungan template kompetisi dan klien</li>
              </ul>
              <button className="plan-button rainbow-interactive" type="button" onClick={() => { setSelectedPlan('monthly'); navigateTo('create') }}>Pilih langganan <ArrowRight size={16} /></button>
            </article>
          </div>
          <p className="pricing-footnote"><LockKeyhole size={14} />Paket contoh untuk prototype. Pembayaran belum diaktifkan.</p>
        </main>
      </div>
    )
  }

  if (page === 'notifications') {
    return (
      <div className="portal-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="notifications" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main notifications-main">
          <section className="page-intro notifications-intro">
            <p className="eyebrow">PEMBARUAN AKUN</p>
            <h1>Notifikasi</h1>
            <p>Informasi proses, keamanan, dan dokumen proyek Anda.</p>
          </section>
          <section className="portal-card notifications-card">
            <div className="portal-card-heading">
              <div><p className="eyebrow">AKTIVITAS TERBARU</p><h2>{unreadNotifications ? `${unreadNotifications} belum dibaca` : 'Semua sudah dibaca'}</h2></div>
              <button className="text-action rainbow-interactive" type="button" onClick={markAllNotificationsRead} disabled={!unreadNotifications}><CheckCheck size={15} />Tandai semua dibaca</button>
            </div>
            <div className="notification-list">
              {notifications.map((notification) => {
                const Icon = notification.kind === 'security' ? ShieldCheck : notification.kind === 'review' ? CircleAlert : FileText
                return (
                  <button className={`notification-row notification-page-row rainbow-interactive ${notification.unread ? 'unread' : ''}`} type="button" key={notification.id} onClick={() => openNotification(notification)}>
                    <span className={`notification-icon ${notification.kind}`}><Icon size={18} /></span>
                    <span className="notification-copy"><strong>{notification.title}</strong><span>{notification.message}</span></span>
                    <span className="notification-time">{notification.time}</span>
                    {notification.unread && <i className="unread-dot" />}
                    <ArrowRight className="notification-arrow" size={15} />
                  </button>
                )
              })}
            </div>
            <div className="notification-demo-note"><Info size={15} />Notifikasi ini adalah data contoh. Setelah backend terhubung, daftar akan mengikuti aktivitas proyek Anda.</div>
          </section>
        </main>
      </div>
    )
  }

  if (page === 'history') {
    return (
      <div className="portal-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="history" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main history-main">
          <section className="page-intro history-intro"><p className="eyebrow">ARSIP DOKUMEN</p><h1>Riwayat proyek</h1><p>Temukan kembali dokumen yang pernah dibuat dan lanjutkan peninjauan.</p></section>
          <section className="portal-card history-card">
            <div className="history-table-heading"><span>PROYEK</span><span>TEMPLATE</span><span>STATUS</span><span>TERAKHIR DIUBAH</span><span /></div>
            {[
              ['Contoh proposal kompetisi', 'GEMASTIK', 'Siap ditinjau', 'Contoh'],
              ['Contoh dokumen serah-terima', 'Client Handover', 'Diekspor', 'Contoh'],
              ['Contoh proposal inovasi', 'NASA Space Apps', 'Draft', 'Contoh'],
            ].map(([name, templateName, status, date]) => (
              <button className="history-row rainbow-interactive" type="button" key={name} onClick={() => { setView('workspace'); setPage('workspace') }}>
                <span className="history-project"><span className="repo-symbol"><FolderGit size={17} /></span><strong>{name}</strong></span>
                <span className="history-template">{templateName}</span>
                <span><i className={`history-status ${status === 'Diekspor' ? 'exported' : ''}`} />{status}</span>
                <span className="history-date">{date}</span>
                <ArrowRight size={15} />
              </button>
            ))}
          </section>
          <div className="history-empty-note"><Info size={15} />Item ditampilkan sebagai contoh antarmuka. Riwayat nyata tersedia setelah backend terhubung.</div>
        </main>
      </div>
    )
  }

  if (page === 'settings') {
    return (
      <div className="portal-page settings-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="settings" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main settings-main">
          <section className="page-intro">
            <p className="eyebrow">PREFERENSI APLIKASI</p>
            <h1>Pengaturan</h1>
            <p>Sesuaikan tampilan ProyekRapi dengan suasana kerja yang nyaman.</p>
          </section>
          <section className="portal-card settings-card">
            <div className="portal-card-heading">
              <div><p className="eyebrow">TAMPILAN</p><h2>Tema warna</h2></div>
              <Settings size={20} />
            </div>
            <p className="settings-description">Pilih tema untuk semua halaman, termasuk landing page. Pilihan ini tersimpan di perangkat Anda.</p>
            <div className="theme-options" role="group" aria-label="Pilih tema warna">
              <button className={`theme-option rainbow-interactive ${theme === 'light' ? 'active' : ''}`} type="button" onClick={() => setTheme('light')} aria-pressed={theme === 'light'}>
                <Sun size={18} /><span><strong>Light</strong><small>Putih lembut, aksen biru neon</small></span>
                <span className="theme-option-check">{theme === 'light' && <Check size={14} />}</span>
              </button>
              <button className={`theme-option rainbow-interactive ${theme === 'dark' ? 'active' : ''}`} type="button" onClick={() => setTheme('dark')} aria-pressed={theme === 'dark'}>
                <Moon size={18} /><span><strong>Dark</strong><small>Navy, aksen neon pelangi</small></span>
                <span className="theme-option-check">{theme === 'dark' && <Check size={14} />}</span>
              </button>
            </div>
          </section>
        </main>
      </div>
    )
  }

  if (page === 'profile') {
    return (
      <div className="portal-page spotlight-surface" onPointerMove={handleSpotlight}>
        <AppHeader activePage="profile" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />
        <main className="portal-main profile-main">
          <section className="page-intro"><p className="eyebrow">PENGATURAN AKUN</p><h1>Profil pengguna</h1><p>Kelola informasi dasar yang ditampilkan pada ruang kerja ProyekRapi.</p></section>
          <div className="profile-layout">
            <aside className="portal-card profile-identity">
              <div className="profile-avatar-wrap">
                <div className={`profile-avatar ${profileImageUrl ? 'has-image' : ''}`}>
                  {profileImageUrl ? <img src={profileImageUrl} alt="" onError={handleProfileImageError} /> : 'P'}
                </div>
                <input
                  ref={profileImageInputRef}
                  className="profile-image-input"
                  type="file"
                  accept="image/*"
                  aria-label="Pilih foto profil"
                  onChange={handleProfileImageChange}
                />
                <button className="change-profile-image-button rainbow-interactive" type="button" onClick={() => profileImageInputRef.current?.click()}>
                  <Upload size={13} />Ubah foto profil
                </button>
              </div>
              <h2>{profileName || 'Nama pengguna'}</h2>
              <p>{profileEmail || 'Email belum diisi'}</p>
              {profileRole && <p className="profile-role-preview">{profileRole}</p>}
              <span className="profile-plan-chip"><CreditCard size={14} />{selectedPlan === 'monthly' ? 'Langganan Bulanan' : 'Paket Penyelesaian Proyek'}</span>
            </aside>
            <section className="portal-card profile-form-card">
              <div className="portal-card-heading"><div><p className="eyebrow">INFORMASI UMUM</p><h2>Detail profil</h2></div><CircleUserRound size={20} /></div>
              <label className="profile-field"><span>Nama tampilan</span><div className="profile-input-frame rainbow-interactive"><input value={profileName} onChange={(event) => setProfileName(event.target.value)} placeholder="Masukkan nama" /></div></label>
              <label className="profile-field"><span>Email</span><div className="profile-input-frame rainbow-interactive"><input type="email" value={profileEmail} onChange={(event) => setProfileEmail(event.target.value)} placeholder="nama@email.com" /></div></label>
              <label className="profile-field"><span>Peran atau organisasi <small>Opsional</small></span><div className="profile-input-frame rainbow-interactive"><input value={profileRole} onChange={(event) => setProfileRole(event.target.value)} placeholder="Contoh: Mahasiswa · Universitas" /></div></label>
              <div className="profile-form-footer"><p>Perubahan hanya tersimpan selama sesi prototype ini.</p><button className="plan-button rainbow-interactive" type="button" onClick={() => setNotice('Perubahan profil tersimpan di sesi prototype.')}>Simpan perubahan <Check size={15} /></button></div>
            </section>
          </div>
          {notice && <div className="profile-notice"><Check size={15} />{notice}<button className="rainbow-interactive" type="button" onClick={() => setNotice('')}><X size={14} /></button></div>}
        </main>
      </div>
    )
  }

  return (
    <div className="setup-page spotlight-surface" onPointerMove={handleSpotlight}>
      <AppHeader activePage="create" onNavigate={navigateTo} unreadCount={unreadNotifications} logoSrc={appLogo} profileImageUrl={profileImageUrl} />

      <main className="setup-main">
        <div className="setup-heading">
          <p className="eyebrow">DOKUMEN OTOMATIS</p>
          <h1>Ubah kode menjadi <span>dokumen siap pakai</span></h1>
          <p className="setup-description">Hubungkan repositori dan konteks proyek. Kami akan menyusun README teknis dan proposal bisnis sekaligus.</p>
        </div>

        <div className="setup-card">
          {notice && <div className="form-error"><CircleAlert size={16} />{notice}</div>}

          <section className="form-section">
            <div className="section-label">
              <span>1</span>
              <div><h2>Sumber proyek</h2><p>Masukkan repositori dan folder yang boleh dipindai</p></div>
            </div>

            <label className="field-label" htmlFor="repo">URL Repositori GitHub</label>
            <div className="input-with-icon rainbow-interactive">
              <FolderGit size={18} />
              <input
                id="repo"
                type="url"
                value={repoUrl}
                onChange={(event) => setRepoUrl(event.target.value)}
                placeholder="https://github.com/username/repository"
              />
            </div>

            <label className="field-label optional" htmlFor="folders">
              Folder yang diizinkan <span>Opsional</span>
            </label>
            <div className="input-with-icon rainbow-interactive">
              <FolderLock size={18} />
              <input
                id="folders"
                type="text"
                value={allowedFolders}
                onChange={(event) => setAllowedFolders(event.target.value)}
                placeholder="src, app, docs"
              />
            </div>
          </section>

          <section className="form-section">
            <div className="section-label">
              <span>2</span>
              <div><h2>Pilih template</h2><p>Tentukan format dokumen yang akan dibuat</p></div>
            </div>
            <div className="template-grid">
              {templates.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`template-card rainbow-interactive ${template === item.id ? 'active' : ''}`}
                    onClick={() => setTemplate(item.id)}
                  >
                    <div className="template-icon"><Icon size={18} /></div>
                    <div><strong>{item.title}</strong><p>{item.description}</p></div>
                    <span className="radio-dot">{template === item.id && <i />}</span>
                  </button>
                )
              })}
            </div>
          </section>

          <section className="form-section context-section-form">
            <div className="section-label">
              <span>3</span>
              <div><h2>Konteks proyek</h2><p>Unggah audio atau tuliskan penjelasan singkat</p></div>
            </div>
            <div className="context-grid">
              <div>
                <label className="field-label">Memo suara</label>
                <input
                  ref={audioInputRef}
                  type="file"
                  accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4"
                  hidden
                  onChange={(event) => {
                    setAudioFile(event.target.files?.[0] || null)
                    event.target.value = ''
                  }}
                />
                {audioFile ? (
                  <div className="audio-selected">
                    <div className="audio-file-icon"><AudioLines size={18} /></div>
                    <div><strong>{audioFile.name}</strong><p>{Math.max(1, Math.round(audioFile.size / 1024))} KB</p></div>
                    <button className="rainbow-interactive" type="button" onClick={() => setAudioFile(null)} aria-label="Hapus audio"><X size={15} /></button>
                  </div>
                ) : (
                  <div className="audio-input-actions">
                    <button
                      className="upload-zone rainbow-interactive"
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      disabled={isRecording || isPreparingRecording}
                    >
                      <span><Upload size={19} /></span>
                      <strong>Unggah memo suara</strong>
                      <small>MP3, WAV, M4A · maks. 25 MB</small>
                    </button>
                    <button
                      className={`record-audio-button rainbow-interactive ${isRecording ? 'recording' : ''}`}
                      type="button"
                      onClick={isRecording ? stopAudioRecording : () => void startAudioRecording()}
                      disabled={isPreparingRecording}
                    >
                      {isRecording ? <Square size={15} /> : <Mic size={15} />}
                      {isRecording ? 'Selesai rekam' : 'Rekam memo suara'}
                    </button>
                    {isPreparingRecording && <small className="recording-status">Mengonversi rekaman ke WAV...</small>}
                  </div>
                )}
              </div>
              <div className="notes-field">
                <label className="field-label" htmlFor="notes">Catatan teks</label>
                <div className="notes-editor-frame rainbow-interactive">
                  <textarea
                    id="notes"
                    value={notes}
                    onChange={(event) => setNotes(event.target.value)}
                    placeholder="Jelaskan tujuan, manfaat, dan target pengguna proyek..."
                  />
                </div>
              </div>
            </div>
          </section>

          <div className="form-footer">
            <div className="privacy-note"><LockKeyhole size={15} /><span><strong>Keamanan aktif</strong> Berkas sensitif akan diblokir otomatis</span></div>
            <div className="footer-actions">
              <button className="help-button rainbow-interactive" type="button"><Info size={16} /> Bantuan</button>
              <button className="generate-button rainbow-interactive" type="button" onClick={handleGenerate}>
                Generate Documents
                <ArrowRight size={18} />
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  )
}

export default App
