import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProductImage } from '@/types/product'
import { ProductGallery } from './ProductGallery'

vi.mock('@/hooks', () => ({
  useMediaQuery: () => true,
}))

vi.mock('@/components/storefront/ImageLightbox', () => ({
  ImageLightbox: () => null,
}))

describe('ProductGallery (BUG B)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  const images: ProductImage[] = [
    {
      id: '1',
      url: 'https://example.com/red-secondary.jpg',
      altText: 'Red Secondary',
      isMain: false,
      sortOrder: 0,
      colorId: 1,
    },
    {
      id: '2',
      url: 'https://example.com/red-main.jpg',
      altText: 'Red Main',
      isMain: true,
      sortOrder: 5,
      colorId: 1,
    },
    {
      id: '3',
      url: 'https://example.com/blue-first.jpg',
      altText: 'Blue First',
      isMain: false,
      sortOrder: 1,
      colorId: 2,
    },
  ]

  const coverImage = {
    id: '2',
    url: 'https://example.com/red-main.jpg',
    altText: 'Red Main',
    colorId: 1,
  }

  it('renders only selected color images with isMain first and updates without stale images on color switch', () => {
    const { rerender } = render(
      <ProductGallery
        images={images}
        selectedColorId={1}
        coverImage={coverImage}
        productName="Áo Blazer"
      />,
    )

    let renderedImgs = screen.getAllByRole('img')
    expect(renderedImgs).toHaveLength(2)
    expect(renderedImgs[0]).toHaveAttribute('src', 'https://example.com/red-main.jpg')
    expect(renderedImgs[1]).toHaveAttribute('src', 'https://example.com/red-secondary.jpg')

    // Switch to color 2 -> only color 2 images shown, no stale color 1 images
    rerender(
      <ProductGallery
        images={images}
        selectedColorId={2}
        coverImage={coverImage}
        productName="Áo Blazer"
      />,
    )

    renderedImgs = screen.getAllByRole('img')
    expect(renderedImgs).toHaveLength(1)
    expect(renderedImgs[0]).toHaveAttribute('src', 'https://example.com/blue-first.jpg')
  })

  it('falls back only to designated product cover when selected color has no images', () => {
    render(
      <ProductGallery
        images={images}
        selectedColorId={99}
        coverImage={coverImage}
        productName="Áo Blazer"
      />,
    )

    const renderedImgs = screen.getAllByRole('img')
    expect(renderedImgs).toHaveLength(1)
    expect(renderedImgs[0]).toHaveAttribute('src', 'https://example.com/red-main.jpg')
  })
})
