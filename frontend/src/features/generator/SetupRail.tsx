import { Check, FileText, FolderLock, LockKeyhole, Mic, X } from 'lucide-react'
import { Badge } from '../../components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card'
import type { TemplateType } from '../../types'
import { templates } from './TemplatePicker'

export interface SetupRailProps {
  template: TemplateType
  hasAudio: boolean
  hasNotes: boolean
  isMockApi: boolean
}

function RailRow({ present, label }: { present: boolean; label: string }) {
  return (
    <div className="flex items-center justify-between gap-2">
      <span className="flex items-center gap-2 text-sm text-muted-foreground">
        {present ? (
          <Mic className="size-4 shrink-0" aria-hidden="true" />
        ) : (
          <FileText className="size-4 shrink-0" aria-hidden="true" />
        )}
        {label}
      </span>
      <Badge variant={present ? 'secondary' : 'outline'}>
        {present ? (
          <Check className="size-3" aria-hidden="true" />
        ) : (
          <X className="size-3" aria-hidden="true" />
        )}
        {present ? 'Siap' : 'Kosong'}
      </Badge>
    </div>
  )
}

export function SetupRail({ template, hasAudio, hasNotes, isMockApi }: SetupRailProps) {
  const selectedTemplate = templates.find((item) => item.id === template) ?? templates[0]
  const chapterCount = selectedTemplate.chapters.length

  return (
    <aside className="setup-rail flex flex-col gap-4 lg:sticky lg:top-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base!">Ringkasan pengaturan</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Template</span>
            <Badge variant="secondary" className="font-mono">
              {selectedTemplate.id}
            </Badge>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">Jumlah bab</span>
            <span className="font-mono text-sm font-semibold tabular-nums">{chapterCount} Bab</span>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base!">Konteks proyek</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <RailRow present={hasAudio} label="Memo suara" />
          <RailRow present={hasNotes} label="Catatan teks" />
        </CardContent>
      </Card>

      <Card>
        <CardContent className="flex flex-col gap-3">
          <div className="flex items-start gap-2">
            <LockKeyhole className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              Berkas sensitif diblokir otomatis sebelum pemindaian.
            </p>
          </div>
          <div className="flex items-start gap-2">
            <FolderLock className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
            <p className="text-sm text-muted-foreground">
              Isolasi folder membatasi pemindaian pada direktori yang diizinkan.
            </p>
          </div>
          {isMockApi && (
            <p className="rounded-md bg-secondary px-3 py-2 text-xs text-muted-foreground">
              Mode demo: data contoh lokal digunakan tanpa memanggil backend.
            </p>
          )}
        </CardContent>
      </Card>
    </aside>
  )
}
