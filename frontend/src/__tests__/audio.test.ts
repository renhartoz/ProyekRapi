import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_MAX_AUDIO_MB,
  MAX_AUDIO_BYTES,
  MAX_AUDIO_MB,
  audioBufferToWav,
  convertRecordingToWav,
  resolveMaxAudioMb,
  validateAudioFile,
} from '../lib/audio'

describe('resolveMaxAudioMb', () => {
  it('defaults to 25 when input is missing, empty, non-positive, or non-finite', () => {
    expect(DEFAULT_MAX_AUDIO_MB).toBe(25)
    expect(MAX_AUDIO_MB).toBe(25)
    expect(resolveMaxAudioMb(undefined)).toBe(25)
    expect(resolveMaxAudioMb('')).toBe(25)
    expect(resolveMaxAudioMb('   ')).toBe(25)
    expect(resolveMaxAudioMb('0')).toBe(25)
    expect(resolveMaxAudioMb('-5')).toBe(25)
    expect(resolveMaxAudioMb('abc')).toBe(25)
    expect(resolveMaxAudioMb('NaN')).toBe(25)
    expect(resolveMaxAudioMb('Infinity')).toBe(25)
  })

  it('parses valid positive integer and decimal strings', () => {
    expect(resolveMaxAudioMb('4')).toBe(4)
    expect(resolveMaxAudioMb(' 4.5 ')).toBe(4.5)
  })
})

describe('validateAudioFile', () => {
  it('defines MAX_AUDIO_BYTES as 25MB', () => {
    expect(MAX_AUDIO_BYTES).toBe(25 * 1024 * 1024)
  })

  it('allows .mp3, .wav, and .m4a files within 25MB limit', () => {
    expect(validateAudioFile(new File(['a'], 'memo.mp3', { type: 'audio/mpeg' }))).toBeNull()
    expect(validateAudioFile(new File(['a'], 'memo.wav', { type: 'audio/wav' }))).toBeNull()
    expect(validateAudioFile(new File(['a'], 'MEMO.M4A', { type: 'audio/mp4' }))).toBeNull()

    const boundaryFile = new File(['a'], 'boundary.wav', { type: 'audio/wav' })
    Object.defineProperty(boundaryFile, 'size', { value: MAX_AUDIO_BYTES })
    expect(validateAudioFile(boundaryFile)).toBeNull()
  })

  it('rejects unsupported formats such as .ogg or files without extension', () => {
    expect(validateAudioFile(new File(['a'], 'voice.ogg', { type: 'audio/ogg' }))).toBe(
      'Unggah memo suara berformat MP3, WAV, atau M4A.',
    )
    expect(validateAudioFile(new File(['a'], 'mp3', { type: 'audio/mpeg' }))).toBe(
      'Unggah memo suara berformat MP3, WAV, atau M4A.',
    )
  })

  it('rejects 0-byte audio files', () => {
    expect(validateAudioFile(new File([], 'empty.mp3', { type: 'audio/mpeg' }))).toBe(
      'Berkas audio kosong. Pilih berkas audio yang valid.',
    )
    expect(validateAudioFile(new File([], 'empty.wav', { type: 'audio/wav' }))).toBe(
      'Berkas audio kosong. Pilih berkas audio yang valid.',
    )
  })

  it('rejects files larger than 25MB', () => {
    const oversizedFile = new File(['a'], 'oversized.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(oversizedFile, 'size', { value: MAX_AUDIO_BYTES + 1 })

    expect(validateAudioFile(oversizedFile)).toBe('Ukuran memo suara maksimal 25 MB.')
  })

  it('enforces a custom maxAudioMb limit', () => {
    const fourMbFile = new File(['a'], 'four.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(fourMbFile, 'size', { value: 4 * 1024 * 1024 })
    expect(validateAudioFile(fourMbFile, 4)).toBeNull()

    const fiveMbFile = new File(['a'], 'five.mp3', { type: 'audio/mpeg' })
    Object.defineProperty(fiveMbFile, 'size', { value: 5 * 1024 * 1024 })
    expect(validateAudioFile(fiveMbFile, 4)).toBe('Ukuran memo suara maksimal 4 MB.')
  })
})

describe('audioBufferToWav', () => {
  it('encodes valid RIFF/WAVE header and 16-bit PCM samples', async () => {
    const samples = new Float32Array([-1, 0, 1, 1.5])
    const fakeBuffer = {
      numberOfChannels: 1,
      length: samples.length,
      sampleRate: 16_000,
      getChannelData: () => samples,
    }

    const wavBlob = audioBufferToWav(fakeBuffer)
    expect(wavBlob.type).toBe('audio/wav')
    expect(wavBlob.size).toBe(44 + samples.length * 2)

    const bytes = await wavBlob.arrayBuffer()
    const view = new DataView(bytes)
    const ascii = (offset: number, length: number) =>
      String.fromCharCode(...new Uint8Array(bytes, offset, length))

    expect(ascii(0, 4)).toBe('RIFF')
    expect(view.getUint32(4, true)).toBe(36 + samples.length * 2)
    expect(ascii(8, 4)).toBe('WAVE')
    expect(ascii(12, 4)).toBe('fmt ')
    expect(view.getUint32(16, true)).toBe(16)
    expect(view.getUint16(20, true)).toBe(1)
    expect(view.getUint16(22, true)).toBe(1)
    expect(view.getUint32(24, true)).toBe(16_000)
    expect(view.getUint32(28, true)).toBe(32_000)
    expect(view.getUint16(32, true)).toBe(2)
    expect(view.getUint16(34, true)).toBe(16)
    expect(ascii(36, 4)).toBe('data')
    expect(view.getUint32(40, true)).toBe(samples.length * 2)

    expect(view.getInt16(44, true)).toBe(-32_768)
    expect(view.getInt16(46, true)).toBe(0)
    expect(view.getInt16(48, true)).toBe(32_767)
    expect(view.getInt16(50, true)).toBe(32_767)
  })

  it('interleaves multi-channel stereo samples accurately', async () => {
    const left = new Float32Array([0.5, -0.5])
    const right = new Float32Array([-0.5, 0.5])
    const wavBlob = audioBufferToWav({
      numberOfChannels: 2,
      length: 2,
      sampleRate: 44_100,
      getChannelData: (channel) => (channel === 0 ? left : right),
    })

    const bytes = await wavBlob.arrayBuffer()
    const view = new DataView(bytes)

    expect(view.getUint16(22, true)).toBe(2)
    expect(view.getUint32(28, true)).toBe(44_100 * 4)
    expect(view.getUint16(32, true)).toBe(4)
    expect(view.getInt16(44, true)).toBe(Math.trunc(0.5 * 0x7fff))
    expect(view.getInt16(46, true)).toBe(Math.trunc(-0.5 * 0x8000))
    expect(view.getInt16(48, true)).toBe(Math.trunc(-0.5 * 0x8000))
    expect(view.getInt16(50, true)).toBe(Math.trunc(0.5 * 0x7fff))
  })

  it('pads missing samples with silence when second channel data is shorter than buffer length', async () => {
    const left = new Float32Array([0.5, -0.5, 0.25])
    const right = new Float32Array([0.25])
    const wavBlob = audioBufferToWav({
      numberOfChannels: 2,
      length: 3,
      sampleRate: 16_000,
      getChannelData: (channel) => (channel === 0 ? left : right),
    })

    const bytes = await wavBlob.arrayBuffer()
    const view = new DataView(bytes)

    expect(wavBlob.size).toBe(44 + 3 * 2 * 2)
    expect(view.getInt16(44, true)).toBe(Math.trunc(0.5 * 0x7fff))
    expect(view.getInt16(46, true)).toBe(Math.trunc(0.25 * 0x7fff))
    expect(view.getInt16(48, true)).toBe(Math.trunc(-0.5 * 0x8000))
    expect(view.getInt16(50, true)).toBe(0)
    expect(view.getInt16(52, true)).toBe(Math.trunc(0.25 * 0x7fff))
    expect(view.getInt16(54, true)).toBe(0)
  })
})

describe('convertRecordingToWav', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('converts a recording blob into memo-suara.wav and closes AudioContext', async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined)
    const decodeAudioDataMock = vi.fn().mockResolvedValue({
      numberOfChannels: 1,
      length: 2,
      sampleRate: 16_000,
      getChannelData: () => new Float32Array([0.25, -0.25]),
    })

    class MockAudioContext {
      decodeAudioData = decodeAudioDataMock
      close = closeMock
    }

    vi.stubGlobal('AudioContext', MockAudioContext)

    const result = await convertRecordingToWav(new Blob(['webm'], { type: 'audio/webm' }))

    expect(result).toBeInstanceOf(File)
    expect(result.name).toBe('memo-suara.wav')
    expect(result.type).toBe('audio/wav')
    expect(result.size).toBe(48)
    expect(closeMock).toHaveBeenCalledTimes(1)
  })

  it('closes AudioContext even if decoding fails', async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined)
    const decodeAudioDataMock = vi.fn().mockRejectedValue(new Error('Decode failed'))

    class FailingAudioContext {
      decodeAudioData = decodeAudioDataMock
      close = closeMock
    }

    vi.stubGlobal('AudioContext', FailingAudioContext)

    await expect(
      convertRecordingToWav(new Blob(['broken'], { type: 'audio/webm' })),
    ).rejects.toThrow('Decode failed')
    expect(closeMock).toHaveBeenCalledTimes(1)
  })

  it('rejects converted WAV larger than 25MB and still closes AudioContext', async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined)
    const sampleCount = MAX_AUDIO_BYTES / 2 + 1
    const largeChannel = new Float32Array(sampleCount)
    const decodeAudioDataMock = vi.fn().mockResolvedValue({
      numberOfChannels: 1,
      length: sampleCount,
      sampleRate: 16_000,
      getChannelData: () => largeChannel,
    })

    class LargeAudioContext {
      decodeAudioData = decodeAudioDataMock
      close = closeMock
    }

    vi.stubGlobal('AudioContext', LargeAudioContext)

    await expect(convertRecordingToWav(new Blob(['long'], { type: 'audio/webm' }))).rejects.toThrow(
      '25 MB',
    )
    expect(closeMock).toHaveBeenCalledTimes(1)
  })

  it('enforces a custom maxAudioMb limit on converted WAV', async () => {
    const closeMock = vi.fn().mockResolvedValue(undefined)
    const sampleCount = (4 * 1024 * 1024) / 2 + 1
    const largeChannel = new Float32Array(sampleCount)
    const decodeAudioDataMock = vi.fn().mockResolvedValue({
      numberOfChannels: 1,
      length: sampleCount,
      sampleRate: 16_000,
      getChannelData: () => largeChannel,
    })

    class CustomLimitAudioContext {
      decodeAudioData = decodeAudioDataMock
      close = closeMock
    }

    vi.stubGlobal('AudioContext', CustomLimitAudioContext)

    await expect(
      convertRecordingToWav(new Blob(['long'], { type: 'audio/webm' }), 4),
    ).rejects.toThrow(
      'Rekaman melebihi batas 4 MB setelah dikonversi ke WAV. Rekam memo yang lebih singkat.',
    )
    expect(closeMock).toHaveBeenCalledTimes(1)
  })
})
