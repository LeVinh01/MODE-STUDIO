import { render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CategoryIconGrid } from './CategoryIconGrid'
import { categoryService } from '@/services/api/categoryService'
import { productService } from '@/services/api/productService'

vi.mock('@/services/api/categoryService', () => ({
  categoryService: {
    getCategories: vi.fn(),
  },
}))

vi.mock('@/services/api/productService', () => ({
  productService: {
    getProducts: vi.fn(),
  },
}))

const mockConfig = {
  type: 'category_grid' as const,
  title: 'Tìm theo danh mục',
  ctaLabel: 'Xem tất cả',
  ctaHref: '/products',
}

describe('CategoryIconGrid (BUG A)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('displays category imageUrl when uploaded and neutral placeholder when missing, never calling productService for image fallback', async () => {
    vi.mocked(categoryService.getCategories).mockResolvedValue([
      {
        id: '1',
        name: 'Thời Trang Nữ',
        slug: 'women',
        children: [
          {
            id: '11',
            name: 'Đầm & Váy',
            slug: 'dresses',
            imageUrl: 'http://localhost/storage/categories/dresses.webp',
            productsCount: 5,
          },
          {
            id: '12',
            name: 'Áo Len Nữ',
            slug: 'women-sweaters',
            imageUrl: null,
            productsCount: 3,
          },
          {
            id: '13',
            name: 'Danh mục rỗng',
            slug: 'empty-cat',
            imageUrl: 'http://localhost/storage/categories/empty.webp',
            productsCount: 0,
          },
        ],
      },
      {
        id: '2',
        name: 'Thời Trang Nam',
        slug: 'men',
        children: [
          {
            id: '21',
            name: 'Áo Khoác Nam',
            slug: 'men-jackets',
            imageUrl: 'http://localhost/storage/categories/men-jackets.webp',
            productsCount: 4,
          },
        ],
      },
    ])

    render(
      <MemoryRouter>
        <CategoryIconGrid config={mockConfig} gender="women" />
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('Đầm & Váy')).toBeInTheDocument()
    })

    // Category with uploaded image uses its own imageUrl
    const dressesImg = screen.getByRole('img', { name: 'Đầm & Váy' })
    expect(dressesImg).toHaveAttribute(
      'src',
      'http://localhost/storage/categories/dresses.webp',
    )

    // Category without imageUrl uses neutral initialFallback ('Á'), NOT a product image
    expect(screen.getByText('Áo Len Nữ')).toBeInTheDocument()
    expect(screen.getByText('Á')).toBeInTheDocument()
    expect(screen.queryByRole('img', { name: 'Áo Len Nữ' })).not.toBeInTheDocument()

    // Empty category (productsCount === 0) and men category are filtered out
    expect(screen.queryByText('Danh mục rỗng')).not.toBeInTheDocument()
    expect(screen.queryByText('Áo Khoác Nam')).not.toBeInTheDocument()

    // Never fetches products as a category image fallback
    expect(productService.getProducts).not.toHaveBeenCalled()
  })
})
