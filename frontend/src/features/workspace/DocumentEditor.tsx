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
  Sparkles,
} from 'lucide-react'
import { MarkdownPreview } from '../../components/MarkdownPreview'
import { Alert, AlertDescription } from '../../components/ui/alert'
import { Button } from '../../components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '../../components/ui/tabs'
import { cn } from '@/lib/utils'
import { handleMarkdownShortcut, MarkdownToolbar } from './MarkdownToolbar'
import type { AutonomyMode, BusinessSection, DocumentTab, SectionAudit } from '../../types'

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
  isAuditing: boolean
  isRewriting: boolean
  sectionAudits: Record<string, SectionAudit>
  sectionContexts: Record<string, string>
  onTabChange: (tab: DocumentTab) => void
  onSectionSelect: (sectionId: string) => void
  onSectionDraftChange: (sectionId: string, value: string) => void
  onClarificationDraftChange: (sectionId: string, value: string) => void
  onReadmeChange: (value: string) => void
  onAuditSection: (sectionId: string) => void
  onQuickFix: (sectionId: string, clarification: string) => void
  onSectionContextChange: (sectionId: string, value: string) => void
  onRewriteSection: (sectionId: string) => void
}

function resolveModeBadgeText(section: BusinessSection, audit: SectionAudit | undefined): string {
  if (audit?.fresh) {
    const label = audit.status === 'PASSED' ? 'Lulus audit' : 'Perlu perbaikan'
    return `${Math.round(audit.score)}% · ${label}`
  }
  if (audit) {
    return `${Math.round(audit.score)}% · Audit kedaluwarsa`
  }
  if (section.mode === 'AUTOMATE') {
    return `${section.confidence_score}% · AUTOMATE · Terverifikasi otomatis`
  }
  if (section.mode === 'NEEDS_INPUT') {
    return `${section.confidence_score}% · Menunggu audit`
  }
  return `${section.confidence_score}% · ${section.mode}`
}

function ModeBadgeIcon({ mode, audit }: { mode: AutonomyMode; audit: SectionAudit | undefined }) {
  if (audit?.fresh && audit.status === 'PASSED') {
    return <ShieldCheck size={14} aria-hidden="true" />
  }
  if (audit?.fresh && audit.status === 'FAILED') {
    return <CircleAlert size={14} aria-hidden="true" />
  }
  if (audit) return <Info size={14} aria-hidden="true" />
  if (mode === 'AUTOMATE') return <ShieldCheck size={14} aria-hidden="true" />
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
  isAuditing,
  isRewriting,
  sectionAudits,
  sectionContexts,
  onTabChange,
  onSectionSelect,
  onSectionDraftChange,
  onClarificationDraftChange,
  onReadmeChange,
  onAuditSection,
  onQuickFix,
  onSectionContextChange,
  onRewriteSection,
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
  const currentAudit = currentSection ? sectionAudits[currentSection.section_id] : undefined
  const auditPassed = Boolean(currentAudit?.fresh && currentAudit.status === 'PASSED')
  const auditWarnings =
    currentAudit?.findings.filter((finding) => finding.severity === 'warning') ?? []
  const showClarification = currentSection?.mode === 'NEEDS_INPUT' && !auditPassed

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
          {activeTab === 'business' && (
            <>
              <Button
                className="audit-section-button"
                variant="outline"
                size="sm"
                type="button"
                onClick={() => currentSection && onAuditSection(currentSection.section_id)}
                disabled={!currentSection || isAuditing || isExporting}
              >
                <ShieldCheck aria-hidden="true" />
                {isAuditing ? 'Memeriksa...' : 'Periksa bagian'}
              </Button>
              <Button
                className="rewrite-section-button"
                variant="outline"
                size="sm"
                type="button"
                onClick={() => currentSection && onRewriteSection(currentSection.section_id)}
                disabled={!currentSection || isRewriting || isAuditing || !currentDraft.trim()}
              >
                <Sparkles aria-hidden="true" />
                {isRewriting ? 'Menulis ulang...' : 'Tulis ulang dengan AI'}
              </Button>
            </>
          )}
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
          <div className="flex min-w-0 flex-col gap-2">
            <MarkdownToolbar
              textareaId="readme-editor"
              value={readmeDraft}
              onChange={onReadmeChange}
            />
            <textarea
              id="readme-editor"
              className="max-w-full min-h-[360px] w-full resize-none rounded-md border border-input bg-background p-4 font-mono text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
              value={readmeDraft}
              onChange={(event) => onReadmeChange(event.target.value)}
              onKeyDown={(event) => handleMarkdownShortcut(event, readmeDraft, onReadmeChange)}
              aria-label="Editor README teknis"
            />
          </div>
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
                    currentAudit?.fresh && currentAudit.status === 'PASSED'
                      ? 'needs-input-resolved border-success/30 bg-success-muted text-success-muted-foreground'
                      : currentAudit?.fresh && currentAudit.status === 'FAILED'
                        ? 'needs-input border-destructive/30 bg-destructive-muted text-destructive-muted-foreground'
                        : currentSection.mode === 'AUTOMATE'
                          ? 'automate border-success/30 bg-success-muted text-success-muted-foreground'
                          : currentSection.mode === 'AUGMENT'
                            ? 'augment border-warning/30 bg-warning-muted text-warning-muted-foreground'
                            : 'needs-input border-destructive/30 bg-destructive-muted text-destructive-muted-foreground',
                  )}
                >
                  <ModeBadgeIcon mode={currentSection.mode} audit={currentAudit} />
                  {resolveModeBadgeText(currentSection, currentAudit)}
                </span>
              </div>
            </div>

            {currentAudit?.fresh && currentAudit.status === 'FAILED' && (
              <div className="audit-findings flex flex-col gap-2 rounded-md border border-destructive/40 bg-destructive-muted/40 p-3 text-sm">
                <div className="flex items-center gap-2">
                  <CircleAlert className="size-4 shrink-0 text-destructive" aria-hidden="true" />
                  <strong className="font-semibold">Audit belum lulus</strong>
                </div>
                {currentAudit.review_note && (
                  <p className="text-muted-foreground">{currentAudit.review_note}</p>
                )}
                {currentAudit.findings.length > 0 && (
                  <ul className="ml-5 list-disc space-y-1 text-muted-foreground">
                    {currentAudit.findings.map((finding) => (
                      <li
                        key={`${finding.code}-${finding.message}`}
                        data-severity={finding.severity}
                      >
                        {finding.message}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            {currentAudit?.fresh && currentAudit.status === 'PASSED' && (
              <div className="audit-passed flex items-start gap-2.5 rounded-md border border-border border-l-2 border-l-success bg-success-muted/40 p-3 text-sm">
                <ShieldCheck className="size-4 shrink-0 text-success" aria-hidden="true" />
                <div className="min-w-0">
                  <strong className="font-semibold">Bagian lulus audit</strong>
                  <p className="mt-0.5 text-muted-foreground">
                    {currentAudit.review_note || 'Tidak ada temuan yang menghalangi ekspor.'}
                  </p>
                  {auditWarnings.length > 0 && (
                    <ul className="audit-warnings mt-1.5 ml-4 list-disc space-y-1 text-xs text-muted-foreground">
                      {auditWarnings.map((finding) => (
                        <li key={`${finding.code}-${finding.message}`}>{finding.message}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {currentAudit && !currentAudit.fresh && (
              <div className="audit-stale flex items-start gap-2.5 rounded-md border border-border border-l-2 border-l-warning bg-warning-muted/40 p-3 text-sm">
                <Info className="size-4 shrink-0 text-warning" aria-hidden="true" />
                <div className="min-w-0">
                  <strong className="font-semibold">Audit kedaluwarsa</strong>
                  <p className="mt-0.5 text-muted-foreground">
                    Draf berubah setelah audit terakhir. Jalankan “Periksa bagian” lagi sebelum
                    ekspor.
                  </p>
                </div>
              </div>
            )}

            <details className="section-context rounded-md border border-border p-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Bahan tambahan · referensi, data, klarifikasi
              </summary>
              <p className="mt-1 text-xs text-muted-foreground">
                Tambahkan bukti atau konteks untuk bagian ini. Bahan ini dipakai saat menulis ulang
                dan diaudit, tetapi tidak ikut diekspor.
              </p>
              <textarea
                id={`section-context-${currentSection.section_id}`}
                className="mt-2 max-w-full min-h-[96px] w-full resize-y rounded-md border border-input bg-background p-3 text-sm leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={sectionContexts[currentSection.section_id] ?? ''}
                onChange={(event) =>
                  onSectionContextChange(currentSection.section_id, event.target.value)
                }
                placeholder="Contoh: Referensi laporan internal, data pengguna, atau klarifikasi..."
              />
            </details>

            {currentSection.mode === 'AUGMENT' && !currentAudit && (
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
                {showClarification && (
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
                )}
                {viewMode === 'preview' ? (
                  <MarkdownPreview content={currentDraft} className="p-1" />
                ) : (
                  <div className="flex min-w-0 flex-col gap-2">
                    <MarkdownToolbar
                      textareaId={`section-editor-${currentSection.section_id}`}
                      value={currentDraft}
                      onChange={(value) => onSectionDraftChange(currentSection.section_id, value)}
                      disabled={isAuditing}
                    />
                    <textarea
                      id={`section-editor-${currentSection.section_id}`}
                      className={cn(
                        'augment-editor max-w-full min-h-[240px] w-full resize-y rounded-md border border-input bg-background p-4 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring',
                        showClarification
                          ? 'needs-input border-l-2 border-l-destructive'
                          : 'needs-input-resolved border-b-2 border-b-success',
                      )}
                      value={currentDraft}
                      readOnly={isAuditing}
                      onChange={(event) =>
                        onSectionDraftChange(currentSection.section_id, event.target.value)
                      }
                      onKeyDown={(event) =>
                        handleMarkdownShortcut(event, currentDraft, (value) =>
                          onSectionDraftChange(currentSection.section_id, value),
                        )
                      }
                      aria-label={`Editor ${currentSection.title}`}
                    />
                  </div>
                )}
                {showClarification && (
                  <div className="clarification-form flex min-w-0 flex-col gap-2.5 rounded-md border border-border p-4">
                    <label
                      htmlFor={`clarification-${currentSection.section_id}`}
                      className="text-sm font-semibold"
                    >
                      Jawaban klarifikasi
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
                    <Alert className="clarification-quick-fix-note">
                      <Info className="size-4" aria-hidden="true" />
                      <AlertDescription>
                        {isMockApi
                          ? 'Mode demo: klarifikasi ditambahkan ke draf; audit aktif saat API backend digunakan.'
                          : 'Klarifikasi ditambahkan ke draf lalu bagian ini langsung diaudit.'}
                      </AlertDescription>
                    </Alert>
                    <Button
                      className="clarification-submit self-start"
                      type="button"
                      onClick={() => onQuickFix(currentSection.section_id, currentClarification)}
                      disabled={
                        isExporting ||
                        isSubmittingClarification ||
                        isAuditing ||
                        !currentClarification.trim()
                      }
                    >
                      {isSubmittingClarification ? 'Menerapkan...' : 'Terapkan klarifikasi'}
                    </Button>
                  </div>
                )}
              </>
            ) : viewMode === 'preview' ? (
              <MarkdownPreview content={currentDraft} className="p-1" />
            ) : (
              <div className="flex min-w-0 flex-col gap-2">
                <MarkdownToolbar
                  textareaId={`section-editor-${currentSection.section_id}`}
                  value={currentDraft}
                  onChange={(value) => onSectionDraftChange(currentSection.section_id, value)}
                  disabled={isAuditing}
                />
                <textarea
                  id={`section-editor-${currentSection.section_id}`}
                  className={cn(
                    'max-w-full min-h-[240px] w-full resize-y rounded-md border border-input bg-background p-4 leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    currentSection.mode === 'AUGMENT'
                      ? 'augment-editor augment border-l-2 border-l-warning'
                      : 'normal-editor automate border-b-2 border-b-success',
                  )}
                  value={currentDraft}
                  readOnly={isAuditing}
                  onChange={(event) =>
                    onSectionDraftChange(currentSection.section_id, event.target.value)
                  }
                  onKeyDown={(event) =>
                    handleMarkdownShortcut(event, currentDraft, (value) =>
                      onSectionDraftChange(currentSection.section_id, value),
                    )
                  }
                  aria-label={`Editor ${currentSection.title}`}
                />
              </div>
            )}
          </div>
        ) : (
          <p className="p-4 text-sm text-muted-foreground">Tidak ada bagian dokumen.</p>
        )}
      </TabsContent>
    </Tabs>
  )
}
