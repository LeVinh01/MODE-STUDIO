import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRecentlyViewedMerge } from './useRecentlyViewedMerge'
import { recentlyViewedService } from '@/services/api/recentlyViewedService'
import {
  RECENTLY_VIEWED_STORAGE_KEY,
  type RecentlyViewedEntry,
  getPendingRecentlyViewed,
  getRecentlyViewed,
  recordRecentlyViewed,
  recordRecentlyViewedLocked,
} from '@/utils/recentlyViewedStorage'
import { useAppSelector } from '@/store/hooks'

vi.mock('@/store/hooks', () => ({
  useAppSelector: vi.fn(),
}))

vi.mock('@/services/api/recentlyViewedService', () => ({
  recentlyViewedService: {
    mergeRecentlyViewed: vi.fn(),
  },
}))

function installWebLocksMutex() {
  const queues = new Map<string, Promise<unknown>>()
  const request = vi.fn(
    async <T>(name: string, callback: () => Promise<T> | T): Promise<T> => {
      const prev = queues.get(name) ?? Promise.resolve()
      const current = prev.then(() => callback())
      queues.set(
        name,
        current.catch(() => {}),
      )
      return current
    },
  )
  Object.defineProperty(navigator, 'locks', {
    configurable: true,
    value: { request },
  })
  return request
}

describe('useRecentlyViewedMerge', () => {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')

  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    installWebLocksMutex()
  })

  afterEach(() => {
    vi.useRealTimers()
    if (originalLocks) {
      Object.defineProperty(navigator, 'locks', originalLocks)
    } else {
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: undefined,
      })
    }
  })

  function mockAuth(userId: string | null, initialized = true) {
    vi.mocked(useAppSelector).mockImplementation((selector) => {
      const fnName = selector.name
      if (fnName === 'selectIsAuthInitialized') return initialized
      return userId
        ? { id: userId, email: `u${userId}@b.com`, fullName: 'User', role: 'customer' }
        : null
    })
  }

  it('drains in-flight new product D and re-viewed product A across passes until empty', async () => {
    localStorage.setItem('mode_studio_token', 'tok-123')
    recordRecentlyViewed(10, '2026-12-13T10:00:00.000Z')
    mockAuth('1', true)

    vi.mocked(recentlyViewedService.mergeRecentlyViewed)
      .mockImplementationOnce(async () => {
        // Simulate Tab 1 viewing product 20 and re-viewing 10 while pass 1 is in-flight
        await recordRecentlyViewedLocked(20, '2026-12-13T10:05:00.000Z')
        await recordRecentlyViewedLocked(10, '2026-12-13T10:06:00.000Z')
        return []
      })
      .mockResolvedValueOnce([])

    renderHook(() => useRecentlyViewedMerge())

    await waitFor(() => {
      expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(2)
    })

    expect(
      vi.mocked(recentlyViewedService.mergeRecentlyViewed).mock.calls[0][0].map(
        (it) => it.productId,
      ),
    ).toEqual([10])
    expect(
      vi.mocked(recentlyViewedService.mergeRecentlyViewed).mock.calls[1][0].map(
        (it) => it.productId,
      ),
    ).toEqual([10, 20])
    expect(getRecentlyViewed()).toEqual([])
    expect(getPendingRecentlyViewed('1')).toEqual([])
  })

  it('preserves pendingByUser on API failure without infinite retries and retries on storage event', async () => {
    localStorage.setItem('mode_studio_token', 'tok-123')
    recordRecentlyViewed(10, '2026-12-13T10:00:00.000Z')
    mockAuth('1', true)

    vi.mocked(recentlyViewedService.mergeRecentlyViewed)
      .mockRejectedValueOnce(new Error('Network error'))
      .mockResolvedValueOnce([])

    renderHook(() => useRecentlyViewedMerge())

    await waitFor(() => {
      expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(1)
    })

    // Data preserved in pendingByUser['1'] on failure
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([10])

    window.dispatchEvent(
      new StorageEvent('storage', {
        key: RECENTLY_VIEWED_STORAGE_KEY,
        newValue: localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY),
      }),
    )

    await waitFor(() => {
      expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(2)
    })
    expect(getPendingRecentlyViewed('1')).toEqual([])
  })

  it('isolates unresolved snapshot on logout even if backend committed before abort, preventing Account 2 from claiming it', async () => {
    const backendDbByUser: Record<string, RecentlyViewedEntry[]> = {}

    localStorage.setItem('mode_studio_token', 'tok-1')
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    recordRecentlyViewed(2, '2026-12-13T10:01:00.000Z')
    mockAuth('1', true)

    vi.mocked(recentlyViewedService.mergeRecentlyViewed).mockImplementation(
      (items, _limit, signal) => {
        const activeToken = localStorage.getItem('mode_studio_token')
        if (activeToken === 'tok-1') {
          // Simulate backend DB commit before frontend receives response
          backendDbByUser['1'] = items
          return new Promise((_, reject) => {
            signal?.addEventListener('abort', () => {
              reject(new Error('Aborted'))
            })
          })
        }
        if (activeToken === 'tok-1-relogin') {
          backendDbByUser['1'] = items
          return Promise.resolve([])
        }
        backendDbByUser['2'] = items
        return Promise.resolve([])
      },
    )

    const { rerender } = renderHook(() => useRecentlyViewedMerge())

    await waitFor(() => {
      expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(1)
    })

    // Account 1 logs out while merge is in-flight
    localStorage.removeItem('mode_studio_token')
    mockAuth(null, true)
    rerender()

    // Account 2 logs in
    localStorage.setItem('mode_studio_token', 'tok-2')
    mockAuth('2', true)
    rerender()

    await act(async () => {
      await Promise.resolve()
    })

    // Account 2 must NOT receive Account 1's snapshot; Account 1's pending snapshot is preserved
    expect(backendDbByUser['2']).toBeUndefined()
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([2, 1])

    // Account 1 logs back in and reconciles idempotently
    localStorage.setItem('mode_studio_token', 'tok-1-relogin')
    mockAuth('1', true)
    rerender()

    await waitFor(() => {
      expect(getPendingRecentlyViewed('1')).toEqual([])
    })
    expect(backendDbByUser['1'].map((it) => it.productId)).toEqual([2, 1])
  })

  it('fails closed when navigator.locks is unavailable and preserves guest localStorage', async () => {
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: undefined,
    })

    localStorage.setItem('mode_studio_token', 'tok-123')
    recordRecentlyViewed(10, '2026-12-13T10:00:00.000Z')
    mockAuth('1', true)

    renderHook(() => useRecentlyViewedMerge())

    await act(async () => {
      await Promise.resolve()
    })

    expect(recentlyViewedService.mergeRecentlyViewed).not.toHaveBeenCalled()
    expect(getRecentlyViewed().map((it) => it.productId)).toEqual([10])
    expect(getPendingRecentlyViewed('1')).toEqual([])
  })

  it('schedules a deferred retry when MAX_DRAIN_PASSES is reached and cleans up timer on unmount', async () => {
    vi.useFakeTimers()
    localStorage.setItem('mode_studio_token', 'tok-123')
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    mockAuth('1', true)

    let injected = 1
    vi.mocked(recentlyViewedService.mergeRecentlyViewed).mockImplementation(
      async () => {
        injected += 1
        if (injected <= 6) {
          recordRecentlyViewed(injected, `2026-12-13T10:0${injected}:00.000Z`)
        }
        return []
      },
    )

    const { unmount } = renderHook(() => useRecentlyViewedMerge())

    // Flush 5 drain passes
    for (let i = 0; i < 20; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }

    expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(5)

    // Advance deferred 1000ms timer to drain pass 6
    await act(async () => {
      vi.advanceTimersByTime(1000)
      await Promise.resolve()
    })

    for (let i = 0; i < 10; i++) {
      await act(async () => {
        await Promise.resolve()
      })
    }

    expect(recentlyViewedService.mergeRecentlyViewed).toHaveBeenCalledTimes(6)
    expect(getRecentlyViewed()).toEqual([])
    expect(getPendingRecentlyViewed('1')).toEqual([])

    unmount()
  })
})
