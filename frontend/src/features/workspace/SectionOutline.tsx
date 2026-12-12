import { Check, CircleAlert, Info } from 'lucide-react'
import { cn } from '@/lib/utils'
import { isSectionNeedsInputResolved, stripSectionPrefix } from '../../lib/projectHelpers'
import type { BusinessSection } from '../../types'

export interface SectionOutlineProps {
  sections: BusinessSection[]
  activeSection: string
  sectionDrafts: Record<string, string>
  onSectionSelect: (sectionId: string) => void
}

function resolveStatusLabel(section: BusinessSection, draft: string): string {
  if (section.mode === 'AUTOMATE') return 'Terverifikasi otomatis'
  if (section.mode === 'AUGMENT') return 'Perlu tinjauan'
  return isSectionNeedsInputResolved(section, draft) ? 'Dilengkapi manual' : 'Menunggu klarifikasi'
}

export function SectionOutline({
  sections,
  activeSection,
  sectionDrafts,
  onSectionSelect,
}: SectionOutlineProps) {
  return (
    <nav
      className="section-nav flex h-full min-h-0 min-w-0 flex-col gap-2 overflow-y-auto overflow-x-hidden p-3"
      aria-label="Bagian dokumen"
    >
      {sections.map((section, index) => {
        const draft = sectionDrafts[section.section_id] ?? section.content
        const isResolved = isSectionNeedsInputResolved(section, draft)
        const isActive = section.section_id === activeSection
        const statusIconClass = cn(
          'size-4 shrink-0',
          isActive
            ? 'text-primary-foreground'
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
                {resolveStatusLabel(section, draft)}
              </small>
            </span>
            {section.mode === 'AUTOMATE' ? (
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
