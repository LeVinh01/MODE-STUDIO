import type { PaginationMeta } from './common'

export interface ProductCategory {
  id: string
  name: string
  slug: string
  description?: string
  imageUrl?: string | null
  sortOrder?: number
  productsCount?: number
  children?: ProductCategory[]
}

export interface ProductBrand {
  id: string
  name: string
  slug: string
}

export interface ProductColor {
  id: string
  name: string
  hexCode?: string
}

export interface ProductImage {
  id: string
  url: string
  altText?: string
  isMain?: boolean
  sortOrder?: number
  colorId?: number | null
}

export interface ProductVariant {
  id: string
  productId: string
  sku: string
  color: string
  colorHex?: string
  colorId?: number
  size: string
  sizeId?: number
  sizeSortOrder?: number
  price: number
  originalPrice?: number
  stock: number
  isActive?: boolean
  images?: string[]
}

export interface Product {
  id: string
  name: string
  slug: string
  description: string
  category: ProductCategory
  brand?: ProductBrand | null
  basePrice: number
  compareAtPrice?: number | null
  variants?: ProductVariant[]
  isPublished?: boolean
  isFeatured?: boolean
  inStock?: boolean
  publishedAt?: string | null
  featuredImage?: string
  mainImage?: {
    id?: string
    url: string
    altText?: string
    colorId?: number | null
  } | null
  images?: ProductImage[]
  availableColors?: ProductColor[]
  colors?: Array<{ name: string; hex?: string | null; imageUrl?: string | null }>
  material?: string | null
  gender?: 'women' | 'men' | 'unisex' | null
  isNew?: boolean
  isOutOfStock?: boolean
  createdAt?: string
  updatedAt?: string
}

export interface PaginatedProducts {
  items: Product[]
  meta: PaginationMeta
}

export interface ProductSuggestion {
  id: number | string
  name: string
  slug: string
  thumbnail: string | null
  price: number
}

