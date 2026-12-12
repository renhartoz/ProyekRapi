import { useEffect, useState, type PointerEvent } from 'react'
import { Check, LoaderCircle } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Card, CardContent } from '../../components/ui/card'
import { Progress } from '../../components/ui/progress'
import { cn } from '../../lib/utils'
import type { Page, Plan, Theme } from '../../types'

const STEP_ADVANCE_INTERVAL_MS = 1_200

export interface GeneratingViewProps {
  hasAudio: boolean
  isGenerating: boolean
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

  if (isGenerating !== prevIsGenerating) {
    setPrevIsGenerating(isGenerating)
    setElapsedStepIndex(0)
  }

  useEffect(() => {
    if (!isGenerating) return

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
  }, [hasAudio, isGenerating])

  const activeStepIndex = isGenerating ? elapsedStepIndex : 0

  const steps = [
    { label: 'Scanning Repo', note: null },
    { label: 'Filtering Security', note: null },
    {
      label: 'Transcribing Audio',
      note: hasAudio ? 'Memo suara diproses' : 'Dilewati: tanpa audio',
    },
    { label: 'Generating Docs', note: null },
  ]

  const progressValue = Math.min(90, Math.round(((activeStepIndex + 1) / steps.length) * 100))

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
      <div className="generating-page flex flex-col gap-6">
        <Card className="generating-card mx-auto w-full max-w-xl">
          <CardContent className="flex flex-col items-center gap-5 text-center">
            <svg
              className="generating-ring generating-spinner"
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
              <p className="text-sm text-muted-foreground">
                AI sedang memproses repositori dan konteks proyek.
              </p>
            </div>
            <Progress
              value={progressValue}
              aria-label="Progres generasi dokumen"
              className="w-full"
            />
            <div className="generation-steps flex w-full flex-col gap-2">
              {steps.map((step, index) => {
                const isComplete = index < activeStepIndex
                const isActive = index === activeStepIndex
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
                    key={step.label}
                    aria-current={isActive ? 'step' : undefined}
                  >
                    <span className="flex size-6 shrink-0 items-center justify-center font-mono text-xs">
                      {isComplete ? (
                        <Check size={13} aria-hidden="true" />
                      ) : isActive ? (
                        <LoaderCircle size={13} aria-hidden="true" />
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
          </CardContent>
        </Card>
      </div>
    </AppShell>
  )
}
