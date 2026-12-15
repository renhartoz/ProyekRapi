import { Download, FolderGit, Info, ListOrdered, LoaderCircle, X } from 'lucide-react'
import { AppShell } from '../../components/layout/AppShell'
import { Button } from '../../components/ui/button'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '../../components/ui/sheet'
import { downloadFile } from '../../lib/projectHelpers'
import { isMockApi } from '../../services/projectApi'
import type {
  DocumentTab,
  ExportProjectResult,
  Page,
  Plan,
  ProjectMetrics,
  ProjectResult,
  SectionAudit,
  Theme,
} from '../../types'
import { ContextPanel } from './ContextPanel'
import { DocumentEditor } from './DocumentEditor'
import { SectionOutline } from './SectionOutline'

export interface WorkspaceViewProps {
  projectResult: ProjectResult
  businessMetrics: ProjectMetrics | null
  activeTab: DocumentTab
  activeSection: string
  sectionDrafts: Record<string, string>
  clarificationDrafts: Record<string, string>
  readmeDraft: string
  showAllSafeFiles: boolean
  isExporting: boolean
  isSubmittingClarification: boolean
  isAuditing: boolean
  isRewriting: boolean
  sectionAudits: Record<string, SectionAudit>
  sectionContexts: Record<string, string>
  downloadUrls: ExportProjectResult['download_urls'] | null
  notice: string
  unreadCount: number
  logoSrc?: string
  profileImageUrl: string
  theme: Theme
  onThemeChange: (theme: Theme) => void
  plan: Plan
  profileName: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onTabChange: (tab: DocumentTab) => void
  onSectionSelect: (sectionId: string) => void
  onSectionDraftChange: (sectionId: string, value: string) => void
  onClarificationDraftChange: (sectionId: string, value: string) => void
  onReadmeChange: (value: string) => void
  isApiMode: boolean
  onToggleSafeFiles: () => void
  onExport: () => void
  onAuditSection: (sectionId: string) => void
  onAuditAll: () => void
  onQuickFix: (sectionId: string, clarification: string) => void
  onSectionContextChange: (sectionId: string, value: string) => void
  onRewriteSection: (sectionId: string) => void
  onNoticeChange: (message: string) => void
}

export function WorkspaceView({
  projectResult,
  businessMetrics,
  activeTab,
  activeSection,
  sectionDrafts,
  clarificationDrafts,
  readmeDraft,
  showAllSafeFiles,
  isExporting,
  isSubmittingClarification,
  isAuditing,
  isRewriting,
  sectionAudits,
  sectionContexts,
  downloadUrls,
  notice,
  unreadCount,
  profileImageUrl,
  theme,
  onThemeChange,
  plan,
  profileName,
  onNavigate,
  onProfileImageError,
  onTabChange,
  onSectionSelect,
  onSectionDraftChange,
  onClarificationDraftChange,
  onReadmeChange,
  isApiMode,
  onToggleSafeFiles,
  onExport,
  onAuditSection,
  onAuditAll,
  onQuickFix,
  onSectionContextChange,
  onRewriteSection,
  onNoticeChange,
}: WorkspaceViewProps) {
  const businessSections = projectResult.outputs.business_sections

  return (
    <AppShell
      activePage="workspace"
      title="Ruang Kerja"
      showPageHeader={false}
      mainClassName="overflow-hidden"
      topbarActions={
        <Button
          className="export-button"
          onClick={onExport}
          disabled={isExporting || isSubmittingClarification || isAuditing}
          aria-busy={isExporting}
        >
          {isExporting ? (
            <LoaderCircle
              className="export-spinner size-4 animate-spin motion-reduce:animate-none"
              aria-hidden="true"
            />
          ) : (
            <Download className="size-4" aria-hidden="true" />
          )}
          <span className="sm:hidden">{isExporting ? 'Proses...' : 'Ekspor'}</span>
          <span className="hidden sm:inline">
            {isExporting ? 'Menyiapkan ekspor...' : 'Export PDF & Markdown'}
          </span>
        </Button>
      }
      theme={theme}
      onThemeChange={onThemeChange}
      unreadCount={unreadCount}
      plan={plan}
      profileName={profileName}
      profileImageUrl={profileImageUrl}
      onNavigate={onNavigate}
      onProfileImageError={onProfileImageError}
    >
      <div className="workspace-page flex h-full min-h-0 flex-col">
        {notice && (
          <div
            className="toast mx-3 mt-3 flex flex-wrap items-start gap-2.5 rounded-md border border-border bg-card px-3 py-2.5 text-sm shadow-sm"
            role="status"
          >
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">{notice}</span>
            {downloadUrls && (
              <span className="toast-downloads flex shrink-0 flex-wrap items-center gap-1.5">
                <a
                  className="rounded-md border border-border px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-accent"
                  href={downloadUrls.pdf_url}
                  onClick={(event) => {
                    event.preventDefault()
                    void downloadFile(
                      downloadUrls.pdf_url,
                      downloadUrls.pdf_filename || 'Proposal.pdf',
                    ).catch((error: unknown) =>
                      onNoticeChange(error instanceof Error ? error.message : 'PDF gagal diunduh.'),
                    )
                  }}
                >
                  PDF
                </a>
                <a
                  className="rounded-md border border-border px-2 py-1 text-xs font-semibold text-primary transition-colors hover:bg-accent"
                  href={downloadUrls.readme_url}
                  onClick={(event) => {
                    event.preventDefault()
                    void downloadFile(
                      downloadUrls.readme_url,
                      downloadUrls.readme_filename || 'README.md',
                    ).catch((error: unknown) =>
                      onNoticeChange(
                        error instanceof Error ? error.message : 'README gagal diunduh.',
                      ),
                    )
                  }}
                >
                  README.md
                </a>
              </span>
            )}
            <button
              type="button"
              className="shrink-0 rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              onClick={() => onNoticeChange('')}
              aria-label="Tutup notifikasi"
            >
              <X className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        <div className="flex min-h-0 flex-1">
          <aside className="hidden min-h-0 w-[300px] shrink-0 overflow-hidden border-r border-border lg:flex">
            <ContextPanel
              projectResult={projectResult}
              businessMetrics={businessMetrics}
              showAllSafeFiles={showAllSafeFiles}
              onToggleSafeFiles={onToggleSafeFiles}
            />
          </aside>

          <nav className="hidden min-h-0 w-[240px] shrink-0 overflow-hidden border-r border-border xl:flex">
            <SectionOutline
              sections={businessSections}
              activeSection={activeSection}
              sectionAudits={sectionAudits}
              isAuditing={isAuditing}
              isApiMode={isApiMode}
              onSectionSelect={onSectionSelect}
              onAuditAll={onAuditAll}
            />
          </nav>

          <section className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className="flex shrink-0 items-center gap-2 border-b border-border p-2 xl:hidden">
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline" className="lg:hidden">
                    <FolderGit className="size-4" aria-hidden="true" />
                    Konteks
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 gap-0 p-0 sm:max-w-sm">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Konteks proyek</SheetTitle>
                    <SheetDescription>Ringkasan keamanan dan transkrip proyek.</SheetDescription>
                  </SheetHeader>
                  <ContextPanel
                    projectResult={projectResult}
                    businessMetrics={businessMetrics}
                    showAllSafeFiles={showAllSafeFiles}
                    onToggleSafeFiles={onToggleSafeFiles}
                  />
                </SheetContent>
              </Sheet>
              <Sheet>
                <SheetTrigger asChild>
                  <Button variant="outline">
                    <ListOrdered className="size-4" aria-hidden="true" />
                    Bagian
                  </Button>
                </SheetTrigger>
                <SheetContent side="left" className="w-80 gap-0 p-0 sm:max-w-sm">
                  <SheetHeader className="sr-only">
                    <SheetTitle>Bagian dokumen</SheetTitle>
                    <SheetDescription>Pilih bagian dokumen untuk disunting.</SheetDescription>
                  </SheetHeader>
                  <SectionOutline
                    sections={businessSections}
                    activeSection={activeSection}
                    sectionAudits={sectionAudits}
                    isAuditing={isAuditing}
                    isApiMode={isApiMode}
                    onSectionSelect={onSectionSelect}
                    onAuditAll={onAuditAll}
                  />
                </SheetContent>
              </Sheet>
            </div>

            <DocumentEditor
              sections={businessSections}
              activeTab={activeTab}
              activeSection={activeSection}
              sectionDrafts={sectionDrafts}
              clarificationDrafts={clarificationDrafts}
              readmeDraft={readmeDraft}
              isExporting={isExporting}
              isSubmittingClarification={isSubmittingClarification}
              isMockApi={isMockApi}
              isAuditing={isAuditing}
              isRewriting={isRewriting}
              sectionAudits={sectionAudits}
              sectionContexts={sectionContexts}
              onTabChange={onTabChange}
              onSectionSelect={onSectionSelect}
              onSectionDraftChange={onSectionDraftChange}
              onClarificationDraftChange={onClarificationDraftChange}
              onReadmeChange={onReadmeChange}
              onAuditSection={onAuditSection}
              onQuickFix={onQuickFix}
              onSectionContextChange={onSectionContextChange}
              onRewriteSection={onRewriteSection}
            />
          </section>
        </div>
      </div>
    </AppShell>
  )
}
