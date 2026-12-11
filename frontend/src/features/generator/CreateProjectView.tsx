import { useRef, useState, type PointerEvent } from 'react'
import {
  ArrowRight,
  AudioLines,
  ChevronDown,
  CircleAlert,
  FileText,
  FolderGit,
  FolderLock,
  Info,
  LayoutTemplate,
  LockKeyhole,
  Mic,
  Sparkles,
  Square,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react'
import { AppHeader } from '../../components/AppHeader'
import { MAX_AUDIO_MB } from '../../lib/audio'
import { isMockApi } from '../../services/projectApi'
import type { Page, TemplateType } from '../../types'

interface TemplateOption {
  id: TemplateType
  badge: string
  title: string
  description: string
  icon: LucideIcon
  chapters: readonly string[]
}

const templates: readonly TemplateOption[] = [
  {
    id: 'GEMASTIK',
    badge: 'KOMPETISI RI',
    title: 'GEMASTIK',
    description: 'Proposal kompetisi nasional',
    icon: LayoutTemplate,
    chapters: [
      'Judul & Ringkasan Eksekutif',
      'Latar Belakang & Rumusan Masalah',
      'Solusi & Inovasi Produk',
      'Arsitektur Sistem & Implementasi Teknis',
      'Dampak, Kelayakan, & Target SDGs',
      'Kesimpulan',
    ],
  },
  {
    id: 'NASA_SPACE_APPS',
    badge: 'GLOBAL HACKATHON',
    title: 'NASA Space Apps',
    description: 'Format inovasi & dampak',
    icon: Sparkles,
    chapters: [
      'Project Summary & Challenge Addressed',
      'Solution Overview & Innovation',
      'Technical Architecture & Data/Tech Stack',
      'Real-World Impact & Scalability',
      'Future Roadmap',
    ],
  },
  {
    id: 'CLIENT_HANDOVER',
    badge: 'SERAH TERIMA',
    title: 'Client Handover',
    description: 'Dokumentasi serah-terima',
    icon: FileText,
    chapters: [
      'Ringkasan Proyek & Ruang Lingkup Deliverables',
      'Spesifikasi Teknis & Arsitektur Sistem',
      'Panduan Deployment, Konfigurasi Environment, & Akses',
      'Struktur Repositori & Daftar Endpoint/Fitur Utama',
      'Catatan Pemeliharaan & Serah Terima',
    ],
  },
]

export interface CreateProjectViewProps {
  repoUrl: string
  allowedFolders: string
  template: TemplateType
  audioFile: File | null
  notes: string
  notice: string
  isRecording: boolean
  isPreparingRecording: boolean
  isGenerating: boolean
  unreadCount: number
  logoSrc?: string
  profileImageUrl: string
  onRepoUrlChange: (value: string) => void
  onAllowedFoldersChange: (value: string) => void
  onTemplateChange: (value: TemplateType) => void
  onAudioFileSelect: (file: File | null) => void
  onNotesChange: (value: string) => void
  onStartRecording: () => void
  onStopRecording: () => void
  onGenerate: () => void
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onSpotlight?: (event: PointerEvent<HTMLElement>) => void
}

export function CreateProjectView({
  repoUrl,
  allowedFolders,
  template,
  audioFile,
  notes,
  notice,
  isRecording,
  isPreparingRecording,
  isGenerating,
  unreadCount,
  profileImageUrl,
  onRepoUrlChange,
  onAllowedFoldersChange,
  onTemplateChange,
  onAudioFileSelect,
  onNotesChange,
  onStartRecording,
  onStopRecording,
  onGenerate,
  onNavigate,
  onProfileImageError,
}: CreateProjectViewProps) {
  const audioInputRef = useRef<HTMLInputElement>(null)
  const [showHelp, setShowHelp] = useState(false)
  const [showTemplateOutline, setShowTemplateOutline] = useState(false)
  const selectedTemplate = templates.find((item) => item.id === template) ?? templates[0]

  return (
    <div className="setup-page">
      <AppHeader
        activePage="create"
        onNavigate={onNavigate}
        unreadCount={unreadCount}
        profileImageUrl={profileImageUrl}
        onProfileImageError={onProfileImageError}
      />

      <main className="setup-main">
        <div className="setup-heading">
          <p className="eyebrow">DOKUMEN OTOMATIS</p>
          <h1>
            Ubah kode menjadi <span>dokumen siap pakai</span>
          </h1>
          <p className="setup-description">
            Hubungkan repositori dan konteks proyek. Kami akan menyusun README teknis dan proposal
            bisnis sekaligus.
          </p>
        </div>

        <div className="setup-card">
          {isMockApi && (
            <div className="mode-banner" role="status">
              <Info size={15} />
              <span>
                <strong>Mode Demo Aktif</strong> · Aplikasi menggunakan data contoh lokal. Atur{' '}
                <code>VITE_API_MODE=api</code> untuk menghubungkan backend langsung.
              </span>
            </div>
          )}

          {notice && (
            <div className="form-error">
              <CircleAlert size={16} />
              {notice}
            </div>
          )}

          <section className="form-section">
            <div className="section-label">
              <span>01</span>
              <div>
                <h2>Sumber proyek</h2>
                <p>Masukkan repositori dan folder yang boleh dipindai</p>
              </div>
            </div>

            <label className="field-label" htmlFor="repo">
              URL Repositori GitHub
            </label>
            <div className="input-with-icon">
              <FolderGit size={18} />
              <input
                id="repo"
                type="url"
                value={repoUrl}
                onChange={(event) => onRepoUrlChange(event.target.value)}
                placeholder="https://github.com/username/repository"
              />
            </div>

            <label className="field-label optional" htmlFor="folders">
              Folder yang diizinkan <span>Opsional</span>
            </label>
            <div className="input-with-icon">
              <FolderLock size={18} />
              <input
                id="folders"
                type="text"
                value={allowedFolders}
                onChange={(event) => onAllowedFoldersChange(event.target.value)}
                placeholder="src, app, docs"
              />
            </div>
          </section>

          <section className="form-section">
            <div className="section-label">
              <span>02</span>
              <div>
                <h2>Pilih template</h2>
                <p>Tentukan format dokumen yang akan dibuat</p>
              </div>
            </div>
            <div className="template-grid">
              {templates.map((item) => {
                const Icon = item.icon
                return (
                  <button
                    type="button"
                    key={item.id}
                    className={`template-card ${template === item.id ? 'active' : ''}`}
                    onClick={() => onTemplateChange(item.id)}
                  >
                    <div className="template-icon">
                      <Icon size={18} />
                    </div>
                    <div>
                      <span className="plan-label mb-1">{item.badge}</span>
                      <strong>{item.title}</strong>
                      <p>{item.description}</p>
                    </div>
                    <span className="radio-dot">{template === item.id && <i />}</span>
                  </button>
                )
              })}
            </div>
            <div>
              <button
                className="spec-toggle-pill"
                type="button"
                aria-expanded={showTemplateOutline}
                aria-controls="template-outline-matrix"
                onClick={() => setShowTemplateOutline((open) => !open)}
              >
                <ChevronDown
                  size={15}
                  className={
                    showTemplateOutline ? 'rotate-180 transition-transform' : 'transition-transform'
                  }
                />
                Matriks Bab Template ({selectedTemplate.chapters.length} Bab)
              </button>
              {showTemplateOutline && (
                <div
                  className="template-outline-matrix"
                  id="template-outline-matrix"
                  aria-label={`Struktur bab ${selectedTemplate.title}`}
                >
                  <p className="eyebrow">
                    TEMPLATE {selectedTemplate.id} · {selectedTemplate.chapters.length} BAB
                  </p>
                  <ol className="template-outline-list">
                    {selectedTemplate.chapters.map((chapter, index) => (
                      <li key={chapter}>
                        {String(index + 1).padStart(2, '0')} · {chapter}
                      </li>
                    ))}
                  </ol>
                </div>
              )}
            </div>
          </section>

          <section className="form-section context-section-form">
            <div className="section-label">
              <span>03</span>
              <div>
                <h2>Konteks proyek</h2>
                <p>Unggah audio atau tuliskan penjelasan singkat</p>
              </div>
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
                    onAudioFileSelect(event.target.files?.[0] || null)
                    event.target.value = ''
                  }}
                />
                {audioFile ? (
                  <div className="audio-selected">
                    <div className="audio-file-icon">
                      <AudioLines size={18} />
                    </div>
                    <div>
                      <strong>{audioFile.name}</strong>
                      <p>{Math.max(1, Math.round(audioFile.size / 1024))} KB</p>
                    </div>
                    <button
                      className="clear-audio-button"
                      type="button"
                      onClick={() => onAudioFileSelect(null)}
                      aria-label="Hapus audio"
                    >
                      <X size={15} />
                    </button>
                  </div>
                ) : (
                  <div className="audio-input-actions">
                    <button
                      className="upload-zone"
                      type="button"
                      onClick={() => audioInputRef.current?.click()}
                      disabled={isRecording || isPreparingRecording}
                    >
                      <span>
                        <Upload size={19} />
                      </span>
                      <strong>Unggah memo suara</strong>
                      <small>MP3, WAV, M4A · maks. {MAX_AUDIO_MB} MB</small>
                    </button>
                    <button
                      className={`record-audio-button ${isRecording ? 'recording' : ''}`}
                      type="button"
                      onClick={isRecording ? onStopRecording : onStartRecording}
                      disabled={isPreparingRecording}
                    >
                      {isRecording ? <Square size={15} /> : <Mic size={15} />}
                      {isRecording ? 'Selesai rekam' : 'Rekam memo suara'}
                    </button>
                    {isPreparingRecording && (
                      <small className="recording-status">Mengonversi rekaman ke WAV...</small>
                    )}
                  </div>
                )}
              </div>
              <div className="notes-field">
                <label className="field-label" htmlFor="notes">
                  Catatan teks
                </label>
                <div className="notes-editor-frame">
                  <textarea
                    id="notes"
                    value={notes}
                    onChange={(event) => onNotesChange(event.target.value)}
                    placeholder="Jelaskan tujuan, manfaat, dan target pengguna proyek..."
                  />
                </div>
              </div>
            </div>
          </section>

          <div className="form-footer">
            <div className="privacy-note">
              <LockKeyhole size={15} />
              <span>
                <strong>Keamanan aktif</strong> Berkas sensitif akan diblokir otomatis
              </span>
            </div>
            <div className="footer-actions">
              <button
                className="help-button"
                type="button"
                aria-expanded={showHelp}
                aria-controls="setup-help-panel"
                onClick={() => setShowHelp((open) => !open)}
              >
                <Info size={16} /> Bantuan
              </button>
              <button
                className="generate-button"
                type="button"
                onClick={onGenerate}
                disabled={isGenerating || isRecording || isPreparingRecording}
              >
                Generate Documents
                <ArrowRight size={18} />
              </button>
            </div>
          </div>

          {showHelp && (
            <section className="help-panel" id="setup-help-panel" aria-label="Panduan pengisian">
              <div className="help-panel-header">
                <strong>Panduan Pengisian &amp; Hybrid Guardrails</strong>
                <button type="button" onClick={() => setShowHelp(false)} aria-label="Tutup panduan">
                  <X size={14} />
                </button>
              </div>
              <ul>
                <li>
                  <strong>Format URL GitHub:</strong> Masukkan tautan repositori publik yang valid,
                  misalnya <code>https://github.com/owner/repo</code>.
                </li>
                <li>
                  <strong>Isolasi Folder (Opsional):</strong> Batasi pemindaian dengan nama folder
                  dipisah koma seperti <code>src, app</code>. Berkas sensitif (<code>.env</code>,{' '}
                  <code>*.key</code>, kredensial) selalu diblokir otomatis.
                </li>
                <li>
                  <strong>Konteks Audio / Teks:</strong> Wajib mengisi minimal satu konteks: unggah
                  atau rekam memo suara (<code>.mp3</code>, <code>.wav</code>, <code>.m4a</code>{' '}
                  maks. {MAX_AUDIO_MB} MB) atau tulis catatan teks.
                </li>
                <li>
                  <strong>Hybrid Guardrails:</strong> Bagian <code>AUTOMATE</code> (&gt; 90%)
                  terverifikasi otomatis, <code>AUGMENT</code> (70%–90%) diberi penanda untuk
                  tinjauan manusia, dan <code>NEEDS_INPUT</code> (&lt; 70%) dapat disunting langsung
                  atau dikirim ulang untuk generasi klarifikasi sebelum ekspor.
                </li>
              </ul>
            </section>
          )}
        </div>
      </main>
    </div>
  )
}
