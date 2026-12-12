import { useRef } from 'react'
import { AudioLines, Mic, Square, Upload, X } from 'lucide-react'
import { Textarea } from '../../components/ui/textarea'
import { MAX_AUDIO_MB } from '../../lib/audio'
import { cn } from '../../lib/utils'

export interface ContextComposerProps {
  audioFile: File | null
  notes: string
  isRecording: boolean
  isPreparingRecording: boolean
  onAudioFileSelect: (file: File | null) => void
  onNotesChange: (value: string) => void
  onStartRecording: () => void
  onStopRecording: () => void
}

export function ContextComposer({
  audioFile,
  notes,
  isRecording,
  isPreparingRecording,
  onAudioFileSelect,
  onNotesChange,
  onStartRecording,
  onStopRecording,
}: ContextComposerProps) {
  const audioInputRef = useRef<HTMLInputElement>(null)

  return (
    <div className="context-grid grid grid-cols-1 gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-2">
        <label className="text-sm font-semibold">Memo suara</label>
        <input
          ref={audioInputRef}
          type="file"
          accept=".mp3,.wav,.m4a,audio/mpeg,audio/wav,audio/mp4"
          hidden
          onChange={(event) => {
            onAudioFileSelect(event.target.files?.[0] || null)
            event.target.value = ''
          }}
        />
        {audioFile ? (
          <div className="audio-selected flex items-center gap-3 rounded-md border border-border p-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
              <AudioLines size={18} aria-hidden="true" />
            </span>
            <span className="min-w-0 flex-1">
              <strong className="block truncate text-sm font-medium">{audioFile.name}</strong>
              <p className="font-mono text-xs text-muted-foreground">
                {Math.max(1, Math.round(audioFile.size / 1024))} KB
              </p>
            </span>
            <button
              className="clear-audio-button flex size-8 shrink-0 items-center justify-center rounded-md border border-border text-muted-foreground transition-colors hover:border-primary hover:text-primary"
              type="button"
              onClick={() => onAudioFileSelect(null)}
              aria-label="Hapus audio"
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        ) : (
          <div className="audio-input-actions flex flex-col gap-2">
            <button
              className="upload-zone flex items-center gap-3 rounded-md border border-dashed border-border p-3 text-left transition-colors hover:border-primary disabled:pointer-events-none disabled:opacity-50"
              type="button"
              onClick={() => audioInputRef.current?.click()}
              disabled={isRecording || isPreparingRecording}
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                <Upload size={19} aria-hidden="true" />
              </span>
              <span className="min-w-0">
                <strong className="block text-sm font-medium">Unggah memo suara</strong>
                <small className="font-mono text-xs text-muted-foreground">
                  MP3, WAV, M4A · maks. {MAX_AUDIO_MB} MB
                </small>
              </span>
            </button>
            <button
              className={cn(
                'record-audio-button inline-flex items-center justify-center gap-2 rounded-md border border-border px-3 py-2 text-sm font-medium transition-colors',
                isRecording
                  ? 'recording border-destructive bg-destructive/10 text-destructive'
                  : 'hover:border-primary hover:text-primary',
                'disabled:pointer-events-none disabled:opacity-50',
              )}
              type="button"
              onClick={isRecording ? onStopRecording : onStartRecording}
              disabled={isPreparingRecording}
            >
              {isRecording ? (
                <Square size={15} aria-hidden="true" />
              ) : (
                <Mic size={15} aria-hidden="true" />
              )}
              {isRecording ? 'Selesai rekam' : 'Rekam memo suara'}
            </button>
            {isPreparingRecording && (
              <small className="recording-status font-mono text-xs text-muted-foreground">
                Mengonversi rekaman ke WAV...
              </small>
            )}
          </div>
        )}
      </div>

      <div className="notes-field flex flex-col gap-2">
        <label htmlFor="notes" className="text-sm font-semibold">
          Catatan teks
        </label>
        <Textarea
          id="notes"
          value={notes}
          onChange={(event) => onNotesChange(event.target.value)}
          placeholder="Jelaskan tujuan, manfaat, dan target pengguna proyek..."
          className="min-h-28 flex-1 resize-y leading-relaxed"
        />
      </div>
    </div>
  )
}
