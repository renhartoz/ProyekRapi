import { useEffect, useState, type PointerEvent } from 'react'
import { Check, LoaderCircle, Sparkles } from 'lucide-react'
import { AppHeader } from '../../components/AppHeader'
import type { Page } from '../../types'

const STEP_ADVANCE_INTERVAL_MS = 1_200

export interface GeneratingViewProps {
  hasAudio: boolean
  isGenerating: boolean
  unreadCount: number
  logoSrc: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onSpotlight: (event: PointerEvent<HTMLElement>) => void
}

export function GeneratingView({
  hasAudio,
  isGenerating,
  unreadCount,
  logoSrc,
  profileImageUrl,
  onNavigate,
  onProfileImageError,
  onSpotlight,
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

  return (
    <div className="generating-page spotlight-surface" onPointerMove={onSpotlight}>
      <AppHeader
        activePage="create"
        onNavigate={onNavigate}
        unreadCount={unreadCount}
        logoSrc={logoSrc}
        profileImageUrl={profileImageUrl}
        onProfileImageError={onProfileImageError}
      />
      <main className="generating-card">
        <div className="progress-orbit">
          <LoaderCircle className="orbit-spinner" size={42} />
          <Sparkles className="orbit-spark" size={20} />
        </div>
        <p className="eyebrow">SEDANG MEMPROSES</p>
        <h1>Menyiapkan dokumentasi Anda</h1>
        <p className="generating-subtitle">AI sedang memproses repositori dan konteks proyek.</p>
        <div className="generation-steps">
          {steps.map((step, index) => {
            const isComplete = index < activeStepIndex
            const isActive = index === activeStepIndex
            const stateClass = isComplete ? ' complete' : isActive ? ' active' : ''
            return (
              <div className={`generation-step${stateClass}`} key={step.label}>
                <span>
                  {isComplete ? (
                    <Check size={13} />
                  ) : isActive ? (
                    <LoaderCircle size={13} />
                  ) : (
                    index + 1
                  )}
                </span>
                <p>
                  {step.label}
                  {step.note && <small>{step.note}</small>}
                </p>
              </div>
            )
          })}
        </div>
      </main>
    </div>
  )
}
