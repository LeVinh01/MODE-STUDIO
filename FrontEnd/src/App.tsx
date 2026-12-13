import { useEffect, useRef } from 'react'
import { RouterProvider } from 'react-router-dom'
import axios from 'axios'
import router from '@/routes'
import { useAppDispatch } from '@/store/hooks'
import { resetAuth, setInitialized, setUser } from '@/store/slices/authSlice'
import { authService } from '@/services/api/authService'
import { useCartSync } from '@/hooks/useCartSync'
import { useGuestCartMerge } from '@/hooks/useGuestCartMerge'
import { useRecentlyViewedMerge } from '@/hooks/useRecentlyViewedMerge'

export function App() {
  const dispatch = useAppDispatch()
  const authSyncControllerRef = useRef<AbortController | null>(null)
  const lastSyncedTokenRef = useRef<string | null>(null)

  // Tự động đồng bộ giỏ hàng với máy chủ và giữa các tab
  useCartSync()

  // Tự động gộp giỏ hàng khách vào tài khoản sau đăng nhập
  useGuestCartMerge()

  // Tự động gộp lịch sử sản phẩm đã xem của khách vào tài khoản sau đăng nhập
  useRecentlyViewedMerge()

  useEffect(() => {
    const controller = new AbortController()
    authSyncControllerRef.current = controller
    const { signal } = controller

    const syncUserWithToken = async (
      requestToken: string,
      syncSignal: AbortSignal,
      markInitialized: boolean,
    ) => {
      try {
        const user = await authService.getCurrentUser(syncSignal)
        if (
          syncSignal.aborted ||
          localStorage.getItem('mode_studio_token') !== requestToken
        ) {
          return
        }
        dispatch(setUser(user))
        if (markInitialized) {
          dispatch(setInitialized(true))
        }
      } catch (err: unknown) {
        // Request bị hủy (kể cả do React StrictMode hoặc đổi phiên) phải bị bỏ qua hoàn toàn
        if (syncSignal.aborted || axios.isCancel(err)) {
          return
        }

        // Chỉ khi lỗi thật từ server mới xử lý
        const status = (err as { response?: { status?: number } })?.response
          ?.status
        if (status === 401 || status === 403) {
          if (localStorage.getItem('mode_studio_token') === requestToken) {
            localStorage.removeItem('mode_studio_token')
          }
          if (lastSyncedTokenRef.current === requestToken) {
            lastSyncedTokenRef.current = null
          }
          dispatch(resetAuth())
        }
        if (markInitialized) {
          dispatch(setInitialized(true))
        }
      }
    }

    const initAuth = async () => {
      const token = localStorage.getItem('mode_studio_token')
      if (!token) {
        lastSyncedTokenRef.current = null
        dispatch(setInitialized(true))
        return
      }

      lastSyncedTokenRef.current = token
      await syncUserWithToken(token, signal, true)
    }

    void initAuth()

    // Listener cho sự kiện reset phiên đăng nhập duy nhất một nơi
    const handleUnauthorized = () => {
      lastSyncedTokenRef.current = null
      dispatch(resetAuth())
    }

    // Đồng bộ đăng nhập / đăng xuất / đổi tài khoản từ tab khác
    const handleStorage = (e: StorageEvent) => {
      if (e.key !== 'mode_studio_token') return

      if (!e.newValue) {
        if (authSyncControllerRef.current) {
          authSyncControllerRef.current.abort()
          authSyncControllerRef.current = null
        }
        lastSyncedTokenRef.current = null
        dispatch(resetAuth())
        return
      }

      if (e.newValue === lastSyncedTokenRef.current) {
        return
      }

      if (authSyncControllerRef.current) {
        authSyncControllerRef.current.abort()
      }
      const nextController = new AbortController()
      authSyncControllerRef.current = nextController
      lastSyncedTokenRef.current = e.newValue
      void syncUserWithToken(e.newValue, nextController.signal, false)
    }

    window.addEventListener('auth:unauthorized', handleUnauthorized)
    window.addEventListener('storage', handleStorage)

    return () => {
      controller.abort()
      if (authSyncControllerRef.current) {
        authSyncControllerRef.current.abort()
        authSyncControllerRef.current = null
      }
      window.removeEventListener('auth:unauthorized', handleUnauthorized)
      window.removeEventListener('storage', handleStorage)
    }
  }, [dispatch])

  return <RouterProvider router={router} />
}

export default App
