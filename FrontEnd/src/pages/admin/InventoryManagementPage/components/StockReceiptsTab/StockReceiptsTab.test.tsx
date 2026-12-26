import { render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import { StockReceiptsTab } from './StockReceiptsTab'

vi.mock('@/services/api/adminStockReceiptService', () => ({
  adminStockReceiptService: {
    getStockReceipts: vi.fn(),
    getStockReceiptDetail: vi.fn(),
  },
}))

vi.mock('@/hooks', () => ({
  useMediaQuery: () => true,
}))

const baseMeta = {
  current_page: 1,
  from: 1,
  last_page: 1,
  path: '/api/admin/stock/receipts',
  per_page: 15,
  to: 1,
  total: 1,
}

const sampleReceipt = {
  id: 1,
  receiptCode: 'PN-20261226-XYZ99999',
  supplierName: 'Nhà cung cấp A',
  note: null,
  creator: {
    id: 2,
    fullName: 'Nguyễn Quản Trị',
    email: 'admin@example.com',
    role: 'admin',
  },
  itemsCount: 1,
  items: [
    {
      id: 10,
      variantId: 3,
      productName: 'Áo thun Basic',
      sku: 'AT-BLK-M',
      colorName: 'Đen',
      sizeName: 'M',
      quantity: 8,
      unitCost: 150000,
      lineTotal: 1200000,
    },
  ],
  totalQuantity: 8,
  totalAmount: 1200000,
  createdAt: '2026-12-26T02:00:00.000000Z',
}

describe('StockReceiptsTab', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('hides create button for operator and still displays receipts list', async () => {
    vi.mocked(adminStockReceiptService.getStockReceipts).mockResolvedValueOnce({
      receipts: [sampleReceipt],
      meta: baseMeta,
    })

    render(
      <StockReceiptsTab
        isAdmin={false}
        page={1}
        onPageChange={vi.fn()}
        onOpenCreate={vi.fn()}
        refreshSignal={0}
      />,
    )

    await waitFor(() => {
      expect(screen.getByText('PN-20261226-XYZ99999')).toBeInTheDocument()
    })

    expect(screen.getByText('Nhà cung cấp A')).toBeInTheDocument()
    expect(screen.getByText('Nguyễn Quản Trị')).toBeInTheDocument()
    expect(
      screen.queryByRole('button', { name: /Tạo phiếu nhập/i }),
    ).not.toBeInTheDocument()
  })

  it('shows create button for admin and renders empty state when list is empty', async () => {
    vi.mocked(adminStockReceiptService.getStockReceipts).mockResolvedValueOnce({
      receipts: [],
      meta: { ...baseMeta, from: null, to: null, total: 0 },
    })

    render(
      <StockReceiptsTab
        isAdmin={true}
        page={1}
        onPageChange={vi.fn()}
        onOpenCreate={vi.fn()}
        refreshSignal={0}
      />,
    )

    await waitFor(() => {
      expect(
        screen.getByText('Chưa có phiếu nhập kho nào'),
      ).toBeInTheDocument()
    })

    expect(
      screen.getAllByRole('button', { name: /Tạo phiếu nhập/i }).length,
    ).toBeGreaterThan(0)
  })
})
