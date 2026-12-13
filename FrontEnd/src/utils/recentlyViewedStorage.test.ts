import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_RECENTLY_VIEWED_ITEMS,
  RECENTLY_VIEWED_STORAGE_KEY,
  claimRecentlyViewedForUserLocked,
  clearPendingRecentlyViewedLocked,
  clearRecentlyViewed,
  getPendingRecentlyViewed,
  getRecentlyViewed,
  recordRecentlyViewed,
  recordRecentlyViewedLocked,
  removeMergedSnapshot,
} from './recentlyViewedStorage'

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

describe('recentlyViewedStorage', () => {
  const originalLocks = Object.getOwnPropertyDescriptor(navigator, 'locks')

  beforeEach(() => {
    localStorage.clear()
    installWebLocksMutex()
  })

  afterEach(() => {
    if (originalLocks) {
      Object.defineProperty(navigator, 'locks', originalLocks)
    } else {
      Object.defineProperty(navigator, 'locks', {
        configurable: true,
        value: undefined,
      })
    }
    vi.restoreAllMocks()
  })

  it('deduplicates, updates timestamp, sorts newest first, and caps at 20 items', () => {
    for (let i = 1; i <= 22; i++) {
      const ts = new Date(Date.UTC(2026, 11, 1, 10, i, 0)).toISOString()
      recordRecentlyViewed(i, ts)
    }

    let list = getRecentlyViewed()
    expect(list).toHaveLength(MAX_RECENTLY_VIEWED_ITEMS)
    expect(list[0].productId).toBe(22)
    expect(list[19].productId).toBe(3)

    const newerTs = new Date(Date.UTC(2026, 11, 1, 12, 0, 0)).toISOString()
    recordRecentlyViewed(5, newerTs)

    list = getRecentlyViewed()
    expect(list).toHaveLength(20)
    expect(list[0]).toEqual({ productId: 5, viewedAt: newerTs })
    expect(list.filter((it) => it.productId === 5)).toHaveLength(1)
  })

  it('removeMergedSnapshot removes only unchanged snapshot items and preserves newer views', () => {
    const t1 = '2026-12-13T10:00:00.000Z'
    const t2 = '2026-12-13T10:01:00.000Z'
    const t3 = '2026-12-13T10:02:00.000Z'

    recordRecentlyViewed(1, t1)
    recordRecentlyViewed(2, t2)

    const snapshot = getRecentlyViewed()

    recordRecentlyViewed(3, t3)
    recordRecentlyViewed(1, t3)

    const remaining = removeMergedSnapshot(snapshot)

    expect(remaining.map((it) => it.productId)).toEqual([1, 3])
  })

  it('treats equal millisecond timestamps as unchanged in removeMergedSnapshot', () => {
    const t1 = '2026-12-13T10:00:00.123Z'
    const t1Plus1Ms = '2026-12-13T10:00:00.124Z'

    recordRecentlyViewed(1, t1)
    const snapshot = getRecentlyViewed()

    expect(removeMergedSnapshot(snapshot)).toEqual([])

    recordRecentlyViewed(1, t1Plus1Ms)
    expect(removeMergedSnapshot(snapshot).map((it) => it.productId)).toEqual([1])
  })

  it('lazily migrates legacy array format to V2 without data loss', async () => {
    localStorage.setItem(
      RECENTLY_VIEWED_STORAGE_KEY,
      JSON.stringify([
        { productId: 10, viewedAt: '2026-12-13T10:00:00.000Z' },
        { productId: 20, viewedAt: '2026-12-13T10:01:00.000Z' },
      ]),
    )

    expect(getRecentlyViewed().map((it) => it.productId)).toEqual([20, 10])

    const claimed = await claimRecentlyViewedForUserLocked('1')
    expect(claimed.map((it) => it.productId)).toEqual([20, 10])
    expect(getRecentlyViewed()).toEqual([])
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([
      20, 10,
    ])
  })

  it('claims guest snapshot into pendingByUser[userId] in a single localStorage.setItem call', async () => {
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    recordRecentlyViewed(2, '2026-12-13T10:01:00.000Z')

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    const claimed = await claimRecentlyViewedForUserLocked('1')

    expect(setItemSpy).toHaveBeenCalledTimes(1)
    expect(claimed.map((it) => it.productId)).toEqual([2, 1])
    expect(getRecentlyViewed()).toEqual([])
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([2, 1])
  })

  it('prevents two concurrent account claims from assigning the same snapshot to two accounts', async () => {
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    recordRecentlyViewed(2, '2026-12-13T10:01:00.000Z')

    const [claimA, claimB] = await Promise.all([
      claimRecentlyViewedForUserLocked('1'),
      claimRecentlyViewedForUserLocked('2'),
    ])

    expect(claimA.map((it) => it.productId)).toEqual([2, 1])
    expect(claimB).toEqual([])
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([2, 1])
    expect(getPendingRecentlyViewed('2')).toEqual([])
  })

  it('clearRecentlyViewed clears only guest items and preserves pendingByUser', async () => {
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    await claimRecentlyViewedForUserLocked('1')

    recordRecentlyViewed(2, '2026-12-13T10:05:00.000Z')
    clearRecentlyViewed()

    expect(getRecentlyViewed()).toEqual([])
    expect(getPendingRecentlyViewed('1').map((it) => it.productId)).toEqual([1])
  })

  it('serializes concurrent recordRecentlyViewedLocked and clearPendingRecentlyViewedLocked under Web Locks', async () => {
    recordRecentlyViewed(1, '2026-12-13T10:00:00.000Z')
    const claimed = await claimRecentlyViewedForUserLocked('1')

    await Promise.all([
      clearPendingRecentlyViewedLocked('1', claimed),
      recordRecentlyViewedLocked(99, '2026-12-13T10:05:00.000Z'),
    ])

    expect(getPendingRecentlyViewed('1')).toEqual([])
    expect(getRecentlyViewed().map((it) => it.productId)).toEqual([99])
  })

  it('handles navigator.locks rejection safely in recordRecentlyViewedLocked without unhandled rejection', async () => {
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: vi.fn().mockRejectedValue(new Error('Lock denied')),
      },
    })

    await expect(
      recordRecentlyViewedLocked(42, '2026-12-13T10:00:00.000Z'),
    ).resolves.toEqual([])
  })
})
