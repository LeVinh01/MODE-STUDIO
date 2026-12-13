import { useEffect, useRef } from 'react'
import { useAppSelector } from '@/store/hooks'
import {
  selectCurrentUser,
  selectIsAuthInitialized,
} from '@/store/slices/authSlice'
import { recentlyViewedService } from '@/services/api/recentlyViewedService'
import {
  RECENTLY_VIEWED_STORAGE_KEY,
  claimRecentlyViewedForUserLocked,
  clearPendingRecentlyViewedLocked,
  getPendingRecentlyViewed,
  getRecentlyViewed,
  hasWebLocksSupport,
} from '@/utils/recentlyViewedStorage'

export const RECENTLY_VIEWED_MERGED_EVENT = 'recently-viewed:merged'
const MERGE_LOCK_NAME = 'mode_studio_recently_viewed_merge_lock'
const MAX_DRAIN_PASSES = 5
const DEFERRED_RETRY_DELAY_MS = 1000

/**
 * Gộp lịch sử Recently Viewed của Guest (localStorage V2) vào tài khoản sau đăng nhập.
 * - Fail-closed khi trình duyệt không hỗ trợ navigator.locks.
 * - Atomic claim vào pendingByUser[userId] trước khi gọi API để cô lập giữa các tài khoản.
 * - Chỉ xóa pendingByUser[userId] sau HTTP 200 và xác nhận chưa abort/đổi phiên.
 * - Bounded drain loop + deferred retry nếu có item mới phát sinh liên tục.
 */
export function useRecentlyViewedMerge(): void {
  const user = useAppSelector(selectCurrentUser)
  const isAuthInitialized = useAppSelector(selectIsAuthInitialized)
  const isMergingRef = useRef(false)
  const pendingMergeRef = useRef(false)
  const mergeRunIdRef = useRef(0)
  const abortControllerRef = useRef<AbortController | null>(null)
  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    if (!isAuthInitialized || !user) return

    const token = localStorage.getItem('mode_studio_token')
    if (!token) return

    // Fail-closed khi trình duyệt không hỗ trợ Web Locks API
    if (!hasWebLocksSupport()) return

    const userId = String(user.id)

    const triggerMerge = async () => {
      if (isMergingRef.current) {
        pendingMergeRef.current = true
        return
      }

      if (
        getRecentlyViewed().length === 0 &&
        getPendingRecentlyViewed(userId).length === 0
      ) {
        return
      }

      const myRunId = mergeRunIdRef.current
      const expectedToken = token
      const controller = new AbortController()
      abortControllerRef.current = controller
      isMergingRef.current = true
      pendingMergeRef.current = false

      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }

      let hitDrainCap = false

      try {
        await navigator.locks.request(MERGE_LOCK_NAME, async () => {
          for (let pass = 0; pass < MAX_DRAIN_PASSES; pass++) {
            if (
              controller.signal.aborted ||
              localStorage.getItem('mode_studio_token') !== expectedToken
            ) {
              return
            }

            const snapshot = await claimRecentlyViewedForUserLocked(userId)
            if (snapshot.length === 0) {
              return
            }

            await recentlyViewedService.mergeRecentlyViewed(
              snapshot,
              8,
              controller.signal,
            )

            if (
              controller.signal.aborted ||
              localStorage.getItem('mode_studio_token') !== expectedToken
            ) {
              return
            }

            const remainingPending = await clearPendingRecentlyViewedLocked(
              userId,
              snapshot,
            )

            window.dispatchEvent(new CustomEvent(RECENTLY_VIEWED_MERGED_EVENT))

            const hasMore =
              getRecentlyViewed().length > 0 ||
              remainingPending.length > 0 ||
              pendingMergeRef.current

            if (!hasMore) {
              return
            }

            pendingMergeRef.current = false
            if (pass === MAX_DRAIN_PASSES - 1) {
              hitDrainCap = true
            }
          }
        })

        if (
          hitDrainCap &&
          !controller.signal.aborted &&
          localStorage.getItem('mode_studio_token') === expectedToken &&
          (getRecentlyViewed().length > 0 ||
            getPendingRecentlyViewed(userId).length > 0)
        ) {
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null
            void triggerMerge()
          }, DEFERRED_RETRY_DELAY_MS)
        }
      } catch {
        // Giữ nguyên dữ liệu trong pendingByUser[userId] / guest nếu đồng bộ thất bại hoặc bị hủy
        pendingMergeRef.current = false
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null
        }
        if (myRunId === mergeRunIdRef.current) {
          isMergingRef.current = false
        }
      }
    }

    void triggerMerge()

    const handleStorage = (e: StorageEvent) => {
      if (
        (e.key === RECENTLY_VIEWED_STORAGE_KEY && e.newValue) ||
        (e.key === 'mode_studio_token' && e.newValue)
      ) {
        void triggerMerge()
      }
    }

    window.addEventListener('storage', handleStorage)
    return () => {
      mergeRunIdRef.current += 1
      isMergingRef.current = false
      pendingMergeRef.current = false
      if (abortControllerRef.current) {
        abortControllerRef.current.abort()
        abortControllerRef.current = null
      }
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current)
        retryTimerRef.current = null
      }
      window.removeEventListener('storage', handleStorage)
    }
  }, [user, isAuthInitialized])
}
