import { Check, CircleAlert, Info, ShieldCheck } from 'lucide-react'
import { Button } from '../../components/ui/button'
import { cn } from '@/lib/utils'
import { isSectionNeedsInputResolved, stripSectionPrefix } from '../../lib/projectHelpers'
import type { BusinessSection, SectionAudit } from '../../types'

export interface SectionOutlineProps {
  sections: BusinessSection[]
  activeSection: string
  sectionDrafts: Record<string, string>
  sectionAudits: Record<string, SectionAudit>
  isAuditing: boolean
  isApiMode: boolean
  onSectionSelect: (sectionId: string) => void
  onAuditAll: () => void
}

function resolveStatusLabel(
  section: BusinessSection,
  draft: string,
  audit: SectionAudit | undefined,
): string {
  if (audit?.fresh && audit.status === 'PASSED') return `Lulus audit · ${Math.round(audit.score)}%`
  if (audit?.fresh && audit.status === 'FAILED') return 'Perlu perbaikan'
  if (audit) return 'Audit kedaluwarsa'
  if (section.mode === 'AUTOMATE') return 'Terverifikasi otomatis'
  if (section.mode === 'AUGMENT') return 'Perlu tinjauan'
  return isSectionNeedsInputResolved(section, draft) ? 'Dilengkapi manual' : 'Menunggu klarifikasi'
}

export function SectionOutline({
  sections,
  activeSection,
  sectionDrafts,
  sectionAudits,
  isAuditing,
  isApiMode,
  onSectionSelect,
  onAuditAll,
}: SectionOutlineProps) {
  return (
    <nav
      className="section-nav flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden p-3"
      aria-label="Bagian dokumen"
    >
      <Button
        className="audit-all-button w-full"
        variant="outline"
        size="sm"
        type="button"
        onClick={onAuditAll}
        disabled={isAuditing || !isApiMode}
      >
        <ShieldCheck aria-hidden="true" />
        {isAuditing ? 'Memeriksa semua...' : 'Periksa semua'}
      </Button>
      {sections.map((section, index) => {
        const draft = sectionDrafts[section.section_id] ?? section.content
        const audit = sectionAudits[section.section_id]
        const isResolved = isSectionNeedsInputResolved(section, draft)
        const isActive = section.section_id === activeSection
        const statusIconClass = cn(
          'size-4 shrink-0',
          isActive
            ? 'text-primary-foreground'
            : audit?.fresh && audit.status === 'PASSED'
              ? 'text-success'
              : audit?.fresh && audit.status === 'FAILED'
                ? 'text-destructive'
                : audit
                  ? 'text-warning'
                  : section.mode === 'AUTOMATE'
                    ? 'text-success'
                    : section.mode === 'AUGMENT'
                      ? 'text-warning'
                      : isResolved
                        ? 'text-success'
                        : 'text-destructive',
        )
        return (
          <button
            type="button"
            key={section.section_id}
            onClick={() => onSectionSelect(section.section_id)}
            aria-current={isActive ? 'true' : undefined}
            className={cn(
              'flex w-full min-w-0 items-center gap-2.5 overflow-hidden rounded-md border px-3 py-2.5 text-left transition-colors',
              isActive
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-transparent text-foreground hover:bg-accent',
            )}
          >
            <span className="shrink-0 font-mono text-xs font-bold">
              {String(index + 1).padStart(2, '0')}
            </span>
            <span className="min-w-0 flex-1">
              <strong
                className="block truncate text-sm font-semibold"
                title={stripSectionPrefix(section.title)}
              >
                {stripSectionPrefix(section.title)}
              </strong>
              <small
                className={cn(
                  'block truncate text-xs',
                  isActive ? 'text-primary-foreground/80' : 'text-muted-foreground',
                )}
              >
                {resolveStatusLabel(section, draft, audit)}
              </small>
            </span>
            {audit?.fresh && audit.status === 'PASSED' ? (
              <Check className={statusIconClass} aria-hidden="true" />
            ) : audit?.fresh && audit.status === 'FAILED' ? (
              <CircleAlert className={statusIconClass} aria-hidden="true" />
            ) : audit ? (
              <Info className={statusIconClass} aria-hidden="true" />
            ) : section.mode === 'AUTOMATE' ? (
              <Check className={statusIconClass} aria-hidden="true" />
            ) : section.mode === 'AUGMENT' ? (
              <Info className={statusIconClass} aria-hidden="true" />
            ) : isResolved ? (
              <Check className={statusIconClass} aria-hidden="true" />
            ) : (
              <CircleAlert className={statusIconClass} aria-hidden="true" />
            )}
          </button>
        )
      })}
    </nav>
  )
}
