export interface RecentlyViewedEntry {
  productId: number
  viewedAt: string
}

export interface RecentlyViewedStorageV2 {
  version: 2
  guest: RecentlyViewedEntry[]
  pendingByUser: Record<string, RecentlyViewedEntry[]>
}

export const RECENTLY_VIEWED_STORAGE_KEY = 'mode_studio_recently_viewed'
export const STORAGE_LOCK_NAME = 'mode_studio_recently_viewed_storage_lock'
export const MAX_RECENTLY_VIEWED_ITEMS = 20

let inTabStorageQueue: Promise<unknown> = Promise.resolve()

export function hasWebLocksSupport(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    typeof navigator.locks?.request === 'function'
  )
}

export async function withRecentlyViewedStorageLock<T>(
  task: () => T | Promise<T>,
): Promise<T> {
  if (hasWebLocksSupport()) {
    return navigator.locks.request(STORAGE_LOCK_NAME, async () => await task())
  }

  const run = inTabStorageQueue.then(() => task())
  inTabStorageQueue = run.catch(() => {})
  return run
}

function isValidEntry(item: unknown): item is RecentlyViewedEntry {
  if (!item || typeof item !== 'object') return false
  const rec = item as Record<string, unknown>
  return (
    typeof rec.productId === 'number' &&
    Number.isInteger(rec.productId) &&
    rec.productId > 0 &&
    typeof rec.viewedAt === 'string' &&
    !Number.isNaN(Date.parse(rec.viewedAt))
  )
}

function normalizeEntries(items: unknown): RecentlyViewedEntry[] {
  if (!Array.isArray(items)) return []

  const deduped = new Map<number, RecentlyViewedEntry>()
  for (const rawItem of items) {
    if (!isValidEntry(rawItem)) continue
    const prev = deduped.get(rawItem.productId)
    if (
      !prev ||
      Date.parse(rawItem.viewedAt) > Date.parse(prev.viewedAt)
    ) {
      deduped.set(rawItem.productId, rawItem)
    }
  }

  return Array.from(deduped.values())
    .sort((a, b) => Date.parse(b.viewedAt) - Date.parse(a.viewedAt))
    .slice(0, MAX_RECENTLY_VIEWED_ITEMS)
}

function readStorageState(): RecentlyViewedStorageV2 {
  try {
    const raw = localStorage.getItem(RECENTLY_VIEWED_STORAGE_KEY)
    if (!raw) {
      return { version: 2, guest: [], pendingByUser: {} }
    }

    const parsed: unknown = JSON.parse(raw)

    // Lazy migration from legacy array format
    if (Array.isArray(parsed)) {
      return {
        version: 2,
        guest: normalizeEntries(parsed),
        pendingByUser: {},
      }
    }

    if (parsed && typeof parsed === 'object') {
      const rec = parsed as Record<string, unknown>
      const guest = normalizeEntries(rec.guest)
      const pendingByUser: Record<string, RecentlyViewedEntry[]> = {}

      if (rec.pendingByUser && typeof rec.pendingByUser === 'object') {
        for (const [uid, list] of Object.entries(
          rec.pendingByUser as Record<string, unknown>,
        )) {
          const normalized = normalizeEntries(list)
          if (normalized.length > 0) {
            pendingByUser[uid] = normalized
          }
        }
      }

      return { version: 2, guest, pendingByUser }
    }

    return { version: 2, guest: [], pendingByUser: {} }
  } catch {
    return { version: 2, guest: [], pendingByUser: {} }
  }
}

function writeStorageState(state: RecentlyViewedStorageV2): void {
  try {
    const hasPending = Object.keys(state.pendingByUser).length > 0
    if (state.guest.length === 0 && !hasPending) {
      localStorage.removeItem(RECENTLY_VIEWED_STORAGE_KEY)
      return
    }
    localStorage.setItem(RECENTLY_VIEWED_STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Bỏ qua lỗi quota/privacy mode
  }
}

function filterOutSnapshot(
  current: RecentlyViewedEntry[],
  snapshot: RecentlyViewedEntry[],
): RecentlyViewedEntry[] {
  if (!snapshot || snapshot.length === 0) {
    return current
  }

  const snapshotMap = new Map<number, number>()
  for (const item of snapshot) {
    const ts = Date.parse(item.viewedAt)
    if (!Number.isNaN(ts)) {
      const prev = snapshotMap.get(item.productId)
      if (prev === undefined || ts > prev) {
        snapshotMap.set(item.productId, ts)
      }
    }
  }

  return current.filter((item) => {
    const snapTs = snapshotMap.get(item.productId)
    if (snapTs === undefined) {
      return true // Item mới được xem sau lúc chụp snapshot -> giữ lại
    }
    const curTs = Date.parse(item.viewedAt)
    return !Number.isNaN(curTs) && curTs > snapTs
  })
}

export function getRecentlyViewed(): RecentlyViewedEntry[] {
  return readStorageState().guest
}

export function getPendingRecentlyViewed(
  userId: string,
): RecentlyViewedEntry[] {
  if (!userId) return []
  return readStorageState().pendingByUser[userId] ?? []
}

export function recordRecentlyViewed(
  productId: number,
  viewedAt: string = new Date().toISOString(),
): RecentlyViewedEntry[] {
  if (!Number.isInteger(productId) || productId <= 0) {
    return getRecentlyViewed()
  }

  const normalizedTs = Number.isNaN(Date.parse(viewedAt))
    ? new Date().toISOString()
    : viewedAt

  const state = readStorageState()
  const existing = state.guest.filter((it) => it.productId !== productId)
  const nextGuest: RecentlyViewedEntry[] = [
    { productId, viewedAt: normalizedTs },
    ...existing,
  ].slice(0, MAX_RECENTLY_VIEWED_ITEMS)

  writeStorageState({
    version: 2,
    guest: nextGuest,
    pendingByUser: state.pendingByUser,
  })
  return nextGuest
}

export async function recordRecentlyViewedLocked(
  productId: number,
  viewedAt: string = new Date().toISOString(),
): Promise<RecentlyViewedEntry[]> {
  try {
    return await withRecentlyViewedStorageLock(() =>
      recordRecentlyViewed(productId, viewedAt),
    )
  } catch {
    return getRecentlyViewed()
  }
}

/**
 * Snapshot-diff safe clear (synchronous, preserves pendingByUser):
 * Chỉ xóa các item thuộc snapshot đã merge thành công VÀ chưa bị cập nhật
 * kể từ thời điểm capture snapshot (viewedAt <= snapshotItem.viewedAt).
 */
export function removeMergedSnapshot(
  snapshot: RecentlyViewedEntry[],
): RecentlyViewedEntry[] {
  const state = readStorageState()
  if (!snapshot || snapshot.length === 0) {
    return state.guest
  }

  const remaining = filterOutSnapshot(state.guest, snapshot)
  writeStorageState({
    version: 2,
    guest: remaining,
    pendingByUser: state.pendingByUser,
  })
  return remaining
}

/**
 * Atomic single-write claim:
 * Di chuyển toàn bộ guest history vào pendingByUser[userId] trong 1 lần ghi localStorage.
 * Fail-closed khi trình duyệt không hỗ trợ navigator.locks.
 */
export async function claimRecentlyViewedForUserLocked(
  userId: string,
): Promise<RecentlyViewedEntry[]> {
  if (!userId || !hasWebLocksSupport()) {
    return []
  }

  return withRecentlyViewedStorageLock(() => {
    const state = readStorageState()
    const existingPending = state.pendingByUser[userId] ?? []

    if (state.guest.length === 0) {
      return existingPending
    }

    const mergedPending = normalizeEntries([
      ...state.guest,
      ...existingPending,
    ])
    const nextPendingByUser: Record<string, RecentlyViewedEntry[]> = {
      ...state.pendingByUser,
      [userId]: mergedPending,
    }

    writeStorageState({
      version: 2,
      guest: [],
      pendingByUser: nextPendingByUser,
    })

    return mergedPending
  })
}

export async function clearPendingRecentlyViewedLocked(
  userId: string,
  snapshot: RecentlyViewedEntry[],
): Promise<RecentlyViewedEntry[]> {
  if (!userId || !hasWebLocksSupport()) {
    return []
  }

  return withRecentlyViewedStorageLock(() => {
    const state = readStorageState()
    const currentPending = state.pendingByUser[userId] ?? []
    if (currentPending.length === 0) {
      return []
    }

    const remaining = filterOutSnapshot(currentPending, snapshot)
    const nextPendingByUser = { ...state.pendingByUser }

    if (remaining.length === 0) {
      delete nextPendingByUser[userId]
    } else {
      nextPendingByUser[userId] = remaining
    }

    writeStorageState({
      version: 2,
      guest: state.guest,
      pendingByUser: nextPendingByUser,
    })

    return remaining
  })
}

export function clearRecentlyViewed(): void {
  const state = readStorageState()
  writeStorageState({
    version: 2,
    guest: [],
    pendingByUser: state.pendingByUser,
  })
}
