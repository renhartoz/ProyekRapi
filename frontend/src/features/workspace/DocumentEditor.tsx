import { useState } from 'react'
import {
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  Eye,
  FileCode2,
  FileText,
  Info,
  Pencil,
  ShieldCheck,
} from 'lucide-react'
import { MarkdownPreview } from '../../components/MarkdownPreview'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { isSectionNeedsInputResolved } from '../../lib/projectHelpers'
import { cn } from '@/lib/utils'
import type { AutonomyMode, BusinessSection, DocumentTab } from '../../types'

export interface DocumentEditorProps {
  sections: BusinessSection[]
  activeTab: DocumentTab
  activeSection: string
  sectionDrafts: Record<string, string>
  clarificationDrafts: Record<string, string>
  readmeDraft: string
  isExporting: boolean
  isSubmittingClarification: boolean
  isMockApi: boolean
  isApiMode: boolean
  onTabChange: (tab: DocumentTab) => void
  onSectionSelect: (sectionId: string) => void
  onSectionDraftChange: (sectionId: string, value: string) => void
  onClarificationDraftChange: (sectionId: string, value: string) => void
  onReadmeChange: (value: string) => void
  onRegenerateWithClarification: (sectionId: string, clarification: string) => void
}

function resolveModeBadgeText(section: BusinessSection, resolved: boolean): string {
  if (section.mode === 'AUTOMATE') {
    return `${section.confidence_score}% · AUTOMATE · Terverifikasi otomatis`
  }
  if (section.mode === 'NEEDS_INPUT' && resolved) {
    return `${section.confidence_score}% · Dilengkapi manual`
  }
  return `${section.confidence_score}% · ${section.mode}`
}

function ModeBadgeIcon({ mode, resolved }: { mode: AutonomyMode; resolved: boolean }) {
  if (mode === 'AUTOMATE') return <ShieldCheck size={14} aria-hidden="true" />
  if (mode === 'NEEDS_INPUT' && resolved) return <Check size={14} aria-hidden="true" />
  if (mode === 'AUGMENT') return <Info size={14} aria-hidden="true" />
  return <CircleAlert size={14} aria-hidden="true" />
}

export function DocumentEditor({
  sections,
  activeTab,
  activeSection,
  sectionDrafts,
  clarificationDrafts,
  readmeDraft,
  isExporting,
  isSubmittingClarification,
  isMockApi,
  isApiMode,
  onTabChange,
  onSectionSelect,
  onSectionDraftChange,
  onClarificationDraftChange,
  onReadmeChange,
  onRegenerateWithClarification,
}: DocumentEditorProps) {
  const [viewMode, setViewMode] = useState<'edit' | 'preview'>('edit')
  const currentSection =
    sections.find((section) => section.section_id === activeSection) ?? sections[0]
  const currentIndex = currentSection ? sections.indexOf(currentSection) : -1
  const previousSection = currentIndex > 0 ? sections[currentIndex - 1] : undefined
  const nextSection =
    currentIndex >= 0 && currentIndex < sections.length - 1 ? sections[currentIndex + 1] : undefined
  const currentDraft = currentSection
    ? (sectionDrafts[currentSection.section_id] ?? currentSection.content)
    : ''
  const currentClarification = currentSection
    ? (clarificationDrafts[currentSection.section_id] ?? '')
    : ''
  const needsInputResolved = currentSection
    ? isSectionNeedsInputResolved(currentSection, currentDraft)
    : true
  const showClarification = currentSection?.mode === 'NEEDS_INPUT' && !needsInputResolved

  return (
    <Tabs
      value={activeTab}
      onValueChange={(value) => onTabChange(value as DocumentTab)}
      className="flex h-full min-h-0 min-w-0 flex-col gap-0"
    >
      <div className="editor-toolbar flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-2">
        <TabsList>
          <TabsTrigger value="technical">
            <FileCode2 aria-hidden="true" />
            Technical
          </TabsTrigger>
          <TabsTrigger value="business">
            <FileText aria-hidden="true" />
            Business
          </TabsTrigger>
        </TabsList>
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div
            className="view-mode-toggle flex items-center gap-0.5 rounded-md border border-border p-0.5"
            role="group"
            aria-label="Mode tampilan"
          >
            <Button
              variant={viewMode === 'edit' ? 'secondary' : 'ghost'}
              size="sm"
              type="button"
              aria-pressed={viewMode === 'edit'}
              onClick={() => setViewMode('edit')}
            >
              <Pencil aria-hidden="true" />
              Sunting
            </Button>
            <Button
              variant={viewMode === 'preview' ? 'secondary' : 'ghost'}
              size="sm"
              type="button"
              aria-pressed={viewMode === 'preview'}
              onClick={() => setViewMode('preview')}
            >
              <Eye aria-hidden="true" />
              Pratinjau
            </Button>
          </div>
          <span className="autosave flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
            <Check size={13} aria-hidden="true" />
            <span className="sr-only sm:not-sr-only">Tersimpan otomatis</span>
          </span>
        </div>
      </div>

      <TabsContent
        value="technical"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden p-4"
      >
        {viewMode === 'preview' ? (
          <MarkdownPreview content={readmeDraft} className="p-1" />
        ) : (
          <textarea
            className="max-w-full min-h-[360px] w-full resize-none rounded-md border border-input bg-background p-4 font-mono text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
            value={readmeDraft}
            onChange={(event) => onReadmeChange(event.target.value)}
            aria-label="Editor README teknis"
          />
        )}
      </TabsContent>

      <TabsContent
        value="business"
        className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden"
      >
        {currentSection ? (
          <div className="section-content flex min-w-0 flex-col gap-4 p-4">
            <div className="section-title-row flex min-w-0 flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-mono text-xs font-semibold text-muted-foreground">
                  SECTION {String(currentIndex + 1).padStart(2, '0')}
                </p>
                <h2 className="mt-1 break-words text-xl font-semibold tracking-tight">
                  {currentSection.title}
                </h2>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => previousSection && onSectionSelect(previousSection.section_id)}
                  disabled={!previousSection}
                  aria-label="Bagian sebelumnya"
                >
                  <ChevronLeft aria-hidden="true" />
                </Button>
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => nextSection && onSectionSelect(nextSection.section_id)}
                  disabled={!nextSection}
                  aria-label="Bagian berikutnya"
                >
                  <ChevronRight aria-hidden="true" />
                </Button>
                <span
                  className={cn(
                    'score-badge inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-1 text-xs font-semibold',
                    currentSection.mode === 'AUTOMATE'
                      ? 'automate border-success/30 bg-success-muted text-success-muted-foreground'
                      : currentSection.mode === 'AUGMENT'
                        ? 'augment border-warning/30 bg-warning-muted text-warning-muted-foreground'
                        : needsInputResolved
                          ? 'needs-input-resolved border-success/30 bg-success-muted text-success-muted-foreground'
                          : 'needs-input border-destructive/30 bg-destructive-muted text-destructive-muted-foreground',
                  )}
                >
                  <ModeBadgeIcon mode={currentSection.mode} resolved={needsInputResolved} />
                  {resolveModeBadgeText(currentSection, needsInputResolved)}
                </span>
              </div>
            </div>

            {currentSection.mode === 'AUGMENT' && (
              <div className="review-banner flex items-start gap-2.5 rounded-md border border-border border-l-2 border-l-warning bg-warning-muted/40 p-3 text-sm">
                <CircleAlert className="size-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <strong className="font-semibold">Perlu tinjauan manusia</strong>
                  <p className="mt-0.5 text-muted-foreground">
                    {currentSection.review_note || 'Periksa kembali isi bagian ini sebelum ekspor.'}
                  </p>
                </div>
              </div>
            )}

            {currentSection.mode === 'NEEDS_INPUT' ? (
              <>
                {showClarification ? (
                  <div className="clarification-banner flex items-start gap-2.5 rounded-md border border-dashed border-destructive bg-destructive-muted/40 p-3 text-sm">
                    <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                    <div className="min-w-0">
                      <strong className="font-semibold">Klarifikasi diperlukan</strong>
                      <p className="mt-0.5 text-muted-foreground">
                        {currentSection.review_note ||
                          'Sistem membutuhkan informasi tambahan untuk menyelesaikan bagian ini.'}
                      </p>
                    </div>
                  </div>
                ) : (
                  <div className="clarification-resolved flex items-start gap-2.5 rounded-md border border-border border-l-2 border-l-success bg-success-muted/40 p-3 text-sm">
                    <Check className="size-4 shrink-0 text-success" aria-hidden="true" />
                    <div className="min-w-0">
                      <strong className="font-semibold">Bagian sudah dilengkapi manual</strong>
                      <p className="mt-0.5 text-muted-foreground">
                        Klarifikasi sudah diterapkan pada draf. Anda bisa langsung mengekspor
                        dokumen.
                      </p>
                    </div>
                  </div>
                )}
                {viewMode === 'preview' ? (
                  <MarkdownPreview content={currentDraft} className="p-1" />
                ) : (
                  <textarea
                    className={cn(
                      'augment-editor max-w-full min-h-[240px] w-full resize-y rounded-md border border-input bg-background p-4 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring',
                      showClarification
                        ? 'needs-input border-l-2 border-l-destructive'
                        : 'needs-input-resolved border-b-2 border-b-success',
                    )}
                    value={currentDraft}
                    onChange={(event) =>
                      onSectionDraftChange(currentSection.section_id, event.target.value)
                    }
                    aria-label={`Editor ${currentSection.title}`}
                  />
                )}
                {showClarification && (
                  <div className="clarification-form flex min-w-0 flex-col gap-2.5 rounded-md border border-border p-4">
                    <label
                      htmlFor={`clarification-${currentSection.section_id}`}
                      className="text-sm font-semibold"
                    >
                      Jawaban klarifikasi untuk generate ulang
                    </label>
                    <textarea
                      id={`clarification-${currentSection.section_id}`}
                      className="max-w-full min-h-[108px] w-full resize-y rounded-md border border-input bg-background p-3 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      value={currentClarification}
                      onChange={(event) =>
                        onClarificationDraftChange(currentSection.section_id, event.target.value)
                      }
                      placeholder="Tambahkan konteks yang dibutuhkan..."
                    />
                    {isMockApi && (
                      <Alert>
                        <Info className="size-4" aria-hidden="true" />
                        <AlertDescription>
                          Mode demo: Anda dapat menyunting draf di atas secara langsung atau
                          aktifkan API backend untuk menyusun ulang otomatis.
                        </AlertDescription>
                      </Alert>
                    )}
                    {isApiMode && (
                      <Alert className="clarification-async-notice">
                        <Info className="size-4" aria-hidden="true" />
                        <AlertDescription>
                          Generate ulang dari klarifikasi akan tersedia sebagai pekerjaan asinkron
                          pada fase berikutnya. Untuk saat ini, sunting draf di atas secara
                          langsung.
                        </AlertDescription>
                      </Alert>
                    )}
                    <Button
                      className="clarification-submit self-start"
                      type="button"
                      onClick={() =>
                        onRegenerateWithClarification(
                          currentSection.section_id,
                          currentClarification,
                        )
                      }
                      disabled={
                        isExporting ||
                        isSubmittingClarification ||
                        !currentClarification.trim() ||
                        isMockApi ||
                        isApiMode
                      }
                    >
                      {isSubmittingClarification
                        ? 'Mengirim & menyusun ulang...'
                        : 'Kirim klarifikasi & generate ulang'}
                    </Button>
                  </div>
                )}
              </>
            ) : viewMode === 'preview' ? (
              <MarkdownPreview content={currentDraft} className="p-1" />
            ) : (
              <textarea
                className={cn(
                  'max-w-full min-h-[240px] w-full resize-y rounded-md border border-input bg-background p-4 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring',
                  currentSection.mode === 'AUGMENT'
                    ? 'augment-editor augment border-l-2 border-l-warning'
                    : 'normal-editor automate border-b-2 border-b-success',
                )}
                value={currentDraft}
                onChange={(event) =>
                  onSectionDraftChange(currentSection.section_id, event.target.value)
                }
                aria-label={`Editor ${currentSection.title}`}
              />
            )}
          </div>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Tidak ada bagian dokumen.</p>
        )}
      </TabsContent>
    </Tabs>
  )
}
