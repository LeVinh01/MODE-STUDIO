import { beforeEach, describe, expect, it, vi } from 'vitest'
import apiClient from './client'
import { mapApiAdminStockReceiptToAdminStockReceipt } from './stockReceiptMappers'
import { adminStockReceiptService } from './adminStockReceiptService'
import type { ApiAdminStockReceipt } from '@/types/adminStockReceipt'

vi.mock('./client', () => ({
  default: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

const mockApiReceipt: ApiAdminStockReceipt = {
  id: 12,
  receipt_code: 'PN-20261226-ABCD1234',
  supplier_name: 'Công ty May Mặc Minh Anh',
  note: 'Lô hàng tháng 12',
  creator: {
    id: 1,
    full_name: 'Admin User',
    email: 'admin@example.com',
    role: 'admin',
  },
  items_count: 2,
  items: [
    {
      id: 101,
      variant_id: 5,
      product_name: 'Áo sơ mi Linen',
      sku: 'ASM-TRG-M',
      color_name: 'Trắng',
      size_name: 'M',
      quantity: 10,
      unit_cost: 120000,
      line_total: 1200000,
    },
    {
      id: 102,
      variant_id: 6,
      product_name: 'Áo sơ mi Linen',
      sku: 'ASM-DEN-L',
      color_name: 'Đen',
      size_name: 'L',
      quantity: 5,
      unit_cost: 100000,
      line_total: 500000,
    },
  ],
  created_at: '2026-12-26T01:21:32.000000Z',
}

describe('stockReceiptMappers & adminStockReceiptService', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('maps snake_case receipt to camelCase and computes totalQuantity/totalAmount', () => {
    const mapped = mapApiAdminStockReceiptToAdminStockReceipt(mockApiReceipt)

    expect(mapped).toEqual({
      id: 12,
      receiptCode: 'PN-20261226-ABCD1234',
      supplierName: 'Công ty May Mặc Minh Anh',
      note: 'Lô hàng tháng 12',
      creator: {
        id: 1,
        fullName: 'Admin User',
        email: 'admin@example.com',
        role: 'admin',
      },
      itemsCount: 2,
      items: [
        {
          id: 101,
          variantId: 5,
          productName: 'Áo sơ mi Linen',
          sku: 'ASM-TRG-M',
          colorName: 'Trắng',
          sizeName: 'M',
          quantity: 10,
          unitCost: 120000,
          lineTotal: 1200000,
        },
        {
          id: 102,
          variantId: 6,
          productName: 'Áo sơ mi Linen',
          sku: 'ASM-DEN-L',
          colorName: 'Đen',
          sizeName: 'L',
          quantity: 5,
          unitCost: 100000,
          lineTotal: 500000,
        },
      ],
      totalQuantity: 15,
      totalAmount: 1700000,
      createdAt: '2026-12-26T01:21:32.000000Z',
    })
  })

  it('handles missing creator, note, created_at and items_count on detail response', () => {
    const detailReceipt: ApiAdminStockReceipt = {
      ...mockApiReceipt,
      note: null,
      creator: null,
      items_count: undefined,
      created_at: null,
    }

    const mapped = mapApiAdminStockReceiptToAdminStockReceipt(detailReceipt)

    expect(mapped.creator).toBeNull()
    expect(mapped.note).toBeNull()
    expect(mapped.createdAt).toBeNull()
    expect(mapped.itemsCount).toBe(2)
  })

  it('calls GET /admin/stock/receipts with pagination params', async () => {
    vi.mocked(apiClient.get).mockResolvedValueOnce({
      data: {
        data: [mockApiReceipt],
        links: { first: null, last: null, prev: null, next: null },
        meta: {
          current_page: 2,
          from: 16,
          last_page: 3,
          path: '/api/admin/stock/receipts',
          per_page: 15,
          to: 16,
          total: 35,
        },
      },
    })

    const result = await adminStockReceiptService.getStockReceipts({
      page: 2,
      per_page: 15,
    })

    expect(apiClient.get).toHaveBeenCalledWith('/admin/stock/receipts', {
      params: { page: 2, per_page: 15 },
      signal: undefined,
    })
    expect(result.receipts).toHaveLength(1)
    expect(result.receipts[0].receiptCode).toBe('PN-20261226-ABCD1234')
    expect(result.meta.total).toBe(35)
  })

  it('calls POST /admin/stock/receipts with only allowed item keys', async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: { data: mockApiReceipt },
    })

    const dirtyPayload = {
      supplier_name: '  Công ty May Mặc Minh Anh  ',
      note: '   ',
      items: [
        {
          variant_id: 5,
          quantity: 10,
          unit_cost: 120000,
          sku: 'SHOULD-BE-STRIPPED',
        } as unknown as {
          variant_id: number
          quantity: number
          unit_cost: number
        },
      ],
    }

    const created = await adminStockReceiptService.createStockReceipt(dirtyPayload)

    expect(apiClient.post).toHaveBeenCalledWith('/admin/stock/receipts', {
      supplier_name: 'Công ty May Mặc Minh Anh',
      note: null,
      items: [
        {
          variant_id: 5,
          quantity: 10,
          unit_cost: 120000,
        },
      ],
    })
    expect(created.totalQuantity).toBe(15)
    expect(created.totalAmount).toBe(1700000)
  })

  it('calls POST /admin/stock/receipts/csv/preview and maps preview response', async () => {
    vi.mocked(apiClient.post).mockResolvedValueOnce({
      data: {
        data: {
          valid_items: [
            {
              row: 2,
              variant_id: 5,
              product_name: 'Áo sơ mi Linen',
              sku: 'ASM-TRG-M',
              color_name: 'Trắng',
              size_name: 'M',
              stock_quantity: 10,
              quantity: 3,
              unit_cost: 120000,
              line_total: 360000,
            },
          ],
          errors: [],
          summary: {
            total_rows: 1,
            valid_rows: 1,
            error_rows: 0,
            total_quantity: 3,
            total_amount: 360000,
          },
        },
      },
    })

    const file = new File(['sku,quantity,unit_cost\nASM-TRG-M,3,120000'], 'test.csv', {
      type: 'text/csv',
    })
    const res = await adminStockReceiptService.previewStockReceiptCsv(file)

    expect(apiClient.post).toHaveBeenCalledWith(
      '/admin/stock/receipts/csv/preview',
      expect.any(FormData),
      expect.objectContaining({
        headers: { 'Content-Type': 'multipart/form-data' },
      }),
    )
    expect(res.validItems[0].variantId).toBe(5)
    expect(res.summary.totalAmount).toBe(360000)
  })
})
