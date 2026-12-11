import { CircleAlert, Info, ShieldCheck } from 'lucide-react'
import type { AutonomyMode } from '../types'

export interface ConfidenceGaugeProps {
  score: number
  autonomyMode?: AutonomyMode
}

type ConfidenceTier = 'automate' | 'augment' | 'needs-input'

const GAUGE_RADIUS = 22
const GAUGE_CIRCUMFERENCE = 2 * Math.PI * GAUGE_RADIUS

const TIER_LABELS: Record<ConfidenceTier, string> = {
  automate: 'Siap Ekspor',
  augment: 'Perlu Tinjauan',
  'needs-input': 'Perlu Klarifikasi',
}

const TIER_BADGE_CLASSES: Record<ConfidenceTier, string> = {
  automate: 'border-tertiary bg-tertiary-fixed text-on-tertiary-fixed',
  augment: 'border-secondary bg-secondary-fixed text-on-secondary-fixed',
  'needs-input': 'border-error bg-error-container text-on-error-container',
}

function resolveTier(score: number, autonomyMode?: AutonomyMode): ConfidenceTier {
  if (autonomyMode === 'AUTOMATE' || (autonomyMode === undefined && score > 90)) {
    return 'automate'
  }
  if (autonomyMode === 'AUGMENT' || (autonomyMode === undefined && score >= 70)) {
    return 'augment'
  }
  return 'needs-input'
}

export function ConfidenceGauge({ score, autonomyMode }: ConfidenceGaugeProps) {
  const clamped = Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0
  const tier = resolveTier(clamped, autonomyMode)
  const dashOffset = GAUGE_CIRCUMFERENCE * (1 - clamped / 100)
  const TierIcon = tier === 'automate' ? ShieldCheck : tier === 'augment' ? Info : CircleAlert

  return (
    <div
      className="confidence-gauge"
      role="progressbar"
      aria-label="Confidence keseluruhan"
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <svg
        className="confidence-gauge-svg"
        viewBox="0 0 56 56"
        width="52"
        height="52"
        aria-hidden="true"
      >
        <circle
          className="confidence-gauge-track"
          cx="28"
          cy="28"
          r={GAUGE_RADIUS}
          fill="none"
          strokeWidth="4"
        />
        <circle
          className={`confidence-gauge-progress ${tier}`}
          cx="28"
          cy="28"
          r={GAUGE_RADIUS}
          fill="none"
          strokeWidth="4"
          strokeDasharray={GAUGE_CIRCUMFERENCE}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <div className="flex min-w-0 flex-1 flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2 text-[0.86rem]">
          <span>Confidence keseluruhan</span>
          <strong className="font-mono text-base">{clamped}%</strong>
        </div>
        <span
          className={`confidence-gauge-tier ${tier} inline-flex items-center gap-1.5 self-start border px-2.5 py-1 font-label text-[0.72rem] font-semibold tracking-wider whitespace-nowrap ${TIER_BADGE_CLASSES[tier]}`}
        >
          <TierIcon size={13} />
          {TIER_LABELS[tier]}
        </span>
      </div>
    </div>
  )
}
