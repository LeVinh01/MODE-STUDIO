import { describe, expect, it } from 'vitest'
import type { ProductImage } from '@/types/product'
import {
  getColorGalleryImages,
  getProductCoverImage,
  sortProductImages,
} from './productImages'

describe('productImages helpers', () => {
  it('sortProductImages orders by isMain DESC, sortOrder ASC, id ASC', () => {
    const images: ProductImage[] = [
      { id: '10', url: '/10.jpg', isMain: false, sortOrder: 1, colorId: 1 },
      { id: '2', url: '/2.jpg', isMain: false, sortOrder: 1, colorId: 1 },
      { id: '5', url: '/5.jpg', isMain: false, sortOrder: 0, colorId: 1 },
      { id: '8', url: '/8.jpg', isMain: true, sortOrder: 9, colorId: 1 },
    ]

    const sorted = sortProductImages(images)
    expect(sorted.map((i) => i.id)).toEqual(['8', '5', '2', '10'])
  })

  it('getProductCoverImage prefers explicitCover, otherwise colorId == null then isMain/sortOrder/id', () => {
    const images: ProductImage[] = [
      { id: '1', url: '/color1.jpg', isMain: true, sortOrder: 0, colorId: 1 },
      { id: '2', url: '/general.jpg', isMain: false, sortOrder: 5, colorId: null },
    ]

    expect(getProductCoverImage(images)?.id).toBe('2')
    expect(
      getProductCoverImage(images, { id: '99', url: '/explicit.jpg', colorId: 2 })?.url,
    ).toBe('/explicit.jpg')
    expect(getProductCoverImage([])).toBeNull()
  })

  it('getColorGalleryImages returns only selected color images sorted deterministically', () => {
    const images: ProductImage[] = [
      { id: '1', url: '/red-2.jpg', isMain: false, sortOrder: 0, colorId: 1 },
      { id: '2', url: '/red-main.jpg', isMain: true, sortOrder: 5, colorId: 1 },
      { id: '3', url: '/blue-1.jpg', isMain: true, sortOrder: 0, colorId: 2 },
    ]

    const redGallery = getColorGalleryImages(images, 1)
    expect(redGallery.map((i) => i.id)).toEqual(['2', '1'])
    expect(redGallery.every((i) => i.colorId === 1)).toBe(true)
  })

  it('getColorGalleryImages falls back ONLY to designated product cover when color has no images', () => {
    const images: ProductImage[] = [
      { id: '1', url: '/red-1.jpg', isMain: true, sortOrder: 0, colorId: 1 },
      { id: '2', url: '/red-2.jpg', isMain: false, sortOrder: 1, colorId: 1 },
    ]
    const explicitCover = { id: '1', url: '/red-1.jpg', altText: 'Cover', colorId: 1 }

    // Color 3 has no images -> returns only the cover, never red-2.jpg
    const greenGallery = getColorGalleryImages(images, 3, explicitCover)
    expect(greenGallery).toHaveLength(1)
    expect(greenGallery[0].url).toBe('/red-1.jpg')
  })
})
