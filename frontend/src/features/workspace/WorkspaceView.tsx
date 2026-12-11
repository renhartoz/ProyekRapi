import { useState, type ReactNode } from 'react'
import {
  AudioLines,
  Check,
  ChevronDown,
  CircleAlert,
  Download,
  FileCode2,
  FileText,
  FolderGit,
  FolderLock,
  Info,
  LockKeyhole,
  ShieldCheck,
  X,
  type LucideIcon,
} from 'lucide-react'
import { AppHeader } from '../../components/AppHeader'
import { ConfidenceGauge } from '../../components/ConfidenceGauge'
import {
  downloadFile,
  isSectionNeedsInputResolved,
  stripSectionPrefix,
} from '../../lib/projectHelpers'
import { isMockApi } from '../../services/projectApi'
import type { DocumentTab, ExportProjectResult, Page, ProjectResult } from '../../types'

interface SpecAccordionProps {
  title: string
  icon: LucideIcon
  badge: string | number
  isOpen: boolean
  controlsId: string
  onToggle: () => void
  children: ReactNode
}

function SpecAccordion({
  title,
  icon: Icon,
  badge,
  isOpen,
  controlsId,
  onToggle,
  children,
}: SpecAccordionProps) {
  return (
    <section className="spec-accordion">
      <button
        className="spec-accordion-trigger"
        type="button"
        aria-expanded={isOpen}
        aria-controls={controlsId}
        onClick={onToggle}
      >
        <span className="inline-flex items-center gap-2 text-[0.9rem]">
          <Icon size={16} />
          {title}
        </span>
        <span className="inline-flex items-center gap-2">
          <span className="status-pill">{badge}</span>
          <ChevronDown
            size={15}
            className={isOpen ? 'rotate-180 transition-transform' : 'transition-transform'}
          />
        </span>
      </button>
      {isOpen && (
        <div className="spec-accordion-body" id={controlsId}>
          {children}
        </div>
      )}
    </section>
  )
}

export interface WorkspaceViewProps {
  projectResult: ProjectResult
  activeTab: DocumentTab
  activeSection: string
  sectionDrafts: Record<string, string>
  clarificationDrafts: Record<string, string>
  readmeDraft: string
  showAllSafeFiles: boolean
  isExporting: boolean
  isSubmittingClarification: boolean
  downloadUrls: ExportProjectResult['download_urls'] | null
  notice: string
  unreadCount: number
  logoSrc?: string
  profileImageUrl: string
  onNavigate: (page: Page) => void
  onProfileImageError: () => void
  onTabChange: (tab: DocumentTab) => void
  onSectionSelect: (sectionId: string) => void
  onSectionDraftChange: (sectionId: string, value: string) => void
  onClarificationDraftChange: (sectionId: string, value: string) => void
  onReadmeChange: (value: string) => void
  onToggleSafeFiles: () => void
  onExport: () => void
  onRegenerateWithClarification: (sectionId: string, clarification: string) => void
  onNoticeChange: (message: string) => void
}

export function WorkspaceView({
  projectResult,
  activeTab,
  activeSection,
  sectionDrafts,
  clarificationDrafts,
  readmeDraft,
  showAllSafeFiles,
  isExporting,
  isSubmittingClarification,
  downloadUrls,
  notice,
  unreadCount,
  profileImageUrl,
  onNavigate,
  onProfileImageError,
  onTabChange,
  onSectionSelect,
  onSectionDraftChange,
  onClarificationDraftChange,
  onReadmeChange,
  onToggleSafeFiles,
  onExport,
  onRegenerateWithClarification,
  onNoticeChange,
}: WorkspaceViewProps) {
  const [showBlockedFiles, setShowBlockedFiles] = useState(false)
  const [showAudioTranscript, setShowAudioTranscript] = useState(false)
  const [prevJobId, setPrevJobId] = useState(projectResult.job_id)

  if (projectResult.job_id !== prevJobId) {
    setPrevJobId(projectResult.job_id)
    if (showBlockedFiles) {
      setShowBlockedFiles(false)
    }
    if (showAudioTranscript) {
      setShowAudioTranscript(false)
    }
  }
  const safeFiles = projectResult.security_report.safe_files ?? []
  const blockedFiles = projectResult.security_report.blocked_sensitive_files ?? []
  const businessSections = projectResult.outputs.business_sections
  const currentSection =
    businessSections.find((section) => section.section_id === activeSection) ?? businessSections[0]
  const currentSectionIndex = currentSection ? businessSections.indexOf(currentSection) : -1

  return (
    <div className="workspace-page">
      <AppHeader
        variant="workspace"
        activePage="workspace"
        onNavigate={onNavigate}
        unreadCount={unreadCount}
        profileImageUrl={profileImageUrl}
        onProfileImageError={onProfileImageError}
        workspaceActions={
          <button
            className="export-button"
            type="button"
            onClick={onExport}
            disabled={isExporting || isSubmittingClarification}
          >
            <Download size={17} />
            {isExporting ? 'Menyiapkan ekspor...' : 'Export PDF & Markdown'}
          </button>
        }
      />

      {notice && (
        <div className="toast">
          <Check size={16} />
          <span>{notice}</span>
          {downloadUrls && (
            <span className="toast-downloads">
              <a
                href={downloadUrls.pdf_url}
                onClick={(event) => {
                  event.preventDefault()
                  void downloadFile(downloadUrls.pdf_url, 'Proposal.pdf').catch((error: unknown) =>
                    onNoticeChange(error instanceof Error ? error.message : 'PDF gagal diunduh.'),
                  )
                }}
              >
                PDF
              </a>
              <a
                href={downloadUrls.readme_url}
                onClick={(event) => {
                  event.preventDefault()
                  void downloadFile(downloadUrls.readme_url, 'README.md').catch((error: unknown) =>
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
          <button type="button" onClick={() => onNoticeChange('')} aria-label="Tutup notifikasi">
            <X size={14} />
          </button>
        </div>
      )}

      <main className="workspace-grid">
        <aside className="context-panel">
          <div className="panel-heading">
            <div>
              <p className="panel-kicker">PROSES SELESAI</p>
              <h2>Konteks Proyek</h2>
            </div>
            <span className="status-dot" />
          </div>

          <div className="context-panel-scroll">
            <section className="security-card">
              <div className="security-icon">
                <ShieldCheck size={20} />
              </div>
              <div>
                <strong>Aman: berkas sensitif diblokir</strong>
                <p>
                  {projectResult.security_report.scanned_files_count} dipindai
                  {safeFiles.length > 0 ? ` · ${safeFiles.length} aman` : ''} ·{' '}
                  {blockedFiles.length} diblokir
                </p>
              </div>
            </section>

            <section className="context-section">
              <div className="context-section-heading">
                <h3>
                  <FolderGit size={16} /> Berkas Aman
                </h3>
                <span>
                  {safeFiles.length > 0
                    ? safeFiles.length
                    : projectResult.security_report.scanned_files_count}
                </span>
              </div>
              {safeFiles.length > 0 ? (
                <>
                  <div className="safe-list" id="safe-files-list">
                    {safeFiles.slice(0, showAllSafeFiles ? safeFiles.length : 4).map((file) => (
                      <div className="safe-file" key={file}>
                        <FileCode2 size={14} />
                        <code>{file}</code>
                      </div>
                    ))}
                  </div>
                  {safeFiles.length > 4 && (
                    <button
                      className="safe-list-toggle"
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
                <p className="safe-empty-summary">
                  {projectResult.security_report.scanned_files_count} berkas dipindai dan aman.
                </p>
              )}
            </section>

            <SpecAccordion
              title="Berkas Sensitif Diblokir"
              icon={FolderLock}
              badge={blockedFiles.length}
              isOpen={showBlockedFiles}
              controlsId="blocked-files-disclosure"
              onToggle={() => setShowBlockedFiles((open) => !open)}
            >
              {blockedFiles.length > 0 ? (
                <div className="blocked-list">
                  {blockedFiles.map((file) => (
                    <div className="blocked-file" key={file}>
                      <LockKeyhole size={14} />
                      <code>{file}</code>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="safe-empty-summary">Tidak ada berkas sensitif terdeteksi.</p>
              )}
            </SpecAccordion>

            <SpecAccordion
              title="Transkrip Audio"
              icon={AudioLines}
              badge={projectResult.audio_transcript ? 'Tersedia' : 'Kosong'}
              isOpen={showAudioTranscript}
              controlsId="audio-transcript-disclosure"
              onToggle={() => setShowAudioTranscript((open) => !open)}
            >
              <div className="transcript-card">
                <div className="audio-wave" aria-hidden="true">
                  {[12, 18, 9, 22, 15, 26, 12, 19, 28, 16, 10, 22, 14, 18].map((height, index) => (
                    <i key={index} style={{ height }} />
                  ))}
                </div>
                <p>
                  {projectResult.audio_transcript || 'Tidak ada transkrip audio untuk proyek ini.'}
                </p>
              </div>
            </SpecAccordion>
          </div>

          <section className="confidence-summary">
            <ConfidenceGauge
              score={projectResult.overall_confidence}
              autonomyMode={projectResult.autonomy_mode}
            />
          </section>
        </aside>

        <section className="editor-panel">
          <div className="editor-toolbar">
            <div className="document-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'technical'}
                className={activeTab === 'technical' ? 'active' : ''}
                onClick={() => onTabChange('technical')}
              >
                <FileCode2 size={16} /> Technical
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'business'}
                className={activeTab === 'business' ? 'active' : ''}
                onClick={() => onTabChange('business')}
              >
                <FileText size={16} /> Business
              </button>
            </div>
            <div className="editor-actions">
              <span className="autosave">
                <Check size={13} /> Tersimpan otomatis
              </span>
            </div>
          </div>

          {activeTab === 'technical' ? (
            <div className="technical-editor">
              <textarea
                value={readmeDraft}
                onChange={(event) => onReadmeChange(event.target.value)}
                aria-label="Editor README teknis"
              />
            </div>
          ) : (
            <div className="business-editor">
              <nav className="section-nav" aria-label="Bagian dokumen">
                {businessSections.map((section, index) => {
                  const sectionDraft = sectionDrafts[section.section_id] ?? section.content
                  const isResolved = isSectionNeedsInputResolved(section, sectionDraft)
                  return (
                    <button
                      type="button"
                      key={section.section_id}
                      className={currentSection?.section_id === section.section_id ? 'active' : ''}
                      onClick={() => onSectionSelect(section.section_id)}
                    >
                      <span>{String(index + 1).padStart(2, '0')}</span>
                      <div>
                        <strong>{stripSectionPrefix(section.title)}</strong>
                        <small>
                          {section.mode === 'AUTOMATE'
                            ? 'Terverifikasi otomatis'
                            : section.mode === 'AUGMENT'
                              ? 'Perlu tinjauan'
                              : isResolved
                                ? 'Dilengkapi manual'
                                : 'Menunggu klarifikasi'}
                        </small>
                      </div>
                      {section.mode === 'AUTOMATE' || isResolved ? (
                        <Check className="section-check" size={15} />
                      ) : (
                        <CircleAlert className="section-alert" size={15} />
                      )}
                    </button>
                  )
                })}
              </nav>

              <div className="section-content">
                {currentSection && (
                  <>
                    <div className="section-title-row">
                      <div>
                        <p>SECTION {String(currentSectionIndex + 1).padStart(2, '0')}</p>
                        <h2>{currentSection.title}</h2>
                      </div>
                      <div className={`score-badge ${currentSection.mode.toLowerCase()}`}>
                        {currentSection.mode === 'AUTOMATE' ? (
                          <ShieldCheck size={14} />
                        ) : currentSection.mode === 'AUGMENT' ? (
                          <Info size={14} />
                        ) : (
                          <CircleAlert size={14} />
                        )}
                        {currentSection.mode === 'AUTOMATE'
                          ? `${currentSection.confidence_score}% · AUTOMATE · Terverifikasi otomatis`
                          : `${currentSection.confidence_score}% · ${currentSection.mode}`}
                      </div>
                    </div>

                    {currentSection.mode === 'AUGMENT' && (
                      <div className="review-banner">
                        <CircleAlert size={17} />
                        <div>
                          <strong>Perlu tinjauan manusia</strong>
                          <p>
                            {currentSection.review_note ||
                              'Periksa kembali isi bagian ini sebelum ekspor.'}
                          </p>
                        </div>
                      </div>
                    )}

                    {currentSection.mode === 'NEEDS_INPUT' ? (
                      <>
                        <div className="clarification-banner">
                          <CircleAlert size={17} />
                          <div>
                            <strong>Klarifikasi diperlukan</strong>
                            <p>
                              {currentSection.review_note ||
                                'Sistem membutuhkan informasi tambahan untuk menyelesaikan bagian ini.'}
                            </p>
                          </div>
                        </div>
                        <textarea
                          className="augment-editor needs-input"
                          value={sectionDrafts[currentSection.section_id] ?? currentSection.content}
                          onChange={(event) =>
                            onSectionDraftChange(currentSection.section_id, event.target.value)
                          }
                          aria-label={`Editor ${currentSection.title}`}
                        />
                        <div className="clarification-form">
                          <label htmlFor={`clarification-${currentSection.section_id}`}>
                            Jawaban klarifikasi untuk generate ulang
                          </label>
                          <textarea
                            id={`clarification-${currentSection.section_id}`}
                            value={clarificationDrafts[currentSection.section_id] ?? ''}
                            onChange={(event) =>
                              onClarificationDraftChange(
                                currentSection.section_id,
                                event.target.value,
                              )
                            }
                            placeholder="Tambahkan konteks yang dibutuhkan..."
                          />
                          {isMockApi && (
                            <p>
                              Mode demo: Anda dapat menyunting draf di atas secara langsung atau
                              aktifkan API backend untuk menyusun ulang otomatis.
                            </p>
                          )}
                          <button
                            className="clarification-submit"
                            type="button"
                            onClick={() =>
                              onRegenerateWithClarification(
                                currentSection.section_id,
                                clarificationDrafts[currentSection.section_id] ?? '',
                              )
                            }
                            disabled={
                              isExporting ||
                              isSubmittingClarification ||
                              !clarificationDrafts[currentSection.section_id]?.trim() ||
                              isMockApi
                            }
                          >
                            {isSubmittingClarification
                              ? 'Mengirim & menyusun ulang...'
                              : 'Kirim klarifikasi & generate ulang'}
                          </button>
                        </div>
                      </>
                    ) : (
                      <textarea
                        className={
                          currentSection.mode === 'AUGMENT'
                            ? 'augment-editor augment'
                            : 'normal-editor automate'
                        }
                        value={sectionDrafts[currentSection.section_id] ?? currentSection.content}
                        onChange={(event) =>
                          onSectionDraftChange(currentSection.section_id, event.target.value)
                        }
                        aria-label={`Editor ${currentSection.title}`}
                      />
                    )}
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
