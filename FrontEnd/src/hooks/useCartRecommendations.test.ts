import { renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useCartRecommendations } from './useCartRecommendations'
import { productService } from '@/services/api/productService'
import type { CartItem } from '@/types/cart'
import { clearRecentlyViewed, recordRecentlyViewed } from '@/utils/recentlyViewedStorage'
import { setShopContext } from '@/utils/shopContextStorage'

vi.mock('@/services/api/productService', () => ({
  productService: {
    getRecommendations: vi.fn().mockResolvedValue([]),
    getBestSellers: vi.fn().mockResolvedValue([]),
    getProductsByIds: vi.fn().mockResolvedValue([]),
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

  it('passes shopContext to getBestSellers, fetches local recently viewed via byIds, and updates on cart change', async () => {
    setShopContext('men')
    recordRecentlyViewed(42, '2026-12-13T10:00:00.000Z')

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

  it('uses localStorage via byIds even when user is authenticated', async () => {
    localStorage.setItem('mode_studio_token', 'tok-xyz')
    recordRecentlyViewed(77, '2026-12-13T10:00:00.000Z')

    renderHook(() => useCartRecommendations([]))

    await waitFor(() => {
      expect(productService.getProductsByIds).toHaveBeenCalledWith([77], 8, expect.any(AbortSignal))
    })
  })
})
