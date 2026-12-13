import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it, vi } from 'vitest'
import type { Product } from '@/types/product'
import { ProductCarouselSection } from './ProductCarouselSection'

const makeProduct = (overrides: Partial<Product> = {}): Product => ({
  id: '1',
  name: 'Áo Sơ Mi Lụa',
  slug: 'ao-so-mi-lua',
  description: '',
  category: { id: '1', name: 'Áo', slug: 'women-blouses' },
  basePrice: 890000,
  inStock: true,
  mainImage: { url: 'https://example.com/shirt.jpg', altText: 'Áo Sơ Mi Lụa' },
  colors: [],
  ...overrides,
})

describe('ProductCarouselSection', () => {
  it('hides completely when empty and not loading or errored', () => {
    const { container } = render(
      <MemoryRouter>
        <ProductCarouselSection title="Gợi Ý" products={[]} />
      </MemoryRouter>,
    )
    expect(container.firstChild).toBeNull()
  })

  it('renders loading skeletons and error retry state', () => {
    const onRetry = vi.fn()
    const { rerender } = render(
      <MemoryRouter>
        <ProductCarouselSection title="Gợi Ý" products={[]} isLoading />
      </MemoryRouter>,
    )
    expect(screen.getByText('Gợi Ý')).toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <ProductCarouselSection
          title="Gợi Ý"
          products={[]}
          error="Lỗi tải"
          onRetry={onRetry}
        />
      </MemoryRouter>,
    )
    expect(screen.getByRole('alert')).toHaveTextContent('Lỗi tải')
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }))
    expect(onRetry).toHaveBeenCalledTimes(1)
  })

  it('shows HẾT HÀNG badge for out-of-stock products and only shows BÁN CHẠY when badgeText is passed', () => {
    const { rerender } = render(
      <MemoryRouter>
        <ProductCarouselSection
          title="Đã Xem Gần Đây"
          products={[
            makeProduct({ id: '1', name: 'Món Còn Hàng', inStock: true }),
            makeProduct({ id: '2', name: 'Món Hết Hàng', inStock: false }),
          ]}
        />
      </MemoryRouter>,
    )

    expect(screen.getByText('HẾT HÀNG')).toBeInTheDocument()
    expect(screen.queryByText('BÁN CHẠY')).not.toBeInTheDocument()

    rerender(
      <MemoryRouter>
        <ProductCarouselSection
          title="Bán Chạy"
          badgeText="BÁN CHẠY"
          products={[makeProduct({ id: '1', name: 'Món Còn Hàng', inStock: true })]}
        />
      </MemoryRouter>,
    )
    expect(screen.getByText('BÁN CHẠY')).toBeInTheDocument()
  })
})
