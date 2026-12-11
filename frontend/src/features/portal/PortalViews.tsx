import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type PointerEvent,
} from 'react'
import {
  ArrowRight,
  Check,
  CheckCheck,
  CircleAlert,
  CircleUserRound,
  CreditCard,
  FileCode2,
  FileText,
  FolderGit,
  History,
  Info,
  LockKeyhole,
  Moon,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Upload,
  X,
  type LucideIcon,
} from 'lucide-react'
import { AppHeader } from '../../components/AppHeader'
import { BrandMark } from '../../components/BrandMark'
import type { AppNotification, HistoryItem, Page, Plan, TemplateType, Theme } from '../../types'

const featureCards = [
  {
    id: 'create',
    title: 'Buat Dokumen',
    label: 'GENERASI AI',
    description: 'Ubah repositori GitHub dan konteks proyek menjadi README serta proposal.',
    icon: FileCode2,
  },
  {
    id: 'history',
    title: 'Riwayat',
    label: 'ARSIP PROYEK',
    description: 'Buka kembali draf, lanjutkan tinjauan, dan temukan dokumen sebelumnya.',
    icon: History,
  },
  {
    id: 'profile',
    title: 'Profil',
    label: 'AKUN ANDA',
    description: 'Atur nama tampilan, email, serta informasi peran atau organisasi.',
    icon: CircleUserRound,
  },
] satisfies { id: Page; title: string; label: string; description: string; icon: LucideIcon }[]

const templateLabels: Record<TemplateType, string> = {
  GEMASTIK: 'GEMASTIK',
  NASA_SPACE_APPS: 'NASA Space Apps',
  CLIENT_HANDOVER: 'Client Handover',
}

const specMatrixRows = [
  {
    title: 'Security Layer',
    detail:
      'MCP Security Filter memblokir berkas sensitif (.env, *.pem, *.key, kredensial) sebelum pengindeksan dengan isolasi folder opsional.',
  },
  {
    title: 'RAG Retrieval',
    detail:
      'ChromaDB lokal (ONNX) memadukan konteks kode aman serta memo audio dan catatan teks untuk generasi berbasis bukti.',
  },
  {
    title: 'Hybrid Guardrails',
    detail:
      'AUTOMATE (> 90%) terverifikasi otomatis · AUGMENT (70%–90%) perlu tinjauan manusia · NEEDS_INPUT (< 70%) memerlukan klarifikasi.',
  },
  {
    title: 'Export Engine',
    detail:
      'WeasyPrint A4 merender proposal GEMASTIK, NASA_SPACE_APPS, dan CLIENT_HANDOVER beserta README.md terstruktur.',
  },
] as const

interface SpecMatrixModalProps {
  onClose: () => void
}

function SpecMatrixModal({ onClose }: SpecMatrixModalProps) {
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeButtonRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    closeButtonRef.current?.focus()
  }, [])

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
        return
      }

      if (event.key !== 'Tab') return

      const dialog = dialogRef.current
      if (!dialog) return

      const focusableElements = Array.from(
        dialog.querySelectorAll<HTMLElement>(
          'a[href], button:not(:disabled), textarea:not(:disabled), input:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ).filter(
        (element) =>
          !element.hasAttribute('disabled') && element.getAttribute('aria-hidden') !== 'true',
      )

      if (focusableElements.length === 0) {
        event.preventDefault()
        return
      }

      const firstElement = focusableElements[0]
      const lastElement = focusableElements[focusableElements.length - 1]
      const activeElement = document.activeElement as HTMLElement | null

      if (event.shiftKey) {
        if (!activeElement || !dialog.contains(activeElement) || activeElement === firstElement) {
          event.preventDefault()
          lastElement.focus()
        }
      } else if (
        !activeElement ||
        !dialog.contains(activeElement) ||
        activeElement === lastElement
      ) {
        event.preventDefault()
        firstElement.focus()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => {
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [onClose])

  return (
    <div
      className="spec-modal-backdrop"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose()
        }
      }}
    >
      <div
        ref={dialogRef}
        className="spec-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="spec-modal-title"
      >
        <div className="spec-modal-header">
          <div>
            <p className="eyebrow">ARCHITECTURE &amp; PIPELINE MATRIX</p>
            <h2 id="spec-modal-title">Spesifikasi Sistem ProyekRapi</h2>
          </div>
          <button
            ref={closeButtonRef}
            className="modal-close-button"
            type="button"
            aria-label="Tutup spesifikasi sistem"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>
        <div className="spec-matrix-grid">
          {specMatrixRows.map((row) => (
            <article className="spec-matrix-row" key={row.title}>
              <strong>{row.title}</strong>
              <span>{row.detail}</span>
            </article>
          ))}
        </div>
      </div>
    </div>
  )
}

export interface PortalViewsProps {
  page: Exclude<Page, 'create' | 'workspace'>
  theme: Theme
  selectedPlan: Plan
  profileName: string
  profileEmail: string
  profileRole: string
  profileImageUrl: string
  notifications: AppNotification[]
  history: HistoryItem[]
  notice: string
  appLogo?: string
  landingLogo?: string
  circuitArt?: string
  onNavigate: (page: Page) => void
  onThemeChange: (theme: Theme) => void
  onPlanSelect: (plan: Plan) => void
  onOpenNotification: (notification: AppNotification) => void
  onMarkAllNotificationsRead: () => void
  onOpenHistoryItem: (item: HistoryItem) => void
  onProfileNameChange: (value: string) => void
  onProfileEmailChange: (value: string) => void
  onProfileRoleChange: (value: string) => void
  onProfileImageChange: (event: ChangeEvent<HTMLInputElement>) => void
  onProfileImageError: () => void
  onProfileSave: () => void
  onNoticeChange: (message: string) => void
  onSpotlight?: (event: PointerEvent<HTMLElement>) => void
}

export function PortalViews({
  page,
  theme,
  selectedPlan,
  profileName,
  profileEmail,
  profileRole,
  profileImageUrl,
  notifications,
  history,
  notice,
  onNavigate,
  onThemeChange,
  onPlanSelect,
  onOpenNotification,
  onMarkAllNotificationsRead,
  onOpenHistoryItem,
  onProfileNameChange,
  onProfileEmailChange,
  onProfileRoleChange,
  onProfileImageChange,
  onProfileImageError,
  onProfileSave,
  onNoticeChange,
}: PortalViewsProps) {
  const profileImageInputRef = useRef<HTMLInputElement>(null)
  const specTriggerRef = useRef<HTMLButtonElement>(null)
  const [showSpecModal, setShowSpecModal] = useState(false)
  const [prevPage, setPrevPage] = useState(page)
  const wasSpecModalOpenRef = useRef(false)
  const closeSpecModal = useCallback(() => setShowSpecModal(false), [])
  const unreadCount = notifications.filter((notification) => notification.unread).length

  if (page !== prevPage) {
    setPrevPage(page)
    if (showSpecModal) {
      setShowSpecModal(false)
    }
  }

  useEffect(() => {
    if (
      wasSpecModalOpenRef.current &&
      !showSpecModal &&
      page === 'dashboard' &&
      specTriggerRef.current?.isConnected
    ) {
      specTriggerRef.current.focus()
    }
    wasSpecModalOpenRef.current = showSpecModal
  }, [page, showSpecModal])

  if (page === 'landing') {
    return (
      <main className="landing-page">
        <section className="landing-hero-plate text-center">
          <div className="landing-hero-grid flex flex-col items-center">
            <div className="landing-brand-row justify-center">
              <span className="brand-mark" aria-hidden="true">
                <BrandMark size="lg" />
              </span>
              <span className="brand-name">
                Proyek<span>Rapi</span>
              </span>
            </div>
            <span className="eyebrow-pill mb-4">Unified Code-to-Pitch Engine</span>
            <h1 className="mx-auto max-w-[20ch]">
              Ubah repositori menjadi proposal siap presentasi
            </h1>
            <p className="mx-auto">
              Konversi repositori GitHub dan konteks suara menjadi README teknis serta proposal A4
              terverifikasi otomatis.
            </p>
            <div className="stack-pill-row justify-center">
              <span className="stack-pill">MCP Security Filter</span>
              <span className="stack-pill">Hybrid Guardrails</span>
              <span className="stack-pill">WeasyPrint A4</span>
            </div>
            <button
              className="landing-logo-button"
              type="button"
              aria-label="Buka Home"
              onClick={() => onNavigate('dashboard')}
            >
              Masuk ke Workspace <ArrowRight size={17} />
            </button>
          </div>
        </section>
      </main>
    )
  }

  if (page === 'dashboard') {
    return (
      <div className="portal-page">
        <AppHeader
          activePage="dashboard"
          onNavigate={onNavigate}
          unreadCount={unreadCount}
          profileImageUrl={profileImageUrl}
          onProfileImageError={onProfileImageError}
        />
        <main className="portal-main">
          <section className="portal-welcome">
            <div>
              <span className="eyebrow-pill">RUANG KERJA AI ANDA</span>
              <h1>
                Dokumentasi rapi,
                <br />
                <span>fokus tetap terjaga.</span>
              </h1>
              <p>
                Ubah repositori dan ide proyek menjadi dokumen teknis dan proposal yang siap
                ditinjau.
              </p>
              <div className="footer-actions">
                <button
                  className="generate-button"
                  type="button"
                  onClick={() => onNavigate('create')}
                >
                  Buat dokumen baru <ArrowRight size={17} />
                </button>
                <button
                  ref={specTriggerRef}
                  className="spec-toggle-pill"
                  type="button"
                  aria-haspopup="dialog"
                  aria-expanded={showSpecModal}
                  onClick={() => setShowSpecModal(true)}
                >
                  <Info size={15} />
                  Lihat Spesifikasi Sistem
                </button>
              </div>
            </div>
            <div className="welcome-visual" aria-hidden="true">
              <div className="visual-orbit orbit-one" />
              <div className="visual-orbit orbit-two" />
              <div className="visual-document-back" />
              <div className="visual-document">
                <FileText size={30} />
                <span>README.md</span>
                <i />
                <i />
                <i />
              </div>
            </div>
          </section>

          <section className="feature-grid" aria-label="Fitur ProyekRapi">
            {featureCards.map((feature) => {
              const Icon = feature.icon
              return (
                <button
                  className="portal-card feature-card"
                  type="button"
                  key={feature.id}
                  onClick={() => onNavigate(feature.id)}
                >
                  <span className="feature-card-top">
                    <span className="feature-icon">
                      <Icon size={18} />
                    </span>
                    <span className="feature-label">{feature.label}</span>
                  </span>
                  <strong>{feature.title}</strong>
                  <span className="feature-description">{feature.description}</span>
                  <ArrowRight className="feature-arrow" size={15} />
                </button>
              )
            })}
          </section>

          <section className="portal-lower-grid">
            <article className="portal-card notification-preview">
              <div className="portal-card-heading">
                <div>
                  <p className="eyebrow">PEMBARUAN AKUN</p>
                  <h2>Notifikasi</h2>
                </div>
                <button
                  className="text-action"
                  type="button"
                  onClick={() => onNavigate('notifications')}
                >
                  Lihat semua <ArrowRight size={14} />
                </button>
              </div>
              {notifications.length > 0 ? (
                notifications.slice(0, 2).map((notification) => {
                  const Icon = notification.kind === 'security' ? ShieldCheck : FileText
                  return (
                    <button
                      className={`notification-row ${notification.unread ? 'unread' : ''}`}
                      type="button"
                      key={notification.id}
                      onClick={() => onOpenNotification(notification)}
                    >
                      <span className={`notification-icon ${notification.kind}`}>
                        <Icon size={17} />
                      </span>
                      <span className="notification-copy">
                        <strong>{notification.title}</strong>
                        <span>{notification.message}</span>
                      </span>
                      <span className="notification-time">{notification.time}</span>
                      {notification.unread && <i className="unread-dot" />}
                    </button>
                  )
                })
              ) : (
                <p className="notification-empty-state">
                  Belum ada aktivitas sesi. Buat dokumen untuk melihat pembaruan di sini.
                </p>
              )}
            </article>
            <article className="portal-card plan-summary">
              <span className="stat-icon">
                <CreditCard size={17} />
              </span>
              <p className="eyebrow">PAKET ANDA</p>
              <h2>
                {selectedPlan === 'monthly' ? 'Langganan Bulanan' : 'Paket Penyelesaian Proyek'}
              </h2>
              <div className="plan-price">
                {selectedPlan === 'monthly' ? 'Rp50.000' : 'Rp25.000'}{' '}
                <small>{selectedPlan === 'monthly' ? '/ bulan' : '/ proyek'}</small>
              </div>
              <p>
                {selectedPlan === 'monthly'
                  ? 'Revisi dokumentasi berulang untuk proyek yang terus berkembang.'
                  : 'Satu generasi dokumen teknis dan proposal dari repositori.'}
              </p>
              <button className="text-action" type="button" onClick={() => onNavigate('plans')}>
                Lihat semua paket <ArrowRight size={14} />
              </button>
            </article>
          </section>
        </main>
        {showSpecModal && <SpecMatrixModal onClose={closeSpecModal} />}
      </div>
    )
  }

  if (page === 'plans') {
    return (
      <div className="portal-page">
        <AppHeader
          activePage="plans"
          onNavigate={onNavigate}
          unreadCount={unreadCount}
          profileImageUrl={profileImageUrl}
          onProfileImageError={onProfileImageError}
        />
        <main className="portal-main plans-main">
          <section className="page-intro">
            <p className="eyebrow">PAKET PROYEKRAPI</p>
            <h1>
              Pilih cara kerja
              <br />
              <span>yang cocok untukmu.</span>
            </h1>
            <p>Pilih kebutuhan satu proyek atau revisi berulang setiap bulan.</p>
          </section>
          <div className="pricing-grid">
            <article className={`pricing-card ${selectedPlan === 'project' ? 'selected' : ''}`}>
              <div className="pricing-card-top">
                <span className="pricing-icon">
                  <FileText size={20} />
                </span>
                <span className="plan-label">SEKALI PAKAI</span>
              </div>
              <h2>Paket Penyelesaian Proyek</h2>
              <p className="pricing-description">Untuk kebutuhan dokumentasi satu proyek.</p>
              <div className="pricing-amount">
                Rp25.000 <small>/ proyek</small>
              </div>
              <div className="pricing-rule" />
              <ul>
                <li>
                  <Check size={15} />
                  Satu kali integrasi repositori
                </li>
                <li>
                  <Check size={15} />
                  README teknis siap ditinjau
                </li>
                <li>
                  <Check size={15} />
                  Proposal bisnis dalam template pilihan
                </li>
                <li>
                  <Check size={15} />
                  Ekspor Markdown dan PDF
                </li>
              </ul>
              <button
                className="plan-button"
                type="button"
                onClick={() => {
                  onPlanSelect('project')
                  onNavigate('create')
                }}
              >
                Gunakan paket ini <ArrowRight size={16} />
              </button>
            </article>
            <article
              className={`pricing-card featured-plan ${selectedPlan === 'monthly' ? 'selected' : ''}`}
            >
              <div className="popular-tag">FLEKSIBEL UNTUK PROYEK AKTIF</div>
              <div className="pricing-card-top">
                <span className="pricing-icon">
                  <Sparkles size={20} />
                </span>
                <span className="plan-label">BERLANGGANAN</span>
              </div>
              <h2>Langganan Bulanan</h2>
              <p className="pricing-description">
                Untuk developer dengan kebutuhan revisi berulang.
              </p>
              <div className="pricing-amount">
                Rp50.000 <small>/ bulan</small>
              </div>
              <div className="pricing-rule" />
              <ul>
                <li>
                  <Check size={15} />
                  Fleksibilitas revisi dokumen berulang
                </li>
                <li>
                  <Check size={15} />
                  Cocok untuk proyek yang terus berkembang
                </li>
                <li>
                  <Check size={15} />
                  README dan proposal dalam satu alur
                </li>
                <li>
                  <Check size={15} />
                  Dukungan template kompetisi dan klien
                </li>
              </ul>
              <button
                className="plan-button"
                type="button"
                onClick={() => {
                  onPlanSelect('monthly')
                  onNavigate('create')
                }}
              >
                Pilih langganan <ArrowRight size={16} />
              </button>
            </article>
          </div>
          <p className="pricing-footnote">
            <LockKeyhole size={14} />
            Paket contoh untuk prototype. Pembayaran belum diaktifkan.
          </p>
        </main>
      </div>
    )
  }

  if (page === 'notifications') {
    return (
      <div className="portal-page">
        <AppHeader
          activePage="notifications"
          onNavigate={onNavigate}
          unreadCount={unreadCount}
          profileImageUrl={profileImageUrl}
          onProfileImageError={onProfileImageError}
        />
        <main className="portal-main notifications-main">
          <section className="page-intro notifications-intro">
            <p className="eyebrow">PEMBARUAN AKUN</p>
            <h1>Notifikasi</h1>
            <p>Informasi proses, keamanan, dan dokumen proyek Anda.</p>
          </section>
          <section className="portal-card notifications-card">
            <div className="portal-card-heading">
              <div>
                <p className="eyebrow">AKTIVITAS TERBARU</p>
                <h2>{unreadCount ? `${unreadCount} belum dibaca` : 'Semua sudah dibaca'}</h2>
              </div>
              <button
                className="text-action"
                type="button"
                onClick={onMarkAllNotificationsRead}
                disabled={!unreadCount}
              >
                <CheckCheck size={15} />
                Tandai semua dibaca
              </button>
            </div>
            {notifications.length > 0 ? (
              <div className="notification-list">
                {notifications.map((notification) => {
                  const Icon =
                    notification.kind === 'security'
                      ? ShieldCheck
                      : notification.kind === 'review'
                        ? CircleAlert
                        : FileText
                  return (
                    <button
                      className={`notification-row notification-page-row ${notification.unread ? 'unread' : ''}`}
                      type="button"
                      key={notification.id}
                      onClick={() => onOpenNotification(notification)}
                    >
                      <span className={`notification-icon ${notification.kind}`}>
                        <Icon size={18} />
                      </span>
                      <span className="notification-copy">
                        <strong>{notification.title}</strong>
                        <span>{notification.message}</span>
                      </span>
                      <span className="notification-time">{notification.time}</span>
                      {notification.unread && <i className="unread-dot" />}
                      <ArrowRight className="notification-arrow" size={15} />
                    </button>
                  )
                })}
              </div>
            ) : (
              <div className="notification-empty-state">
                <p>Belum ada notifikasi. Aktivitas generasi dan ekspor akan tampil di sini.</p>
              </div>
            )}
            <div className="notification-demo-note">
              <Info size={15} />
              Notifikasi mengikuti aktivitas generasi dan ekspor proyek selama sesi aktif.
            </div>
          </section>
        </main>
      </div>
    )
  }

  if (page === 'history') {
    return (
      <div className="portal-page">
        <AppHeader
          activePage="history"
          onNavigate={onNavigate}
          unreadCount={unreadCount}
          profileImageUrl={profileImageUrl}
          onProfileImageError={onProfileImageError}
        />
        <main className="portal-main history-main">
          <section className="page-intro history-intro">
            <p className="eyebrow">ARSIP DOKUMEN</p>
            <h1>Riwayat proyek</h1>
            <p>Temukan kembali dokumen yang pernah dibuat dan lanjutkan peninjauan.</p>
          </section>
          <section className="portal-card history-card">
            {history.length > 0 ? (
              <>
                <div className="history-table-heading">
                  <span>PROYEK</span>
                  <span>TEMPLATE</span>
                  <span>STATUS</span>
                  <span>TERAKHIR DIUBAH</span>
                  <span />
                </div>
                {history.map((item) => (
                  <button
                    className="history-row"
                    type="button"
                    key={item.id}
                    onClick={() => onOpenHistoryItem(item)}
                  >
                    <span className="history-project">
                      <span className="repo-symbol">
                        <FolderGit size={17} />
                      </span>
                      <strong>{item.projectTitle}</strong>
                    </span>
                    <span className="history-template">{templateLabels[item.templateType]}</span>
                    <span className="status-pill justify-self-start">
                      <i
                        className={`history-status ${item.status === 'Diekspor' ? 'exported' : ''}`}
                      />
                      {item.status}
                    </span>
                    <span className="history-date">{item.updatedAt}</span>
                    <ArrowRight size={15} />
                  </button>
                ))}
              </>
            ) : (
              <div className="history-empty-state">
                <p>Belum ada proyek yang dibuat pada sesi ini.</p>
                <button
                  className="generate-button"
                  type="button"
                  onClick={() => onNavigate('create')}
                >
                  Buat dokumen baru <ArrowRight size={16} />
                </button>
              </div>
            )}
          </section>
          <div className="history-empty-note">
            <Info size={15} />
            Setiap proyek yang digenerate atau diekspor pada sesi ini dapat dibuka kembali di sini.
          </div>
        </main>
      </div>
    )
  }

  if (page === 'settings') {
    return (
      <div className="portal-page settings-page">
        <AppHeader
          activePage="settings"
          onNavigate={onNavigate}
          unreadCount={unreadCount}
          profileImageUrl={profileImageUrl}
          onProfileImageError={onProfileImageError}
        />
        <main className="portal-main settings-main">
          <section className="page-intro">
            <p className="eyebrow">PREFERENSI APLIKASI</p>
            <h1>Pengaturan</h1>
            <p>Sesuaikan tampilan ProyekRapi dengan suasana kerja yang nyaman.</p>
          </section>
          <section className="portal-card settings-card">
            <div className="portal-card-heading">
              <div>
                <p className="eyebrow">TAMPILAN</p>
                <h2>Tema warna</h2>
              </div>
              <Settings size={20} />
            </div>
            <p className="settings-description">
              Pilih tema untuk semua halaman, termasuk landing page. Pilihan ini tersimpan di
              perangkat Anda.
            </p>
            <div className="theme-options" role="group" aria-label="Pilih tema warna">
              <button
                className={`theme-option ${theme === 'light' ? 'active' : ''}`}
                type="button"
                onClick={() => onThemeChange('light')}
                aria-pressed={theme === 'light'}
              >
                <Sun size={18} />
                <span>
                  <strong>Aura Terang</strong>
                  <small>Mode terang · Violet &amp; Slate</small>
                </span>
                <span className="theme-option-check">
                  {theme === 'light' && <Check size={14} />}
                </span>
              </button>
              <button
                className={`theme-option ${theme === 'dark' ? 'active' : ''}`}
                type="button"
                onClick={() => onThemeChange('dark')}
                aria-pressed={theme === 'dark'}
              >
                <Moon size={18} />
                <span>
                  <strong>Aura Gelap</strong>
                  <small>Mode gelap · Obsidian &amp; Violet</small>
                </span>
                <span className="theme-option-check">
                  {theme === 'dark' && <Check size={14} />}
                </span>
              </button>
            </div>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className="portal-page">
      <AppHeader
        activePage="profile"
        onNavigate={onNavigate}
        unreadCount={unreadCount}
        profileImageUrl={profileImageUrl}
        onProfileImageError={onProfileImageError}
      />
      <main className="portal-main profile-main">
        <section className="page-intro">
          <p className="eyebrow">PENGATURAN AKUN</p>
          <h1>Profil pengguna</h1>
          <p>Kelola informasi dasar yang ditampilkan pada ruang kerja ProyekRapi.</p>
        </section>
        <div className="profile-layout">
          <aside className="portal-card profile-identity">
            <div className="profile-avatar-wrap">
              <div className={`profile-avatar ${profileImageUrl ? 'has-image' : ''}`}>
                {profileImageUrl ? (
                  <img src={profileImageUrl} alt="" onError={onProfileImageError} />
                ) : (
                  'P'
                )}
              </div>
              <input
                ref={profileImageInputRef}
                className="profile-image-input"
                type="file"
                accept="image/*"
                aria-label="Pilih foto profil"
                onChange={onProfileImageChange}
              />
              <button
                className="change-profile-image-button"
                type="button"
                onClick={() => profileImageInputRef.current?.click()}
              >
                <Upload size={13} />
                Ubah foto profil
              </button>
            </div>
            <h2>{profileName || 'Nama pengguna'}</h2>
            <p>{profileEmail || 'Email belum diisi'}</p>
            {profileRole && <p className="profile-role-preview">{profileRole}</p>}
            <span className="profile-plan-chip">
              <CreditCard size={14} />
              {selectedPlan === 'monthly' ? 'Langganan Bulanan' : 'Paket Penyelesaian Proyek'}
            </span>
          </aside>
          <section className="portal-card profile-form-card">
            <div className="portal-card-heading">
              <div>
                <p className="eyebrow">INFORMASI UMUM</p>
                <h2>Detail profil</h2>
              </div>
              <CircleUserRound size={20} />
            </div>
            <label className="profile-field">
              <span>Nama tampilan</span>
              <div className="profile-input-frame">
                <input
                  value={profileName}
                  onChange={(event) => onProfileNameChange(event.target.value)}
                  placeholder="Masukkan nama"
                />
              </div>
            </label>
            <label className="profile-field">
              <span>Email</span>
              <div className="profile-input-frame">
                <input
                  type="email"
                  value={profileEmail}
                  onChange={(event) => onProfileEmailChange(event.target.value)}
                  placeholder="nama@email.com"
                />
              </div>
            </label>
            <label className="profile-field">
              <span>
                Peran atau organisasi <small>Opsional</small>
              </span>
              <div className="profile-input-frame">
                <input
                  value={profileRole}
                  onChange={(event) => onProfileRoleChange(event.target.value)}
                  placeholder="Contoh: Mahasiswa · Universitas"
                />
              </div>
            </label>
            <div className="profile-form-footer">
              <p>Perubahan hanya tersimpan selama sesi prototype ini.</p>
              <button className="plan-button" type="button" onClick={onProfileSave}>
                Simpan perubahan <Check size={15} />
              </button>
            </div>
          </section>
        </div>
        {notice && (
          <div className="profile-notice">
            <Check size={15} />
            {notice}
            <button
              type="button"
              onClick={() => onNoticeChange('')}
              aria-label="Tutup pemberitahuan"
            >
              <X size={14} />
            </button>
          </div>
        )}
      </main>
    </div>
  )
}
