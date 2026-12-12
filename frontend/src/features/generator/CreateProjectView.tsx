import { useState, type PointerEvent } from 'react'
import { ArrowRight, CircleAlert, FolderGit, FolderLock, Info, LockKeyhole, X } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Card, CardContent } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { Separator } from '../../components/ui/separator'
import { MAX_AUDIO_MB } from '../../lib/audio'
import { isMockApi } from '../../services/projectApi'
import type { Page, Plan, ProjectMetrics, TemplateType, Theme } from '../../types'
import { ContextComposer } from './ContextComposer'
import { MetricsStep } from './MetricsStep'
import { SetupRail } from './SetupRail'
import { TemplatePicker } from './TemplatePicker'

interface SectionHeadingProps {
  number: string
  title: string
  description: string
}

function SectionHeading({ number, title, description }: SectionHeadingProps) {
  return (
    <div className="flex items-start gap-3">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-md border border-border bg-secondary font-mono text-xs font-bold text-primary">
        {number}
      </span>
      <div className="min-w-0">
        <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
    </div>
  )
}

export interface CreateProjectViewProps {
  repoUrl: string
  allowedFolders: string
  template: TemplateType
  audioFile: File | null
  notes: string
  metrics: ProjectMetrics
  notice: string
  isRecording: boolean
  isPreparingRecording: boolean
  isGenerating: boolean
  unreadCount: number
  logoSrc?: string
  profileImageUrl: string
  theme: Theme
  onThemeChange: (theme: Theme) => void
  plan: Plan
  profileName: string
  onRepoUrlChange: (value: string) => void
  onAllowedFoldersChange: (value: string) => void
  onTemplateChange: (value: TemplateType) => void
  onAudioFileSelect: (file: File | null) => void
  onNotesChange: (value: string) => void
  onMetricsChange: (metrics: ProjectMetrics) => void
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
  metrics,
  notice,
  isRecording,
  isPreparingRecording,
  isGenerating,
  unreadCount,
  profileImageUrl,
  theme,
  onThemeChange,
  plan,
  profileName,
  onRepoUrlChange,
  onAllowedFoldersChange,
  onTemplateChange,
  onAudioFileSelect,
  onNotesChange,
  onMetricsChange,
  onStartRecording,
  onStopRecording,
  onGenerate,
  onNavigate,
  onProfileImageError,
}: CreateProjectViewProps) {
  const [showHelp, setShowHelp] = useState(false)
  const [showTemplateOutline, setShowTemplateOutline] = useState(false)

  return (
    <AppShell
      activePage="create"
      title="Buat Dokumen"
      eyebrow="DOKUMEN OTOMATIS"
      theme={theme}
      onThemeChange={onThemeChange}
      unreadCount={unreadCount}
      plan={plan}
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      onNavigate={onNavigate}
      onProfileImageError={onProfileImageError}
    >
      <div className="setup-page flex flex-col gap-6">
        {isMockApi && (
          <div className="mode-banner" role="status">
            <Info size={15} aria-hidden="true" />
            <span>
              <strong>Mode Demo Aktif</strong> · Aplikasi menggunakan data contoh lokal. Atur{' '}
              <code>VITE_API_MODE=api</code> untuk menghubungkan backend langsung.
            </span>
          </div>
        )}

        {notice && (
          <Alert className="form-error">
            <CircleAlert className="size-4" aria-hidden="true" />
            <AlertDescription>{notice}</AlertDescription>
          </Alert>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_320px] lg:items-start">
          <div className="flex min-w-0 flex-col gap-6">
            <Card>
              <CardContent className="flex flex-col gap-4">
                <SectionHeading
                  number="01"
                  title="Sumber proyek"
                  description="Masukkan repositori dan folder yang boleh dipindai"
                />
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="repo" className="text-sm font-semibold">
                    URL Repositori GitHub
                  </label>
                  <div className="relative">
                    <FolderGit
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="repo"
                      type="url"
                      className="pl-9"
                      value={repoUrl}
                      onChange={(event) => onRepoUrlChange(event.target.value)}
                      placeholder="https://github.com/username/repository"
                    />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5">
                  <label
                    htmlFor="folders"
                    className="flex items-center gap-2 text-sm font-semibold"
                  >
                    Folder yang diizinkan
                    <span className="text-xs font-normal text-muted-foreground">Opsional</span>
                  </label>
                  <div className="relative">
                    <FolderLock
                      className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <Input
                      id="folders"
                      type="text"
                      className="pl-9"
                      value={allowedFolders}
                      onChange={(event) => onAllowedFoldersChange(event.target.value)}
                      placeholder="src, app, docs"
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-4">
                <SectionHeading
                  number="02"
                  title="Pilih template"
                  description="Tentukan format dokumen yang akan dibuat"
                />
                <TemplatePicker
                  template={template}
                  onTemplateChange={onTemplateChange}
                  showOutline={showTemplateOutline}
                  onToggleOutline={() => setShowTemplateOutline((open) => !open)}
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-4">
                <SectionHeading
                  number="03"
                  title="Konteks proyek"
                  description="Unggah audio atau tuliskan penjelasan singkat"
                />
                <ContextComposer
                  audioFile={audioFile}
                  notes={notes}
                  isRecording={isRecording}
                  isPreparingRecording={isPreparingRecording}
                  onAudioFileSelect={onAudioFileSelect}
                  onNotesChange={onNotesChange}
                  onStartRecording={onStartRecording}
                  onStopRecording={onStopRecording}
                />
              </CardContent>
            </Card>

            <Card>
              <CardContent className="flex flex-col gap-4">
                <SectionHeading
                  number="04"
                  title="Fakta & metrik"
                  description="Lengkapi metrik bisnis sebagai klaim pengguna, bukan fakta terverifikasi"
                />
                <MetricsStep metrics={metrics} onChange={onMetricsChange} />
              </CardContent>
            </Card>
          </div>

          <SetupRail
            template={template}
            hasAudio={Boolean(audioFile)}
            hasNotes={notes.trim().length > 0}
            isMockApi={isMockApi}
          />
        </div>

        <div className="flex flex-col gap-4 border-t border-border pt-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <LockKeyhole className="size-4 shrink-0" aria-hidden="true" />
            <span>
              <strong className="font-medium text-foreground">Keamanan aktif</strong> Berkas
              sensitif akan diblokir otomatis
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              className="help-button inline-flex items-center gap-2 rounded-md border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              type="button"
              aria-expanded={showHelp}
              aria-controls="setup-help-panel"
              onClick={() => setShowHelp((open) => !open)}
            >
              <Info size={16} aria-hidden="true" />
              Bantuan
            </button>
            <button
              className="generate-button inline-flex items-center gap-2 rounded-md bg-primary px-5 py-2.5 text-sm font-semibold text-primary-foreground transition-colors hover:bg-primary/90 disabled:pointer-events-none disabled:opacity-50"
              type="button"
              onClick={onGenerate}
              disabled={isGenerating || isRecording || isPreparingRecording}
            >
              Generate Documents
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>

        {showHelp && (
          <section
            className="help-panel rounded-lg border border-border bg-card p-5"
            id="setup-help-panel"
            aria-label="Panduan pengisian"
          >
            <div className="flex items-center justify-between gap-2">
              <strong className="text-sm font-semibold">
                Panduan Pengisian &amp; Hybrid Guardrails
              </strong>
              <button
                className="flex size-8 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                type="button"
                onClick={() => setShowHelp(false)}
                aria-label="Tutup panduan"
              >
                <X size={14} aria-hidden="true" />
              </button>
            </div>
            <Separator className="my-4" />
            <ul className="flex list-disc flex-col gap-2 pl-5 text-sm text-muted-foreground">
              <li>
                <strong className="text-foreground">Format URL GitHub:</strong> Masukkan tautan
                repositori publik yang valid, misalnya <code>https://github.com/owner/repo</code>.
              </li>
              <li>
                <strong className="text-foreground">Isolasi Folder (Opsional):</strong> Batasi
                pemindaian dengan nama folder dipisah koma seperti <code>src, app</code>. Berkas
                sensitif (<code>.env</code>, <code>*.key</code>, kredensial) selalu diblokir
                otomatis.
              </li>
              <li>
                <strong className="text-foreground">Konteks Audio / Teks:</strong> Wajib mengisi
                minimal satu konteks: unggah atau rekam memo suara (<code>.mp3</code>,{' '}
                <code>.wav</code>, <code>.m4a</code> maks. {MAX_AUDIO_MB} MB) atau tulis catatan
                teks.
              </li>
              <li>
                <strong className="text-foreground">Hybrid Guardrails:</strong> Bagian{' '}
                <code>AUTOMATE</code> (&gt; 90%) terverifikasi otomatis, <code>AUGMENT</code>
                (70%–90%) diberi penanda untuk tinjauan manusia, dan <code>NEEDS_INPUT</code> (&lt;
                70%) dapat disunting langsung atau dikirim ulang untuk generasi klarifikasi sebelum
                ekspor.
              </li>
            </ul>
          </section>
        )}
      </div>
    </AppShell>
  )
}
