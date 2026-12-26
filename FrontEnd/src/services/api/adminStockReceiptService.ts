import apiClient from './client'
import { mapApiAdminStockReceiptToAdminStockReceipt } from './stockReceiptMappers'
import type {
  AdminStockReceipt,
  AdminStockReceiptCreatePayload,
  AdminStockReceiptCsvPreviewResult,
  AdminStockReceiptListParams,
  AdminStockReceiptListResponse,
  ApiAdminStockReceipt,
  ApiAdminStockReceiptCsvPreviewResponse,
} from '@/types/adminStockReceipt'
import type { ApiPaginatedResponse, ApiSingleResponse } from '@/types/api'

export const adminStockReceiptService = {
  /**
   * Lấy danh sách phiếu nhập kho (phân trang)
   * GET /api/admin/stock/receipts
   */
  async getStockReceipts(
    params?: AdminStockReceiptListParams,
    signal?: AbortSignal,
  ): Promise<AdminStockReceiptListResponse> {
    const cleanParams: Record<string, number> = {}

    if (params) {
      if (typeof params.page === 'number' && params.page >= 1) {
        cleanParams.page = params.page
      }
      if (typeof params.per_page === 'number' && params.per_page >= 1) {
        cleanParams.per_page = params.per_page
      }
    }

    const response = await apiClient.get<
      ApiPaginatedResponse<ApiAdminStockReceipt>
    >('/admin/stock/receipts', {
      params: cleanParams,
      signal,
    })

    const rawData = response.data.data || []
    return {
      receipts: rawData.map(mapApiAdminStockReceiptToAdminStockReceipt),
      meta: response.data.meta,
    }
  },

  /**
   * Lấy chi tiết một phiếu nhập kho theo ID
   * GET /api/admin/stock/receipts/{receiptId}
   */
  async getStockReceiptDetail(
    receiptId: number,
    signal?: AbortSignal,
  ): Promise<AdminStockReceipt> {
    const response = await apiClient.get<
      ApiSingleResponse<ApiAdminStockReceipt>
    >(`/admin/stock/receipts/${receiptId}`, { signal })

    return mapApiAdminStockReceiptToAdminStockReceipt(response.data.data)
  },

  /**
   * Tạo phiếu nhập kho mới (chỉ admin)
   * POST /api/admin/stock/receipts
   * Chỉ gửi đúng 3 trường variant_id, quantity, unit_cost trong mỗi dòng items.
   */
  async createStockReceipt(
    payload: AdminStockReceiptCreatePayload,
  ): Promise<AdminStockReceipt> {
    const cleanPayload: AdminStockReceiptCreatePayload = {
      supplier_name: payload.supplier_name.trim(),
      note: payload.note && payload.note.trim() ? payload.note.trim() : null,
      items: payload.items.map((item) => ({
        variant_id: item.variant_id,
        quantity: item.quantity,
        unit_cost: item.unit_cost,
      })),
    }

    if (payload.idempotency_key && payload.idempotency_key.trim()) {
      cleanPayload.idempotency_key = payload.idempotency_key.trim()
    }

    const response = await apiClient.post<
      ApiSingleResponse<ApiAdminStockReceipt>
    >('/admin/stock/receipts', cleanPayload)

    return mapApiAdminStockReceiptToAdminStockReceipt(response.data.data)
  },

  /**
   * Xem trước và kiểm tra file CSV nhập kho (chỉ đọc, không ghi DB)
   * POST /api/admin/stock/receipts/csv/preview
   */
  async previewStockReceiptCsv(
    file: File,
    signal?: AbortSignal,
  ): Promise<AdminStockReceiptCsvPreviewResult> {
    const formData = new FormData()
    formData.append('file', file)

    const response = await apiClient.post<ApiAdminStockReceiptCsvPreviewResponse>(
      '/admin/stock/receipts/csv/preview',
      formData,
      {
        headers: {
          'Content-Type': 'multipart/form-data',
        },
        signal,
      },
    )

    const raw = response.data.data
    return {
      validItems: (raw.valid_items || []).map((item) => ({
        row: item.row,
        variantId: item.variant_id,
        productName: item.product_name,
        sku: item.sku,
        colorName: item.color_name,
        sizeName: item.size_name,
        stockQuantity: item.stock_quantity,
        quantity: item.quantity,
        unitCost: item.unit_cost,
        lineTotal: item.line_total,
      })),
      errors: raw.errors || [],
      summary: {
        totalRows: raw.summary?.total_rows ?? 0,
        validRows: raw.summary?.valid_rows ?? 0,
        errorRows: raw.summary?.error_rows ?? 0,
        totalQuantity: raw.summary?.total_quantity ?? 0,
        totalAmount: raw.summary?.total_amount ?? 0,
      },
    }
  },

  /**
   * Tạo phiếu nhập kho từ file CSV (chỉ admin)
   * POST /api/admin/stock/receipts/csv/import
   */
  async importStockReceiptCsv(params: {
    file: File
    supplierName: string
    note?: string | null
    idempotencyKey?: string | null
  }): Promise<AdminStockReceipt> {
    const formData = new FormData()
    formData.append('file', params.file)
    formData.append('supplier_name', params.supplierName.trim())
    if (params.note && params.note.trim()) {
      formData.append('note', params.note.trim())
    }
    if (params.idempotencyKey && params.idempotencyKey.trim()) {
      formData.append('idempotency_key', params.idempotencyKey.trim())
    }

    const response = await apiClient.post<
      ApiSingleResponse<ApiAdminStockReceipt>
    >('/admin/stock/receipts/csv/import', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    })

    return mapApiAdminStockReceiptToAdminStockReceipt(response.data.data)
  },
}

export default adminStockReceiptService
