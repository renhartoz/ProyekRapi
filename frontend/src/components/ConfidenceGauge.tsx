import { CircleAlert, Info, ShieldCheck, type LucideIcon } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { AutonomyMode } from '../types'

export interface ConfidenceGaugeProps {
  score: number
  autonomyMode?: AutonomyMode
}

type ConfidenceTier = 'automate' | 'augment' | 'needs-input'

interface TierConfig {
  label: string
  icon: LucideIcon
  barClassName: string
  badgeClassName: string
}

const TIER_CONFIG: Record<ConfidenceTier, TierConfig> = {
  automate: {
    label: 'Siap Ekspor',
    icon: ShieldCheck,
    barClassName: 'bg-success',
    badgeClassName: 'border-success bg-success-muted text-success-muted-foreground',
  },
  augment: {
    label: 'Perlu Tinjauan',
    icon: Info,
    barClassName: 'bg-warning',
    badgeClassName: 'border-warning bg-warning-muted text-warning-muted-foreground',
  },
  'needs-input': {
    label: 'Perlu Klarifikasi',
    icon: CircleAlert,
    barClassName: 'bg-destructive',
    badgeClassName: 'border-destructive bg-destructive-muted text-destructive-muted-foreground',
  },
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
  const config = TIER_CONFIG[tier]
  const Icon = config.icon

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-sm text-muted-foreground">Confidence keseluruhan</span>
        <strong className="font-mono text-base font-semibold tabular-nums">{clamped}%</strong>
      </div>
      <div
        className="confidence-gauge h-2 w-full overflow-hidden rounded-sm bg-muted"
        role="progressbar"
        aria-label="Confidence keseluruhan"
        aria-valuenow={clamped}
        aria-valuemin={0}
        aria-valuemax={100}
        data-tier={tier}
      >
        <div
          className={cn('h-full rounded-sm transition-[width] duration-300', config.barClassName)}
          style={{ width: `${clamped}%` }}
        />
      </div>
      <span
        className={cn(
          'inline-flex w-fit items-center gap-1.5 self-start rounded-sm border px-2.5 py-1 text-xs font-semibold',
          config.badgeClassName,
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        {config.label}
      </span>
    </div>
  )
}
