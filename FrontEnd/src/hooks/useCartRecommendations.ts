import { useCallback, useEffect, useMemo, useState } from 'react'
import axios from 'axios'
import { useAppSelector } from '@/store/hooks'
import {
  selectCurrentUser,
  selectIsAuthInitialized,
} from '@/store/slices/authSlice'
import { productService } from '@/services/api/productService'
import { recentlyViewedService } from '@/services/api/recentlyViewedService'
import { RECENTLY_VIEWED_MERGED_EVENT } from '@/hooks/useRecentlyViewedMerge'
import type { CartItem } from '@/types/cart'
import type { Product } from '@/types/product'
import {
  RECENTLY_VIEWED_STORAGE_KEY,
  getRecentlyViewed,
} from '@/utils/recentlyViewedStorage'
import { getShopContext } from '@/utils/shopContextStorage'

export interface RecommendationSectionState {
  products: Product[]
  isLoading: boolean
  error: string | null
  retry: () => void
}

export function useCartRecommendations(cartItems: CartItem[]): {
  recommended: RecommendationSectionState
  bestSellers: RecommendationSectionState
  recentlyViewed: RecommendationSectionState
} {
  const user = useAppSelector(selectCurrentUser)
  const isAuthInitialized = useAppSelector(selectIsAuthInitialized)

  const cartProductIds = useMemo(() => {
    const unique = new Set<number>()
    for (const item of cartItems) {
      const id = Number(item.product?.id)
      if (Number.isInteger(id) && id > 0) {
        unique.add(id)
      }
    }
    return Array.from(unique).sort((a, b) => a - b)
  }, [cartItems])

  const cartIdsKey = cartProductIds.join(',')

  // 1. Recommended Based on Your Cart
  const [recProducts, setRecProducts] = useState<Product[]>([])
  const [recLoading, setRecLoading] = useState(false)
  const [recError, setRecError] = useState<string | null>(null)
  const [recRetryCount, setRecRetryCount] = useState(0)

  useEffect(() => {
    if (!cartIdsKey) {
      return
    }

    const controller = new AbortController()
    const ids = cartIdsKey.split(',').map(Number)

    const load = async () => {
      setRecLoading(true)
      setRecError(null)
      try {
        const data = await productService.getRecommendations(
          ids,
          8,
          controller.signal,
        )
        if (!controller.signal.aborted) {
          setRecProducts(data)
        }
      } catch (err: unknown) {
        if (!controller.signal.aborted && !axios.isCancel(err)) {
          setRecError('Không thể tải gợi ý sản phẩm lúc này.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setRecLoading(false)
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [cartIdsKey, recRetryCount])

  // 2. Best Sellers (theo ngữ cảnh Shop Nam / Shop Nữ / Chung)
  const [bestProducts, setBestProducts] = useState<Product[]>([])
  const [bestLoading, setBestLoading] = useState(true)
  const [bestError, setBestError] = useState<string | null>(null)
  const [bestRetryCount, setBestRetryCount] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    const shopContext = getShopContext()

    const load = async () => {
      setBestLoading(true)
      setBestError(null)
      try {
        const data = await productService.getBestSellers(
          shopContext,
          8,
          controller.signal,
        )
        if (!controller.signal.aborted) {
          setBestProducts(data)
        }
      } catch (err: unknown) {
        if (!controller.signal.aborted && !axios.isCancel(err)) {
          setBestError('Không thể tải danh sách bán chạy lúc này.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setBestLoading(false)
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [bestRetryCount])

  // 3. Recently Viewed (User -> DB, Guest -> localStorage + /products/by-ids)
  const [recentProducts, setRecentProducts] = useState<Product[]>([])
  const [recentLoading, setRecentLoading] = useState(true)
  const [recentError, setRecentError] = useState<string | null>(null)
  const [recentRefreshCount, setRecentRefreshCount] = useState(0)

  useEffect(() => {
    const handleRefresh = () => setRecentRefreshCount((c) => c + 1)
    const handleStorage = (e: StorageEvent) => {
      if (e.key === RECENTLY_VIEWED_STORAGE_KEY) {
        handleRefresh()
      }
    }

    window.addEventListener(RECENTLY_VIEWED_MERGED_EVENT, handleRefresh)
    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener(RECENTLY_VIEWED_MERGED_EVENT, handleRefresh)
      window.removeEventListener('storage', handleStorage)
    }
  }, [])

  useEffect(() => {
    if (!isAuthInitialized) return

    const controller = new AbortController()
    const token = localStorage.getItem('mode_studio_token')
    const isAuthenticated = Boolean(user && token)

    const load = async () => {
      setRecentLoading(true)
      setRecentError(null)
      try {
        if (isAuthenticated) {
          const data = await recentlyViewedService.getRecentlyViewed(
            8,
            controller.signal,
          )
          if (!controller.signal.aborted) {
            setRecentProducts(data)
          }
        } else {
          const guestIds = getRecentlyViewed().map((it) => it.productId)
          if (guestIds.length === 0) {
            if (!controller.signal.aborted) {
              setRecentProducts([])
            }
          } else {
            const data = await productService.getProductsByIds(
              guestIds,
              8,
              controller.signal,
            )
            if (!controller.signal.aborted) {
              setRecentProducts(data)
            }
          }
        }
      } catch (err: unknown) {
        if (!controller.signal.aborted && !axios.isCancel(err)) {
          setRecentError('Không thể tải sản phẩm đã xem gần đây.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setRecentLoading(false)
        }
      }
    }

    void load()
    return () => controller.abort()
  }, [user, isAuthInitialized, recentRefreshCount])

  const retryRec = useCallback(() => setRecRetryCount((c) => c + 1), [])
  const retryBest = useCallback(() => setBestRetryCount((c) => c + 1), [])
  const retryRecent = useCallback(() => setRecentRefreshCount((c) => c + 1), [])

  return {
    recommended: {
      products: cartIdsKey ? recProducts : [],
      isLoading: cartIdsKey ? recLoading : false,
      error: cartIdsKey ? recError : null,
      retry: retryRec,
    },
    bestSellers: {
      products: bestProducts,
      isLoading: bestLoading,
      error: bestError,
      retry: retryBest,
    },
    recentlyViewed: {
      products: recentProducts,
      isLoading: recentLoading,
      error: recentError,
      retry: retryRecent,
    },
  }
}
