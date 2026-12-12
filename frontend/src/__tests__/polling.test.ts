import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { pollJob } from '../lib/polling'
import { ApiClientError, getJob } from '../services/projectApi'
import type { JobStatusResponse } from '../types'

vi.mock('../services/projectApi', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/projectApi')>()
  return { ...actual, getJob: vi.fn() }
})

const getJobMock = vi.mocked(getJob)

function makeStatus(overrides: Partial<JobStatusResponse> = {}): JobStatusResponse {
  return {
    job_id: 'job-1',
    project_id: 'project-1',
    status: 'RUNNING',
    step: 'GENERATING_SECTIONS',
    progress: 50,
    error_code: null,
    message: null,
    result_available: false,
    ...overrides,
  }
}

describe('pollJob', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-12-12T10:00:00Z'))
    getJobMock.mockReset()
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  it('stops after a terminal COMPLETED status', async () => {
    getJobMock.mockResolvedValueOnce(makeStatus()).mockResolvedValueOnce(
      makeStatus({
        status: 'COMPLETED',
        step: 'COMPLETED',
        progress: 100,
        result_available: true,
      }),
    )
    const onUpdate = vi.fn()

    const promise = pollJob('job-1', onUpdate, undefined, { intervalMs: 1_000 })

    await vi.advanceTimersByTimeAsync(0)
    expect(getJobMock).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1_000)
    const result = await promise

    expect(result.status).toBe('COMPLETED')
    expect(getJobMock).toHaveBeenCalledTimes(2)
    expect(onUpdate).toHaveBeenCalledTimes(2)
  })

  it('stops after a terminal FAILED status', async () => {
    getJobMock.mockResolvedValueOnce(
      makeStatus({
        status: 'FAILED',
        step: 'FAILED',
        progress: 0,
        error_code: 'INTERNAL_SERVER_ERROR',
        message: 'Gagal.',
      }),
    )
    const onUpdate = vi.fn()

    const result = await pollJob('job-1', onUpdate, undefined, { intervalMs: 1_000 })

    expect(result.status).toBe('FAILED')
    expect(result.error_code).toBe('INTERNAL_SERVER_ERROR')
    expect(getJobMock).toHaveBeenCalledTimes(1)
    expect(onUpdate).toHaveBeenCalledWith(expect.objectContaining({ status: 'FAILED' }))
  })

  it('polls again after exactly one interval when the previous read succeeds', async () => {
    const callTimes: number[] = []
    const startedAt = Date.now()
    getJobMock
      .mockImplementationOnce(async () => {
        callTimes.push(Date.now() - startedAt)
        return makeStatus()
      })
      .mockImplementationOnce(async () => {
        callTimes.push(Date.now() - startedAt)
        return makeStatus({
          status: 'COMPLETED',
          step: 'COMPLETED',
          progress: 100,
          result_available: true,
        })
      })

    const promise = pollJob('job-1', vi.fn())

    await vi.advanceTimersByTimeAsync(1_499)
    expect(callTimes).toEqual([0])

    await vi.advanceTimersByTimeAsync(1)
    const result = await promise

    expect(result.status).toBe('COMPLETED')
    expect(callTimes).toEqual([0, 1_500])
  })

  it('propagates onUpdate errors without retrying', async () => {
    getJobMock.mockResolvedValue(
      makeStatus({ status: 'COMPLETED', step: 'COMPLETED', progress: 100, result_available: true }),
    )
    const callbackError = new Error('Callback gagal.')
    const onUpdate = vi.fn(() => {
      throw callbackError
    })

    const promise = pollJob('job-1', onUpdate, undefined, { intervalMs: 100, maxAttempts: 2 })
    promise.catch(() => {})

    await vi.advanceTimersByTimeAsync(1_000)

    await expect(promise).rejects.toBe(callbackError)
    expect(getJobMock).toHaveBeenCalledTimes(1)
  })

  it('backs off exponentially between errors and caps the delay', async () => {
    const callTimes: number[] = []
    const startedAt = Date.now()
    getJobMock.mockImplementation(async () => {
      callTimes.push(Date.now() - startedAt)
      throw new ApiClientError('Backend tidak tersedia.', 0)
    })

    const promise = pollJob('job-1', vi.fn(), undefined, {
      intervalMs: 1_000,
      maxBackoffMs: 3_000,
      maxAttempts: 4,
    })
    promise.catch(() => {})

    await vi.advanceTimersByTimeAsync(10_000)

    await expect(promise).rejects.toThrow('Polling job berhenti setelah 4 percobaan.')
    expect(callTimes).toEqual([0, 1_000, 3_000, 6_000])
  })

  it('stops after the max attempts limit', async () => {
    getJobMock.mockRejectedValue(new ApiClientError('Backend tidak tersedia.', 503))

    const promise = pollJob('job-1', vi.fn(), undefined, {
      intervalMs: 100,
      maxBackoffMs: 200,
      maxAttempts: 3,
    })
    promise.catch(() => {})

    await vi.advanceTimersByTimeAsync(1_000)

    await expect(promise).rejects.toThrow('Polling job berhenti setelah 3 percobaan.')
    expect(getJobMock).toHaveBeenCalledTimes(3)
  })

  it('stops retrying on an unauthorized response', async () => {
    getJobMock.mockRejectedValue(new ApiClientError('Sesi tidak valid.', 401, 'UNAUTHORIZED'))

    const promise = pollJob('job-1', vi.fn(), undefined, { intervalMs: 100 })
    promise.catch(() => {})

    await vi.advanceTimersByTimeAsync(5_000)

    await expect(promise).rejects.toMatchObject({ status: 401 })
    expect(getJobMock).toHaveBeenCalledTimes(1)
  })

  it('rejects with an AbortError when the signal aborts during the wait', async () => {
    getJobMock.mockResolvedValue(makeStatus())
    const controller = new AbortController()

    const promise = pollJob('job-1', vi.fn(), controller.signal, { intervalMs: 5_000 })
    promise.catch(() => {})

    await vi.advanceTimersByTimeAsync(0)
    controller.abort()

    await expect(promise).rejects.toMatchObject({ name: 'AbortError' })
    expect(getJobMock).toHaveBeenCalledTimes(1)
  })

  it('does not request status when the signal is already aborted', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(pollJob('job-1', vi.fn(), controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    })
    expect(getJobMock).not.toHaveBeenCalled()
  })
})
