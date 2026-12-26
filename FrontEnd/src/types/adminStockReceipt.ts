import type { ApiPaginationMeta } from '@/types/api'

/**
 * Types cho DTO Backend trả về (snake_case)
 */
export interface ApiAdminStockReceiptCreator {
  id: number
  full_name: string
  email: string
  role: string
}

export interface ApiAdminStockReceiptItem {
  id: number
  variant_id: number
  product_name: string
  sku: string
  color_name: string
  size_name: string
  quantity: number
  unit_cost: number
  line_total: number
}

export interface ApiAdminStockReceipt {
  id: number
  receipt_code: string
  supplier_name: string
  note: string | null
  creator?: ApiAdminStockReceiptCreator | null
  items_count?: number
  items?: ApiAdminStockReceiptItem[]
  created_at: string | null
}

/**
 * Types cho Frontend Domain (camelCase)
 */
export interface AdminStockReceiptCreator {
  id: number
  fullName: string
  email: string
  role: string
}

export interface AdminStockReceiptItem {
  id: number
  variantId: number
  productName: string
  sku: string
  colorName: string
  sizeName: string
  quantity: number
  unitCost: number
  lineTotal: number
}

export interface AdminStockReceipt {
  id: number
  receiptCode: string
  supplierName: string
  note: string | null
  creator: AdminStockReceiptCreator | null
  itemsCount: number
  items: AdminStockReceiptItem[]
  totalQuantity: number
  totalAmount: number
  createdAt: string | null
}

/**
 * Params lọc danh sách phiếu nhập kho
 */
export interface AdminStockReceiptListParams {
  page?: number
  per_page?: number
}

export interface AdminStockReceiptListResponse {
  receipts: AdminStockReceipt[]
  meta: ApiPaginationMeta
}

/**
 * Payload tạo phiếu nhập kho gửi lên Backend (snake_case)
 * Lưu ý: items.* ở Backend chỉ cho phép đúng 3 key: variant_id, quantity, unit_cost
 */
export interface AdminStockReceiptItemPayload {
  variant_id: number
  quantity: number
  unit_cost: number
}

export interface AdminStockReceiptCreatePayload {
  supplier_name: string
  note: string | null
  idempotency_key?: string | null
  items: AdminStockReceiptItemPayload[]
}

/**
 * Types cho chức năng nhập phiếu kho bằng CSV
 */
export interface ApiAdminStockReceiptCsvPreviewItem {
  row: number
  variant_id: number
  product_name: string
  sku: string
  color_name: string
  size_name: string
  stock_quantity: number
  quantity: number
  unit_cost: number
  line_total: number
}

export interface AdminStockReceiptCsvError {
  row: number
  sku: string | null
  field: string
  message: string
}

export interface ApiAdminStockReceiptCsvSummary {
  total_rows: number
  valid_rows: number
  error_rows: number
  total_quantity: number
  total_amount: number
}

export interface ApiAdminStockReceiptCsvPreviewResponse {
  data: {
    valid_items: ApiAdminStockReceiptCsvPreviewItem[]
    errors: AdminStockReceiptCsvError[]
    summary: ApiAdminStockReceiptCsvSummary
  }
}

export interface AdminStockReceiptCsvPreviewItem {
  row: number
  variantId: number
  productName: string
  sku: string
  colorName: string
  sizeName: string
  stockQuantity: number
  quantity: number
  unitCost: number
  lineTotal: number
}

export interface AdminStockReceiptCsvSummary {
  totalRows: number
  validRows: number
  errorRows: number
  totalQuantity: number
  totalAmount: number
}

export interface AdminStockReceiptCsvPreviewResult {
  validItems: AdminStockReceiptCsvPreviewItem[]
  errors: AdminStockReceiptCsvError[]
  summary: AdminStockReceiptCsvSummary
}
