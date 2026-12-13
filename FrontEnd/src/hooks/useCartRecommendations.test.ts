import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCartRecommendations } from './useCartRecommendations'
import { productService } from '@/services/api/productService'
import { recentlyViewedService } from '@/services/api/recentlyViewedService'
import { useAppSelector } from '@/store/hooks'
import type { CartItem } from '@/types/cart'
import { clearRecentlyViewed, recordRecentlyViewed } from '@/utils/recentlyViewedStorage'
import { setShopContext } from '@/utils/shopContextStorage'

vi.mock('@/store/hooks', () => ({
  useAppSelector: vi.fn(),
}))

vi.mock('@/services/api/productService', () => ({
  productService: {
    getRecommendations: vi.fn().mockResolvedValue([]),
    getBestSellers: vi.fn().mockResolvedValue([]),
    getProductsByIds: vi.fn().mockResolvedValue([]),
  },
}))

vi.mock('@/services/api/recentlyViewedService', () => ({
  recentlyViewedService: {
    getRecentlyViewed: vi.fn().mockResolvedValue([]),
  },
}))

const makeCartItem = (productId: string): CartItem => ({
  id: `ci-${productId}`,
  variantId: `v-${productId}`,
  variant: { id: `v-${productId}`, stockQuantity: 5, isActive: true },
  product: { id: productId, name: 'Test', slug: 'test', status: 'active' },
  unitPrice: 500000,
  quantity: 1,
  lineTotal: 500000,
  isPurchasable: true,
})

describe('useCartRecommendations', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    sessionStorage.clear()
    clearRecentlyViewed()
  })

  it('passes shopContext to getBestSellers, fetches guest recently viewed via byIds, and updates on cart change', async () => {
    setShopContext('men')
    recordRecentlyViewed(42, '2026-12-13T10:00:00.000Z')
    vi.mocked(useAppSelector).mockImplementation((sel) =>
      sel.name === 'selectIsAuthInitialized' ? true : null,
    )

    const { rerender } = renderHook(
      ({ items }: { items: CartItem[] }) => useCartRecommendations(items),
      { initialProps: { items: [] as CartItem[] } },
    )

    await waitFor(() => {
      expect(productService.getBestSellers).toHaveBeenCalledWith('men', 8, expect.any(AbortSignal))
      expect(productService.getProductsByIds).toHaveBeenCalledWith([42], 8, expect.any(AbortSignal))
    })
    expect(productService.getRecommendations).not.toHaveBeenCalled()

    // Adding an item to cart triggers getRecommendations
    rerender({ items: [makeCartItem('101')] })

    await waitFor(() => {
      expect(productService.getRecommendations).toHaveBeenCalledWith([101], 8, expect.any(AbortSignal))
    })
  })

  it('fetches authenticated recently viewed from /recently-viewed when logged in', async () => {
    localStorage.setItem('mode_studio_token', 'tok-xyz')
    vi.mocked(useAppSelector).mockImplementation((sel) =>
      sel.name === 'selectIsAuthInitialized'
        ? true
        : { id: '7', email: 'u@x.com', fullName: 'User', role: 'customer' },
    )

    renderHook(() => useCartRecommendations([]))

    await waitFor(() => {
      expect(recentlyViewedService.getRecentlyViewed).toHaveBeenCalledWith(8, expect.any(AbortSignal))
    })
    expect(productService.getProductsByIds).not.toHaveBeenCalled()
  })
})
