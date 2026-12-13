import { useEffect, useState, type PointerEvent } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Card, CardContent } from '../../components/ui/card'
import { Progress } from '../../components/ui/progress'
import { cn } from '../../lib/utils'
import type { JobStatusResponse, JobStep, Page, Plan, Theme } from '../../types'

const STEP_ADVANCE_INTERVAL_MS = 1_200

interface GeneratingStep {
  key: string
  label: string
  note: string | null
}

const ASYNC_STEPS: ReadonlyArray<{ step: JobStep; label: string }> = [
  { step: 'QUEUED', label: 'Menunggu antrean pekerjaan' },
  { step: 'SCANNING', label: 'Memindai repositori' },
  { step: 'FILTERING', label: 'Menyaring berkas sensitif' },
  { step: 'TRANSCRIBING', label: 'Transkripsi memo suara' },
  { step: 'EMBEDDING', label: 'Menyiapkan embedding konteks' },
  { step: 'RETRIEVING', label: 'Mengambil referensi relevan' },
  { step: 'GENERATING_README', label: 'Menyusun README teknis' },
  { step: 'GENERATING_SECTIONS', label: 'Menyusun bagian proposal' },
  { step: 'VERIFYING', label: 'Memverifikasi kualitas dokumen' },
  { step: 'PERSISTING', label: 'Menyimpan hasil proyek' },
  { step: 'COMPLETED', label: 'Selesai' },
]

function asyncStepIndex(step: JobStep): number {
  const index = ASYNC_STEPS.findIndex((item) => item.step === step)
  return index >= 0 ? index : 0
}

export interface GeneratingViewProps {
  hasAudio: boolean
  isGenerating: boolean
  jobStatus?: JobStatusResponse | null
  simulateProgress?: boolean
  syncNotice?: string
  unreadCount: number
  logoSrc?: string
  profileImageUrl: string
  theme: Theme
  onThemeChange: (theme: Theme) => void
  plan: Plan
  profileName: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onSpotlight?: (event: PointerEvent<HTMLElement>) => void
}

export function GeneratingView({
  hasAudio,
  isGenerating,
  jobStatus = null,
  simulateProgress = true,
  syncNotice = '',
  unreadCount,
  profileImageUrl,
  theme,
  onThemeChange,
  plan,
  profileName,
  onNavigate,
  onProfileImageError,
}: GeneratingViewProps) {
  const [elapsedStepIndex, setElapsedStepIndex] = useState(0)
  const [prevIsGenerating, setPrevIsGenerating] = useState(isGenerating)
  const shouldSimulate = simulateProgress && !jobStatus

  if (isGenerating !== prevIsGenerating) {
    setPrevIsGenerating(isGenerating)
    setElapsedStepIndex(0)
  }

  useEffect(() => {
    if (!isGenerating || !shouldSimulate) return

    const timerId = window.setInterval(() => {
      setElapsedStepIndex((current) => {
        if (current === 0) return 1
        if (current === 1) return hasAudio ? 2 : 3
        return 3
      })
    }, STEP_ADVANCE_INTERVAL_MS)

    return () => {
      window.clearInterval(timerId)
    }
  }, [hasAudio, isGenerating, shouldSimulate])

  const demoSteps: GeneratingStep[] = [
    { key: 'scanning', label: 'Scanning Repo', note: null },
    { key: 'filtering', label: 'Filtering Security', note: null },
    {
      key: 'transcribing',
      label: 'Transcribing Audio',
      note: hasAudio ? 'Memo suara diproses' : 'Dilewati: tanpa audio',
    },
    { key: 'generating', label: 'Generating Docs', note: null },
  ]

  const asyncSteps: GeneratingStep[] = ASYNC_STEPS.map((item) => ({
    key: item.step,
    label: item.label,
    note: item.step === 'TRANSCRIBING' && !hasAudio ? 'Dilewati: tanpa audio' : null,
  }))

  const usesAsyncSteps = Boolean(jobStatus) || !simulateProgress
  const steps = usesAsyncSteps ? asyncSteps : demoSteps
  const isCompleted = jobStatus?.status === 'COMPLETED'
  const activeStepIndex = jobStatus
    ? asyncStepIndex(jobStatus.step)
    : usesAsyncSteps
      ? -1
      : isGenerating
        ? elapsedStepIndex
        : 0
  const progressValue = jobStatus
    ? Math.max(0, Math.min(100, Math.round(jobStatus.progress)))
    : shouldSimulate
      ? Math.min(90, Math.round(((activeStepIndex + 1) / steps.length) * 100))
      : 0
  const caption = syncNotice
    ? 'AI sedang memproses repositori dan memo suara Anda.'
    : jobStatus || simulateProgress
      ? 'AI sedang memproses repositori dan konteks proyek.'
      : 'Menunggu status pekerjaan dari server.'
  const showsJobTimeline = !syncNotice

  return (
    <AppShell
      activePage="create"
      title="Membuat Dokumen"
      eyebrow="SEDANG MEMPROSES"
      theme={theme}
      onThemeChange={onThemeChange}
      unreadCount={unreadCount}
      plan={plan}
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      onNavigate={onNavigate}
      onProfileImageError={onProfileImageError}
    >
      <div className="generating-page flex flex-col gap-6" aria-busy={isGenerating}>
        <Card className="generating-card mx-auto w-full max-w-xl">
          <CardContent className="flex flex-col items-center gap-5 text-center">
            <svg
              className="generating-ring generating-spinner animate-spin motion-reduce:animate-none"
              width="44"
              height="44"
              viewBox="0 0 44 44"
              fill="none"
              aria-hidden="true"
            >
              <circle
                cx="22"
                cy="22"
                r="18"
                stroke="currentColor"
                strokeOpacity="0.2"
                strokeWidth="2"
              />
              <path d="M22 4a18 18 0 0 1 18 18" stroke="currentColor" strokeWidth="2" />
            </svg>
            <div className="flex flex-col gap-1">
              <p className="text-sm text-muted-foreground">{caption}</p>
              {syncNotice && (
                <p className="text-xs text-muted-foreground" role="status">
                  {syncNotice}
                </p>
              )}
            </div>
            {showsJobTimeline && (
              <>
                <Progress
                  value={progressValue}
                  aria-label="Progres generasi dokumen"
                  className="w-full"
                />
                <div className="generation-steps flex w-full flex-col gap-2">
                  {steps.map((step, index) => {
                    const isComplete = isCompleted
                      ? index <= activeStepIndex
                      : index < activeStepIndex
                    const isActive = !isCompleted && index === activeStepIndex
                    return (
                      <div
                        className={cn(
                          'generation-step flex items-center gap-3 rounded-md border px-3 py-2 text-left',
                          isComplete
                            ? 'complete border-border text-muted-foreground'
                            : isActive
                              ? 'active border-primary'
                              : 'border-border text-muted-foreground',
                        )}
                        key={step.key}
                        aria-current={isActive ? 'step' : undefined}
                      >
                        <span className="flex size-6 shrink-0 items-center justify-center font-mono text-xs">
                          {isComplete ? (
                            <Check size={13} aria-hidden="true" />
                          ) : isActive ? (
                            <LoaderCircle
                              size={13}
                              className="animate-spin motion-reduce:animate-none"
                              aria-hidden="true"
                            />
                          ) : (
                            String(index + 1).padStart(2, '0')
                          )}
                        </span>
                        <p className="min-w-0 text-sm font-medium">
                          {step.label}
                          {step.note && (
                            <small className="block font-mono text-xs text-muted-foreground">
                              {step.note}
                            </small>
                          )}
                        </p>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
          </CardContent>
        </Card>
      </div>
    </AppShell>
  )
}
