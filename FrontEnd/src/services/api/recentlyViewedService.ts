import { apiClient } from './client'
import type { ApiProductListItem, ApiSingleResponse } from '@/types/api'
import type { Product } from '@/types/product'
import type { RecentlyViewedEntry } from '@/utils/recentlyViewedStorage'
import { mapProductListItemToProduct } from './mappers'

export const recentlyViewedService = {
  async getRecentlyViewed(
    limit = 8,
    signal?: AbortSignal,
  ): Promise<Product[]> {
    const response = await apiClient.get<ApiSingleResponse<ApiProductListItem[]>>(
      '/recently-viewed',
      {
        params: { limit },
        signal,
      },
    )

    return response.data.data.map(mapProductListItemToProduct)
  },

  async recordView(productId: number): Promise<void> {
    await apiClient.post('/recently-viewed', {
      product_id: productId,
    })
  },

  async mergeRecentlyViewed(
    items: RecentlyViewedEntry[],
    limit = 8,
    signal?: AbortSignal,
  ): Promise<Product[]> {
    const response = await apiClient.post<ApiSingleResponse<ApiProductListItem[]>>(
      '/recently-viewed/merge',
      {
        items: items.map((it) => ({
          product_id: it.productId,
          viewed_at: it.viewedAt,
        })),
        limit,
      },
      { signal },
    )

    return response.data.data.map(mapProductListItemToProduct)
  },
}
