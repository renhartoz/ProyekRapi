import { ApiClientError, getJob } from '../services/projectApi'
import type { JobStatusResponse } from '../types'

export interface PollJobOptions {
  intervalMs?: number
  maxBackoffMs?: number
  maxAttempts?: number
}

const DEFAULT_INTERVAL_MS = 1_500
const DEFAULT_MAX_BACKOFF_MS = 15_000
const DEFAULT_MAX_ATTEMPTS = 200

function abortError(): Error {
  const error = new Error('Polling job dibatalkan.')
  error.name = 'AbortError'
  return error
}

function pollingExhausted(attempts: number): Error {
  return new Error(
    `Polling job berhenti setelah ${attempts} percobaan. Periksa koneksi lalu coba lagi.`,
  )
}

function isAbortError(error: unknown): boolean {
  return error instanceof Error && error.name === 'AbortError'
}

function isRetryable(error: unknown): boolean {
  if (!(error instanceof ApiClientError)) return true
  if (error.status === 0) return true
  if (error.status === 429) return true
  return error.status >= 500
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw abortError()
}

function nextDelay(intervalMs: number, maxBackoffMs: number, consecutiveErrors: number): number {
  if (consecutiveErrors === 0) return intervalMs
  return Math.min(intervalMs * 2 ** (consecutiveErrors - 1), maxBackoffMs)
}

function waitFor(delayMs: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(abortError())
      return
    }

    const onAbort = () => {
      globalThis.clearTimeout(timer)
      reject(abortError())
    }
    const timer = globalThis.setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, delayMs)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

export async function pollJob(
  jobId: string,
  onUpdate: (status: JobStatusResponse) => void,
  signal?: AbortSignal,
  options: PollJobOptions = {},
): Promise<JobStatusResponse> {
  const intervalMs = Math.max(1, options.intervalMs ?? DEFAULT_INTERVAL_MS)
  const maxBackoffMs = Math.max(intervalMs, options.maxBackoffMs ?? DEFAULT_MAX_BACKOFF_MS)
  const maxAttempts = Math.max(1, options.maxAttempts ?? DEFAULT_MAX_ATTEMPTS)

  let attempts = 0
  let consecutiveErrors = 0

  while (true) {
    throwIfAborted(signal)
    attempts += 1

    let status: JobStatusResponse
    try {
      status = await getJob(jobId)
    } catch (error) {
      if (signal?.aborted || isAbortError(error)) throw abortError()
      if (!isRetryable(error)) throw error
      consecutiveErrors += 1
      if (attempts >= maxAttempts) throw pollingExhausted(attempts)
      await waitFor(nextDelay(intervalMs, maxBackoffMs, consecutiveErrors), signal)
      continue
    }

    throwIfAborted(signal)
    consecutiveErrors = 0
    onUpdate(status)
    if (status.status === 'COMPLETED' || status.status === 'FAILED') return status

    if (attempts >= maxAttempts) throw pollingExhausted(attempts)
    await waitFor(nextDelay(intervalMs, maxBackoffMs, consecutiveErrors), signal)
  }
}
