import { useState } from 'react'
import { Plus, Trash2, TrendingUp } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Input } from '../../components/ui/input'
import { Textarea } from '../../components/ui/textarea'
import { metricSourceLabel } from '../../lib/projectMetrics'
import type { ImpactMetric, ProjectMetrics } from '../../types'

function splitList(value: string): string[] {
  return value
    .split('\n')
    .map((item) => item.trim())
    .filter((item) => item.length > 0)
}

export interface MetricsStepProps {
  metrics: ProjectMetrics
  onChange: (metrics: ProjectMetrics) => void
}

export function MetricsStep({ metrics, onChange }: MetricsStepProps) {
  const [competitorsText, setCompetitorsText] = useState(metrics.competitors.join('\n'))
  const [assumptionsText, setAssumptionsText] = useState(metrics.assumptions.join('\n'))

  const updateField = (field: 'target_users' | 'problem' | 'solution', value: string) => {
    onChange({ ...metrics, [field]: value })
  }

  const updateImpactMetric = (index: number, patch: Partial<ImpactMetric>) => {
    const nextMetrics = metrics.impact_metrics.map((metric, metricIndex) =>
      metricIndex === index ? { ...metric, ...patch } : metric,
    )
    onChange({ ...metrics, impact_metrics: nextMetrics })
  }

  const addImpactMetric = () => {
    onChange({
      ...metrics,
      impact_metrics: [...metrics.impact_metrics, { value: 0, unit: '%', source: '' }],
    })
  }

  const removeImpactMetric = (index: number) => {
    onChange({
      ...metrics,
      impact_metrics: metrics.impact_metrics.filter(
        (_metric, metricIndex) => metricIndex !== index,
      ),
    })
  }

  return (
    <div className="metrics-step flex flex-col gap-5">
      <div className="rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
        Semua nilai di bawah ini adalah klaim pengguna. Setiap metrik akan diberi label{' '}
        <Badge variant="outline" className="mx-0.5 font-mono text-[10px]">
          user-provided
        </Badge>
        atau{' '}
        <Badge variant="outline" className="mx-0.5 font-mono text-[10px]">
          assumption
        </Badge>
        dan tidak pernah disajikan sebagai fakta terverifikasi.
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="metrics-target-users" className="text-sm font-semibold">
            Target pengguna
          </label>
          <Input
            id="metrics-target-users"
            value={metrics.target_users}
            maxLength={2000}
            placeholder="Contoh: UMKM kuliner di kota tier-2"
            onChange={(event) => updateField('target_users', event.target.value)}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="metrics-problem" className="text-sm font-semibold">
            Masalah
          </label>
          <Textarea
            id="metrics-problem"
            value={metrics.problem}
            maxLength={4000}
            rows={3}
            placeholder="Masalah utama yang diselesaikan"
            onChange={(event) => updateField('problem', event.target.value)}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="metrics-solution" className="text-sm font-semibold">
            Solusi
          </label>
          <Textarea
            id="metrics-solution"
            value={metrics.solution}
            maxLength={4000}
            rows={3}
            placeholder="Pendekatan solusi yang diusulkan"
            onChange={(event) => updateField('solution', event.target.value)}
          />
        </div>
      </div>

      <section className="flex flex-col gap-3" aria-labelledby="metrics-impact-heading">
        <div className="flex items-center justify-between gap-2">
          <h3 id="metrics-impact-heading" className="flex items-center gap-2 text-sm font-semibold">
            <TrendingUp className="size-4 text-primary" aria-hidden="true" />
            Metrik dampak
          </h3>
          <Button type="button" variant="outline" size="sm" onClick={addImpactMetric}>
            <Plus className="size-4" aria-hidden="true" />
            Tambah metrik
          </Button>
        </div>

        {metrics.impact_metrics.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Belum ada metrik dampak. Tambahkan nilai, satuan, dan sumber klaim.
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {metrics.impact_metrics.map((metric, index) => (
              <div
                key={index}
                className="impact-metric-row grid grid-cols-1 gap-2 rounded-md border border-border p-3 sm:grid-cols-[110px_1fr_1fr_auto] sm:items-end"
              >
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`metric-value-${index}`}
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Nilai
                  </label>
                  <Input
                    id={`metric-value-${index}`}
                    type="number"
                    min="0"
                    step="any"
                    value={metric.value}
                    onChange={(event) =>
                      updateImpactMetric(index, {
                        value: Math.max(0, Number(event.target.value) || 0),
                      })
                    }
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`metric-unit-${index}`}
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Satuan
                  </label>
                  <Input
                    id={`metric-unit-${index}`}
                    value={metric.unit}
                    maxLength={64}
                    placeholder="%, pengguna, jam"
                    onChange={(event) => updateImpactMetric(index, { unit: event.target.value })}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <label
                    htmlFor={`metric-source-${index}`}
                    className="text-xs font-medium text-muted-foreground"
                  >
                    Sumber klaim
                  </label>
                  <Input
                    id={`metric-source-${index}`}
                    value={metric.source}
                    maxLength={500}
                    placeholder="survei awal atau assumption"
                    onChange={(event) => updateImpactMetric(index, { source: event.target.value })}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 sm:justify-end">
                  <Badge variant="outline" className="font-mono text-[10px]">
                    {metricSourceLabel(metric)}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    aria-label={`Hapus metrik ${index + 1}`}
                    onClick={() => removeImpactMetric(index)}
                  >
                    <Trash2 className="size-4" aria-hidden="true" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="metrics-competitors" className="text-sm font-semibold">
            Kompetitor
          </label>
          <Textarea
            id="metrics-competitors"
            value={competitorsText}
            rows={3}
            placeholder={'Satu kompetitor per baris\nContoh: Stokku'}
            onChange={(event) => {
              setCompetitorsText(event.target.value)
              onChange({ ...metrics, competitors: splitList(event.target.value) })
            }}
          />
          <p className="text-xs text-muted-foreground">Satu kompetitor per baris.</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="metrics-assumptions" className="text-sm font-semibold">
            Asumsi
          </label>
          <Textarea
            id="metrics-assumptions"
            value={assumptionsText}
            rows={3}
            placeholder={'Satu asumsi per baris\nContoh: Biaya server belum divalidasi'}
            onChange={(event) => {
              setAssumptionsText(event.target.value)
              onChange({ ...metrics, assumptions: splitList(event.target.value) })
            }}
          />
          <p className="text-xs text-muted-foreground">
            Satu asumsi per baris; asumsi tidak dianggap fakta.
          </p>
        </div>
      </div>
    </div>
  )
}
