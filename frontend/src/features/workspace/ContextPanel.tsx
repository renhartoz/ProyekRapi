import { useState } from 'react'
import {
  AudioLines,
  FileCode2,
  FolderGit,
  FolderLock,
  LockKeyhole,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react'
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from '../../components/ui/accordion'
import { Badge } from '../../components/ui/badge'
import { ConfidenceGauge } from '../../components/ConfidenceGauge'
import { metricSourceLabel } from '../../lib/projectMetrics'
import type { ProjectMetrics, ProjectResult } from '../../types'

export interface ContextPanelProps {
  projectResult: ProjectResult
  businessMetrics: ProjectMetrics | null
  showAllSafeFiles: boolean
  onToggleSafeFiles: () => void
}

export function ContextPanel({
  projectResult,
  businessMetrics,
  showAllSafeFiles,
  onToggleSafeFiles,
}: ContextPanelProps) {
  const [blockedOpen, setBlockedOpen] = useState(false)
  const [transcriptOpen, setTranscriptOpen] = useState(false)
  const [prevJobId, setPrevJobId] = useState(projectResult.job_id)

  if (projectResult.job_id !== prevJobId) {
    setPrevJobId(projectResult.job_id)
    setBlockedOpen(false)
    setTranscriptOpen(false)
  }

  const safeFiles = projectResult.security_report.safe_files ?? []
  const blockedFiles = projectResult.security_report.blocked_sensitive_files ?? []

  return (
    <div className="context-panel flex h-full min-h-0 w-full min-w-0 flex-col gap-4 overflow-hidden p-4">
      <div className="panel-heading flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            Proses Selesai
          </p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight">Konteks Proyek</h2>
        </div>
        <Badge variant="outline" className="mt-1 shrink-0">
          Selesai
        </Badge>
      </div>

      <div className="context-panel-scroll flex min-h-0 min-w-0 flex-1 flex-col gap-3 overflow-x-hidden overflow-y-auto pr-1">
        <section className="security-card flex min-w-0 shrink-0 items-start gap-3 rounded-md border border-border border-l-2 border-l-success p-3">
          <span className="security-icon flex size-8 shrink-0 items-center justify-center rounded-md border border-success bg-success-muted text-success-muted-foreground">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div className="min-w-0">
            <strong className="block text-sm font-semibold">Aman: berkas sensitif diblokir</strong>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {projectResult.security_report.scanned_files_count} dipindai
              {safeFiles.length > 0 ? ` · ${safeFiles.length} aman` : ''} · {blockedFiles.length}{' '}
              diblokir
            </p>
          </div>
        </section>

        <section className="context-section flex min-w-0 shrink-0 flex-col gap-2 rounded-md border border-border p-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-1.5 text-sm font-semibold">
              <FolderGit className="size-4 text-primary" aria-hidden="true" />
              Berkas Aman
            </h3>
            <Badge variant="secondary" className="font-mono text-xs">
              {safeFiles.length > 0
                ? safeFiles.length
                : projectResult.security_report.scanned_files_count}
            </Badge>
          </div>
          {safeFiles.length > 0 ? (
            <>
              <div className="safe-list flex min-w-0 flex-col gap-1.5" id="safe-files-list">
                {safeFiles.slice(0, showAllSafeFiles ? safeFiles.length : 4).map((file) => (
                  <div
                    className="safe-file flex min-w-0 items-center gap-2 overflow-hidden rounded-md border border-border bg-muted px-2.5 py-1.5"
                    key={file}
                  >
                    <FileCode2
                      className="size-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                    <code className="min-w-0 flex-1 truncate font-mono text-xs" title={file}>
                      {file}
                    </code>
                  </div>
                ))}
              </div>
              {safeFiles.length > 4 && (
                <button
                  className="safe-list-toggle inline-flex items-center gap-1.5 self-start rounded-md border border-border px-2.5 py-1.5 text-xs font-semibold text-muted-foreground transition-colors hover:border-primary hover:text-primary"
                  type="button"
                  onClick={onToggleSafeFiles}
                  aria-expanded={showAllSafeFiles}
                  aria-controls="safe-files-list"
                >
                  {showAllSafeFiles
                    ? 'Sembunyikan daftar'
                    : `Tampilkan semua ${safeFiles.length} berkas`}
                </button>
              )}
            </>
          ) : (
            <p className="safe-empty-summary text-xs text-muted-foreground">
              {projectResult.security_report.scanned_files_count} berkas dipindai dan aman.
            </p>
          )}
        </section>

        <Accordion
          type="single"
          collapsible
          className="shrink-0"
          value={blockedOpen ? 'blocked' : ''}
          onValueChange={(value) => setBlockedOpen(value === 'blocked')}
        >
          <AccordionItem value="blocked" className="rounded-md border border-border">
            <AccordionTrigger className="gap-2 px-3">
              <span className="flex min-w-0 items-center gap-2">
                <FolderLock className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">Berkas Sensitif Diblokir</span>
                <Badge variant="outline" className="shrink-0 font-mono text-xs">
                  {blockedFiles.length}
                </Badge>
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-3">
              {blockedFiles.length > 0 ? (
                <div className="blocked-list flex min-w-0 flex-col gap-1.5">
                  {blockedFiles.map((file) => (
                    <div
                      className="blocked-file flex min-w-0 items-center gap-2 overflow-hidden rounded-md border border-destructive/40 bg-destructive-muted px-2.5 py-1.5"
                      key={file}
                    >
                      <LockKeyhole className="size-3.5 shrink-0" aria-hidden="true" />
                      <code className="min-w-0 flex-1 truncate font-mono text-xs" title={file}>
                        {file}
                      </code>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Tidak ada berkas sensitif terdeteksi.
                </p>
              )}
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        <Accordion
          type="single"
          collapsible
          className="shrink-0"
          value={transcriptOpen ? 'transcript' : ''}
          onValueChange={(value) => setTranscriptOpen(value === 'transcript')}
        >
          <AccordionItem value="transcript" className="rounded-md border border-border">
            <AccordionTrigger className="gap-2 px-3">
              <span className="flex min-w-0 items-center gap-2">
                <AudioLines className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span className="truncate">Transkrip Audio</span>
                <Badge variant="outline" className="shrink-0 font-mono text-xs">
                  {projectResult.audio_transcript ? 'Tersedia' : 'Kosong'}
                </Badge>
              </span>
            </AccordionTrigger>
            <AccordionContent className="px-3">
              <div className="transcript-card flex flex-col gap-2 rounded-md border border-border p-3">
                <div className="audio-wave flex items-end gap-1" aria-hidden="true">
                  {[12, 18, 9, 22, 15, 26, 12, 19, 28, 16, 10, 22, 14, 18].map((height, index) => (
                    <i key={index} style={{ height }} />
                  ))}
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {projectResult.audio_transcript || 'Tidak ada transkrip audio untuk proyek ini.'}
                </p>
              </div>
            </AccordionContent>
          </AccordionItem>
        </Accordion>

        {businessMetrics && (
          <section className="business-metrics-card flex min-w-0 shrink-0 flex-col gap-2 rounded-md border border-border p-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                <TrendingUp className="size-4 text-primary" aria-hidden="true" />
                Metrik bisnis
              </h3>
              <Badge variant="outline" className="font-mono text-[10px]">
                User-provided
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Klaim pengguna dan asumsi, bukan fakta terverifikasi.
            </p>

            {businessMetrics.target_users.trim() && (
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Target pengguna
                </span>
                <p className="text-xs">{businessMetrics.target_users}</p>
              </div>
            )}
            {businessMetrics.problem.trim() && (
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Masalah
                </span>
                <p className="text-xs">{businessMetrics.problem}</p>
              </div>
            )}
            {businessMetrics.solution.trim() && (
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Solusi
                </span>
                <p className="text-xs">{businessMetrics.solution}</p>
              </div>
            )}

            {businessMetrics.impact_metrics.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  <Target className="size-3.5" aria-hidden="true" />
                  Metrik dampak
                </span>
                {businessMetrics.impact_metrics.map((metric, index) => (
                  <div
                    className="impact-metric flex items-start justify-between gap-2"
                    key={`${metric.unit}-${index}`}
                  >
                    <span className="text-xs tabular-nums">
                      {metric.value} {metric.unit}
                    </span>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      {metricSourceLabel(metric)}
                    </Badge>
                  </div>
                ))}
              </div>
            )}

            {businessMetrics.competitors.length > 0 && (
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Kompetitor
                </span>
                <p className="text-xs">{businessMetrics.competitors.join(', ')}</p>
              </div>
            )}

            {businessMetrics.assumptions.length > 0 && (
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                  Asumsi
                </span>
                {businessMetrics.assumptions.map((assumption, index) => (
                  <div
                    className="assumption-item flex items-start justify-between gap-2"
                    key={index}
                  >
                    <span className="text-xs">{assumption}</span>
                    <Badge variant="outline" className="font-mono text-[10px]">
                      Asumsi
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}
      </div>

      <section className="confidence-summary shrink-0 border-t border-border pt-4">
        <ConfidenceGauge
          score={projectResult.overall_confidence}
          autonomyMode={projectResult.autonomy_mode}
        />
      </section>
    </div>
  )
}
