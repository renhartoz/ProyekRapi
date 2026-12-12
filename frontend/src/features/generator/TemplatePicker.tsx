import { ChevronDown, FileText, LayoutTemplate, Sparkles, type LucideIcon } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { cn } from '../../lib/utils'
import type { TemplateType } from '../../types'

export interface TemplateOption {
  id: TemplateType
  badge: string
  title: string
  description: string
  icon: LucideIcon
  chapters: readonly string[]
}

export const templates: readonly TemplateOption[] = [
  {
    id: 'GEMASTIK',
    badge: 'KOMPETISI RI',
    title: 'GEMASTIK',
    description: 'Proposal kompetisi nasional',
    icon: LayoutTemplate,
    chapters: [
      'Judul & Ringkasan Eksekutif',
      'Latar Belakang & Rumusan Masalah',
      'Solusi & Inovasi Produk',
      'Arsitektur Sistem & Implementasi Teknis',
      'Dampak, Kelayakan, & Target SDGs',
      'Kesimpulan',
    ],
  },
  {
    id: 'NASA_SPACE_APPS',
    badge: 'GLOBAL HACKATHON',
    title: 'NASA Space Apps',
    description: 'Format inovasi & dampak',
    icon: Sparkles,
    chapters: [
      'Project Summary & Challenge Addressed',
      'Solution Overview & Innovation',
      'Technical Architecture & Data/Tech Stack',
      'Real-World Impact & Scalability',
      'Future Roadmap',
    ],
  },
  {
    id: 'CLIENT_HANDOVER',
    badge: 'SERAH TERIMA',
    title: 'Client Handover',
    description: 'Dokumentasi serah-terima',
    icon: FileText,
    chapters: [
      'Ringkasan Proyek & Ruang Lingkup Deliverables',
      'Spesifikasi Teknis & Arsitektur Sistem',
      'Panduan Deployment, Konfigurasi Environment, & Akses',
      'Struktur Repositori & Daftar Endpoint/Fitur Utama',
      'Catatan Pemeliharaan & Serah Terima',
    ],
  },
]

export interface TemplatePickerProps {
  template: TemplateType
  onTemplateChange: (value: TemplateType) => void
  showOutline: boolean
  onToggleOutline: () => void
}

export function TemplatePicker({
  template,
  onTemplateChange,
  showOutline,
  onToggleOutline,
}: TemplatePickerProps) {
  const selectedTemplate = templates.find((item) => item.id === template) ?? templates[0]

  return (
    <div className="flex flex-col gap-4">
      <div className="template-grid grid grid-cols-1 gap-3 sm:grid-cols-3">
        {templates.map((item) => {
          const Icon = item.icon
          const isActive = template === item.id
          return (
            <button
              type="button"
              key={item.id}
              aria-pressed={isActive}
              onClick={() => onTemplateChange(item.id)}
              className={cn(
                'template-card flex flex-col items-start gap-3 rounded-lg border p-4 text-left transition-colors',
                isActive
                  ? 'active border-primary bg-primary/5'
                  : 'border-border hover:border-primary/50',
              )}
            >
              <span className="flex size-9 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                <Icon size={18} aria-hidden="true" />
              </span>
              <span className="flex flex-col gap-1">
                <Badge variant="secondary" className="self-start font-mono">
                  {item.badge}
                </Badge>
                <strong className="text-sm font-semibold">{item.title}</strong>
                <p className="text-xs text-muted-foreground">{item.description}</p>
              </span>
            </button>
          )
        })}
      </div>

      <div>
        <button
          className="spec-toggle-pill inline-flex items-center gap-1.5 rounded-md border border-border px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:border-primary hover:text-primary"
          type="button"
          aria-expanded={showOutline}
          aria-controls="template-outline-matrix"
          onClick={onToggleOutline}
        >
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={showOutline ? 'rotate-180 transition-transform' : 'transition-transform'}
          />
          Matriks Bab Template ({selectedTemplate.chapters.length} Bab)
        </button>
        {showOutline && (
          <div
            className="template-outline-matrix mt-3 rounded-lg border border-border bg-secondary/50 p-4"
            id="template-outline-matrix"
            aria-label={`Struktur bab ${selectedTemplate.title}`}
          >
            <p className="text-xs font-semibold uppercase tracking-wider text-primary">
              TEMPLATE {selectedTemplate.id} · {selectedTemplate.chapters.length} BAB
            </p>
            <ol className="mt-3 grid list-none grid-cols-1 gap-2 sm:grid-cols-2">
              {selectedTemplate.chapters.map((chapter, index) => (
                <li key={chapter} className="font-mono text-sm text-muted-foreground">
                  {String(index + 1).padStart(2, '0')} · {chapter}
                </li>
              ))}
            </ol>
          </div>
        )}
      </div>
    </div>
  )
}
