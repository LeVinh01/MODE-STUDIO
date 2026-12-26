/**
 * Types cho dữ liệu thô từ Backend API (snake_case)
 */

export interface ApiPaginationMeta {
  current_page: number
  from: number | null
  last_page: number
  links?: Array<{ url: string | null; label: string; active: boolean; page?: number | null }>
  path: string
  per_page: number
  to: number | null
  total: number
}

export interface ApiPaginationLinks {
  first: string | null
  last: string | null
  prev: string | null
  next: string | null
}

export interface ApiPaginatedResponse<T> {
  data: T[]
  links: ApiPaginationLinks
  meta: ApiPaginationMeta
}

export interface ApiSingleResponse<T> {
  data: T
}

export interface ApiCategoryItem {
  id: number
  name: string
  slug: string
  description: string | null
  image_url: string | null
  sort_order: number
  products_count?: number
  children?: ApiCategoryItem[]
}

export interface ApiProductListItem {
  id: number
  name: string
  slug: string
  base_price: number
  compare_at_price: number | null
  is_featured: boolean
  in_stock: boolean
  published_at: string | null
  category: {
    id: number
    name: string
    slug: string
  }
  brand: {
    id: number
    name: string
    slug: string
  } | null
  main_image: {
    url: string
    alt_text: string | null
  } | null
  available_colors: Array<{
    id: number
    name: string
    hex_code: string | null
  }>
  colors?: Array<{
    name: string
    hex: string | null
    image_url: string | null
  }>
}

export interface ApiProductVariantItem {
  id: number
  sku: string
  stock_quantity: number
  is_active: boolean
  color: {
    id: number
    name: string
    hex_code: string | null
  }
  size: {
    id: number
    name: string
    sort_order: number
  }
}

export interface ApiProductImageItem {
  id: number
  url: string
  alt_text: string | null
  is_main: boolean
  sort_order: number
  color_id: number | null
}

export interface ApiProductDetailItem {
  id: number
  name: string
  slug: string
  description: string | null
  material: string | null
  gender: 'women' | 'men' | 'unisex' | null
  base_price: number
  compare_at_price: number | null
  is_featured: boolean
  in_stock: boolean
  published_at: string | null
  category: {
    id: number
    name: string
    slug: string
  }
  brand: {
    id: number
    name: string
    slug: string
  } | null
  main_image?: {
    id?: number
    url: string
    alt_text: string | null
    color_id?: number | null
  } | null
  images: ApiProductImageItem[]
  variants: ApiProductVariantItem[]
}

/**
 * Tham số query gọi từ Frontend (chuẩn camelCase)
 */
export interface ProductQueryFilter {
  category?: string
  brand?: string
  color?: string | number[]
  size?: string | number[]
  minPrice?: number
  maxPrice?: number
  gender?: 'women' | 'men' | 'unisex'
  search?: string
  featured?: boolean
  sort?: 'newest' | 'price_asc' | 'price_desc' | 'best_selling'
  perPage?: number
  page?: number
}

/**
 * Types cho API Giỏ hàng (Cart)
 */
export interface ApiCartItemVariant {
  id: number
  sku?: string | null
  color?: {
    id: number
    name: string
    hex_code: string | null
  } | null
  size?: {
    id: number
    name: string
  } | null
  stock_quantity: number
  is_active: boolean
  image?: {
    url: string
    alt_text: string | null
  } | null
}

export interface ApiCartItemProduct {
  id: number
  name: string
  slug: string
  status: string
  main_image: {
    url: string
    alt_text: string | null
  } | null
}

export interface ApiCartItem {
  id: number | null
  variant: ApiCartItemVariant
  product?: ApiCartItemProduct | null
  unit_price: number
  quantity: number
  line_total: number
  is_purchasable: boolean
  unpurchasable_reason: string | null
}

export interface ApiCartResponse {
  items: ApiCartItem[]
  subtotal: number
  total_quantity: number
  items_count: number
  has_unpurchasable_items: boolean
}

export interface ApiCartQuoteResponse extends ApiCartResponse {
  missing_variant_ids?: number[]
}

export interface ApiCartMergeResponse {
  message: string
  already_merged: boolean
  cart: ApiCartResponse
  skipped: Array<{ variant_id: number; reason: string }>
  adjusted: Array<{ variant_id: number; requested: number; final: number; reason: string }>
}

export interface ApiCartItemActionResponse {
  message?: string
  item: ApiCartItem
}

export interface ApiCartStockErrorResponse {
  message: string
  errors?: {
    quantity?: string[]
    variant_id?: string[]
    cart?: string[]
    [key: string]: string[] | undefined
  }
  available_stock?: number
}

export interface ApiOrderItem {
  id: number
  product_id: number
  variant_id: number
  product_name: string
  sku: string
  color_name: string
  size_name: string
  image_url: string | null
  unit_price: number
  quantity: number
  line_total: number
}

export interface ApiPaymentDetails {
  provider: string
  txn_ref: string
  status: string
  bank_code: string | null
  provider_transaction_no: string | null
  paid_at: string | null
}

export interface ApiOrder {
  order_code: string
  status: string
  payment_method: string
  payment_status: string
  recipient_name: string
  recipient_phone: string
  shipping_address: string
  carrier?: string | null
  tracking_code?: string | null
  note: string | null
  subtotal: number
  shipping_fee: number
  discount_amount: number
  total_amount: number
  cancel_reason?: string | null
  cancelled_at?: string | null
  paid_at?: string | null
  refund_requested_at?: string | null
  refunded_at?: string | null
  refund_note?: string | null
  created_at: string
  payment_details?: ApiPaymentDetails | null
  items?: ApiOrderItem[]
}

export interface ApiVnPayCreateUrlResponse {
  payment_url: string
  txn_ref: string
}

export interface ApiVnPayVerifyResponse {
  status:
    | 'success'
    | 'failed'
    | 'invalid_signature'
    | 'invalid_tmn_code'
    | 'not_found'
    | 'amount_mismatch'
    | 'success_abnormal'
    | string
  order_code?: string
  message: string
  amount?: number
  bank_code?: string | null
  provider_transaction_no?: string | null
  response_code?: string
}

export interface ApiOrderStoreResponse {
  message: string
  order: ApiOrder
}

export interface ApiOrderShowResponse {
  order: ApiOrder
}

export interface ApiOrderCancelPayload {
  reason?: string | null
}

export interface ApiOrderCancelResponse {
  message: string
  order: ApiOrder
}

export interface ApiOrderIndexParams {
  status?: string
  page?: number
  per_page?: number
}

export interface ApiInsufficientStockItem {
  variant_id: number
  product_name: string
  requested_quantity: number
  available_stock: number
}

export interface ApiOrderStoreErrorResponse {
  message: string
  errors?: Record<string, string[]>
  insufficient_items?: ApiInsufficientStockItem[]
}
