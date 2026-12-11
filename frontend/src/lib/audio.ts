export const DEFAULT_MAX_AUDIO_MB = 25

export function resolveMaxAudioMb(raw?: string): number {
  const trimmed = raw?.trim() ?? ''
  if (!trimmed) return DEFAULT_MAX_AUDIO_MB
  const parsed = Number(trimmed)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_MAX_AUDIO_MB
}

export const MAX_AUDIO_MB = resolveMaxAudioMb(import.meta.env.VITE_MAX_AUDIO_MB)
export const MAX_AUDIO_BYTES = Math.round(MAX_AUDIO_MB * 1024 * 1024)

function resolveAudioLimit(maxAudioMb: number): { limitMb: number; limitBytes: number } {
  const limitMb = maxAudioMb > 0 && Number.isFinite(maxAudioMb) ? maxAudioMb : MAX_AUDIO_MB
  return {
    limitMb,
    limitBytes: Math.round(limitMb * 1024 * 1024),
  }
}

const ALLOWED_AUDIO_EXTENSIONS = new Set(['mp3', 'wav', 'm4a'])

export type WavAudioSource = Pick<
  AudioBuffer,
  'numberOfChannels' | 'length' | 'sampleRate' | 'getChannelData'
>

export function validateAudioFile(file: File, maxAudioMb: number = MAX_AUDIO_MB): string | null {
  const dotIndex = file.name.lastIndexOf('.')
  const extension = dotIndex > 0 ? file.name.slice(dotIndex + 1).toLowerCase() : ''
  if (!ALLOWED_AUDIO_EXTENSIONS.has(extension)) {
    return 'Unggah memo suara berformat MP3, WAV, atau M4A.'
  }
  if (file.size <= 0) {
    return 'Berkas audio kosong. Pilih berkas audio yang valid.'
  }
  const { limitMb, limitBytes } = resolveAudioLimit(maxAudioMb)
  if (file.size > limitBytes) {
    return `Ukuran memo suara maksimal ${limitMb} MB.`
  }
  return null
}

export function audioBufferToWav(audioBuffer: WavAudioSource): Blob {
  const channelCount = audioBuffer.numberOfChannels
  const bytesPerSample = 2
  const dataSize = audioBuffer.length * channelCount * bytesPerSample
  const buffer = new ArrayBuffer(44 + dataSize)
  const view = new DataView(buffer)

  const writeString = (offset: number, value: string) => {
    for (let index = 0; index < value.length; index += 1) {
      view.setUint8(offset + index, value.charCodeAt(index))
    }
  }

  writeString(0, 'RIFF')
  view.setUint32(4, 36 + dataSize, true)
  writeString(8, 'WAVE')
  writeString(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, channelCount, true)
  view.setUint32(24, audioBuffer.sampleRate, true)
  view.setUint32(28, audioBuffer.sampleRate * channelCount * bytesPerSample, true)
  view.setUint16(32, channelCount * bytesPerSample, true)
  view.setUint16(34, bytesPerSample * 8, true)
  writeString(36, 'data')
  view.setUint32(40, dataSize, true)

  const channels = Array.from({ length: channelCount }, (_, channel) =>
    audioBuffer.getChannelData(channel),
  )
  let offset = 44
  for (let frame = 0; frame < audioBuffer.length; frame += 1) {
    for (let channel = 0; channel < channelCount; channel += 1) {
      const channelData = channels[channel]
      const sample = Math.max(-1, Math.min(1, channelData?.[frame] ?? 0))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += bytesPerSample
    }
  }

  return new Blob([buffer], { type: 'audio/wav' })
}

export async function convertRecordingToWav(
  recording: Blob,
  maxAudioMb: number = MAX_AUDIO_MB,
): Promise<File> {
  const audioContext = new AudioContext()
  try {
    const audioBuffer = await audioContext.decodeAudioData(await recording.arrayBuffer())
    const wav = audioBufferToWav(audioBuffer)
    const { limitMb, limitBytes } = resolveAudioLimit(maxAudioMb)
    if (wav.size > limitBytes) {
      throw new Error(
        `Rekaman melebihi batas ${limitMb} MB setelah dikonversi ke WAV. Rekam memo yang lebih singkat.`,
      )
    }
    return new File([wav], 'memo-suara.wav', { type: 'audio/wav' })
  } finally {
    await audioContext.close()
  }
}
