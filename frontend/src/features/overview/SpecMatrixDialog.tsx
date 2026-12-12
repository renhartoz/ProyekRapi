import { Info } from 'lucide-react'
import { Button } from '../../components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '../../components/ui/dialog'

const SPEC_MATRIX_ROWS = [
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

export function SpecMatrixDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" className="self-start">
          <Info aria-hidden="true" />
          Lihat spesifikasi sistem
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="text-lg!">Spesifikasi Sistem ProyekRapi</DialogTitle>
          <DialogDescription>Arsitektur dan matriks pipeline ProyekRapi.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 sm:grid-cols-2">
          {SPEC_MATRIX_ROWS.map((row) => (
            <article className="rounded-md border border-border p-3" key={row.title}>
              <strong className="text-sm font-semibold">{row.title}</strong>
              <p className="mt-1 text-sm text-muted-foreground">{row.detail}</p>
            </article>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  )
}
