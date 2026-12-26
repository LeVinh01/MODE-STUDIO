import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { AxiosError, type AxiosResponse } from 'axios'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminProductService } from '@/services/api/adminProductService'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import type {
  AdminProductDetail,
  AdminProductListItem,
  AdminVariantItem,
} from '@/types/adminProduct'
import { CreateStockReceiptModal } from './CreateStockReceiptModal'

vi.mock('@/services/api/adminProductService', () => ({
  adminProductService: {
    getAdminProducts: vi.fn(),
    getAdminProductDetail: vi.fn(),
  },
}))

vi.mock('@/services/api/adminStockReceiptService', () => ({
  adminStockReceiptService: {
    createStockReceipt: vi.fn(),
  },
}))

const makeVariant = (
  id: number,
  productId: number,
  sku: string,
  colorName: string,
  sizeName: string,
  stockQuantity = 5,
  deletedAt: string | null = null,
): AdminVariantItem => ({
  id,
  productId,
  colorId: id,
  sizeId: id,
  sku,
  stockQuantity,
  isActive: true,
  note: null,
  deletedAt,
  createdAt: '',
  updatedAt: '',
  color: { id, name: colorName, hexCode: '#000000' },
  size: { id, name: sizeName },
})

const mockProduct1: AdminProductListItem = {
  id: 1,
  name: 'Áo sơ mi Linen',
  slug: 'ao-so-mi-linen',
  gender: 'unisex',
  basePrice: 350000,
  compareAtPrice: null,
  status: 'active',
  isFeatured: false,
  variantsCount: 3,
  totalStock: 12,
  publishedAt: null,
  createdAt: '',
  updatedAt: '',
  category: null,
  brand: null,
  mainImage: null,
}

const mockProduct2: AdminProductListItem = {
  id: 2,
  name: 'Quần Tây Ống Suông',
  slug: 'quan-tay-ong-suong',
  gender: 'men',
  basePrice: 550000,
  compareAtPrice: null,
  status: 'active',
  isFeatured: false,
  variantsCount: 1,
  totalStock: 8,
  publishedAt: null,
  createdAt: '',
  updatedAt: '',
  category: null,
  brand: null,
  mainImage: null,
}

const mockDetail1: AdminProductDetail = {
  ...mockProduct1,
  description: null,
  material: null,
  images: [],
  variants: [
    makeVariant(10, 1, 'ASM-TRG-M', 'Trắng', 'M', 5),
    makeVariant(11, 1, 'ASM-DEN-L', 'Đen', 'L', 7),
    makeVariant(12, 1, 'ASM-XAM-S', 'Xám', 'S', 0, '2026-12-01T00:00:00Z'),
  ],
}

const mockDetail2: AdminProductDetail = {
  ...mockProduct2,
  description: null,
  material: null,
  images: [],
  variants: [makeVariant(20, 2, 'QT-DEN-30', 'Đen', '30', 8)],
}

const setupDefaultProducts = () => {
  vi.mocked(adminProductService.getAdminProducts).mockResolvedValue({
    products: [mockProduct1, mockProduct2],
    meta: {
      current_page: 1,
      from: 1,
      last_page: 1,
      path: '/api/admin/products',
      per_page: 20,
      to: 2,
      total: 2,
    },
  })
  vi.mocked(adminProductService.getAdminProductDetail).mockImplementation(
    async (id) => {
      if (Number(id) === 1) return mockDetail1
      if (Number(id) === 2) return mockDetail2
      throw new Error('Not found')
    },
  )
}

const selectProductFromList = async (productName: string) => {
  const btn = await screen.findByRole('button', {
    name: new RegExp(productName, 'i'),
  })
  fireEvent.click(btn)
}

describe('CreateStockReceiptModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setupDefaultProducts()
  })

  it('shows variant table after clicking product, skips soft-deleted variants, and submits only variants with quantity', async () => {
    vi.mocked(adminStockReceiptService.createStockReceipt).mockResolvedValueOnce({
      id: 99,
      receiptCode: 'PN-20261226-NEW00001',
      supplierName: 'NCC Test',
      note: null,
      creator: null,
      itemsCount: 1,
      items: [],
      totalQuantity: 4,
      totalAmount: 480000,
      createdAt: null,
    })

    const onSuccess = vi.fn()
    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={onSuccess}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')

    await waitFor(() => {
      expect(screen.getByText('ASM-TRG-M')).toBeInTheDocument()
      expect(screen.getByText('ASM-DEN-L')).toBeInTheDocument()
    })
    // Biến thể đã xóa mềm không được hiển thị
    expect(screen.queryByText('ASM-XAM-S')).not.toBeInTheDocument()

    // Mặc định ô số lượng trống
    expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toHaveValue(null)
    expect(screen.getByLabelText('Số lượng ASM-DEN-L')).toHaveValue(null)

    fireEvent.change(screen.getByLabelText('Nhà cung cấp *'), {
      target: { value: 'NCC Test' },
    })

    // Chỉ nhập số lượng cho ASM-TRG-M
    fireEvent.change(screen.getByLabelText('Số lượng ASM-TRG-M'), {
      target: { value: '4' },
    })
    fireEvent.change(screen.getByLabelText('Giá nhập ASM-TRG-M'), {
      target: { value: '120000' },
    })

    const summary = screen.getByTestId('receipt-summary')
    expect(within(summary).getByText('1/100')).toBeInTheDocument()
    expect(within(summary).getByText('4')).toBeInTheDocument()
    expect(within(summary).getByText(/480\.000/)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Xem lại & xác nhận/i }))
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tạo phiếu/i }))

    await waitFor(() => {
      expect(adminStockReceiptService.createStockReceipt).toHaveBeenCalledWith({
        supplier_name: 'NCC Test',
        note: null,
        items: [
          {
            variant_id: 10,
            quantity: 4,
            unit_cost: 120000,
          },
        ],
      })
      expect(onSuccess).toHaveBeenCalledTimes(1)
    })
  })

  it('applies common unit cost to empty and previously common-filled cells without overwriting manual edits', async () => {
    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Giá nhập ASM-TRG-M')).toBeInTheDocument()
    })

    const commonInput = screen.getByLabelText(
      /Giá nhập chung \(VNĐ\) — Áo sơ mi Linen/i,
    )
    const applyBtn = screen.getByRole('button', { name: 'Áp dụng' })
    const cost1 = screen.getByLabelText('Giá nhập ASM-TRG-M')
    const cost2 = screen.getByLabelText('Giá nhập ASM-DEN-L')

    // Lần 1: điền giá chung 100000 -> cả 2 ô trống đều nhận 100000
    fireEvent.change(commonInput, { target: { value: '100000' } })
    fireEvent.click(applyBtn)

    expect(cost1).toHaveValue(100000)
    expect(cost2).toHaveValue(100000)

    // Sửa tay riêng ô 1 thành 150000
    fireEvent.change(cost1, { target: { value: '150000' } })
    expect(cost1).toHaveValue(150000)

    // Sửa giá chung lần 2 -> không tự đổi ô nào trước khi bấm Áp dụng
    fireEvent.change(commonInput, { target: { value: '125000' } })
    expect(cost1).toHaveValue(150000)
    expect(cost2).toHaveValue(100000)

    // Bấm Áp dụng lần 2: ô 1 (sửa tay) GIỮ 150000, ô 2 (từ giá chung trước) cập nhật thành 125000
    fireEvent.click(applyBtn)
    expect(cost1).toHaveValue(150000)
    expect(cost2).toHaveValue(125000)
  })

  it('shows empty unit_cost error, invalid quantity error, and incomplete summary state', async () => {
    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Nhà cung cấp *'), {
      target: { value: 'NCC Test' },
    })

    fireEvent.change(screen.getByLabelText('Số lượng ASM-TRG-M'), {
      target: { value: '0' },
    })
    fireEvent.change(screen.getByLabelText('Số lượng ASM-DEN-L'), {
      target: { value: '2' },
    })

    // Tổng hợp chân form phải hiển thị trạng thái chưa hoàn tất
    expect(screen.getByText(/Chưa hoàn tất: còn 2 dòng/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /Xem lại & xác nhận/i }))

    await waitFor(() => {
      expect(
        screen.getByText('Số lượng nhập tối thiểu là 1.'),
      ).toBeInTheDocument()
      expect(
        screen.getAllByText('Vui lòng nhập giá nhập (không được để trống).'),
      ).toHaveLength(2)
    })
    expect(adminStockReceiptService.createStockReceipt).not.toHaveBeenCalled()
  })

  it('blocks confirming when selected variants exceed 100 lines', async () => {
    const manyVariants = Array.from({ length: 101 }, (_, idx) =>
      makeVariant(1000 + idx, 1, `SKU-${idx + 1}`, 'Đen', `S${idx + 1}`, 10),
    )

    vi.mocked(adminProductService.getAdminProductDetail).mockResolvedValueOnce({
      ...mockDetail1,
      variants: manyVariants,
    })

    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng SKU-101')).toBeInTheDocument()
    })

    fireEvent.change(
      screen.getByLabelText(/Giá nhập chung \(VNĐ\) — Áo sơ mi Linen/i),
      { target: { value: '10000' } },
    )
    fireEvent.click(screen.getByRole('button', { name: 'Áp dụng' }))

    for (let i = 1; i <= 101; i++) {
      fireEvent.change(screen.getByLabelText(`Số lượng SKU-${i}`), {
        target: { value: '1' },
      })
    }

    const summary = screen.getByTestId('receipt-summary')
    expect(within(summary).getByText('101/100')).toBeInTheDocument()
    expect(
      screen.getByText(/Một phiếu nhập tối đa 100 dòng biến thể/i),
    ).toBeInTheDocument()
    expect(
      screen.getByRole('button', { name: /Xem lại & xác nhận/i }),
    ).toBeDisabled()
  }, 15000)

  it('shows empty variants message when product has no available variants', async () => {
    vi.mocked(adminProductService.getAdminProductDetail).mockResolvedValueOnce({
      ...mockDetail1,
      variants: [makeVariant(12, 1, 'ASM-DEL', 'Xám', 'S', 0, '2026-12-01')],
    })

    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')

    await waitFor(() => {
      expect(
        screen.getByText(
          'Sản phẩm này hiện không có biến thể khả dụng để nhập kho.',
        ),
      ).toBeInTheDocument()
    })
  })

  it('retries only failed product group without losing data entered in other groups, and allows removing a group', async () => {
    vi.mocked(adminProductService.getAdminProductDetail)
      .mockResolvedValueOnce(mockDetail1)
      .mockRejectedValueOnce(new Error('Lỗi tải sản phẩm 2'))
      .mockResolvedValueOnce(mockDetail2)

    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    // Thêm SP 1 và nhập dữ liệu
    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toBeInTheDocument()
    })
    fireEvent.change(screen.getByLabelText('Số lượng ASM-TRG-M'), {
      target: { value: '3' },
    })
    fireEvent.change(screen.getByLabelText('Giá nhập ASM-TRG-M'), {
      target: { value: '110000' },
    })

    // Thêm SP 2 -> lỗi tải
    await selectProductFromList('Quần Tây Ống Suông')
    await waitFor(() => {
      expect(screen.getByText('Lỗi tải sản phẩm 2')).toBeInTheDocument()
    })

    // Bấm Thử lại chỉ tải lại SP 2
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }))
    await waitFor(() => {
      expect(screen.getByText('QT-DEN-30')).toBeInTheDocument()
    })

    // Dữ liệu SP 1 vẫn nguyên vẹn
    expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toHaveValue(3)
    expect(screen.getByLabelText('Giá nhập ASM-TRG-M')).toHaveValue(110000)

    // Xóa nhóm SP 2
    fireEvent.click(
      screen.getByRole('button', { name: 'Xóa nhóm Quần Tây Ống Suông' }),
    )
    expect(screen.queryByText('QT-DEN-30')).not.toBeInTheDocument()
    expect(screen.getByText('ASM-TRG-M')).toBeInTheDocument()
  })

  it('maps 422 errors to exact variant and shows network error warning without auto-retry', async () => {
    const err422 = new AxiosError('Unprocessable Entity')
    err422.response = {
      status: 422,
      statusText: 'Unprocessable Entity',
      headers: {},
      config: {} as AxiosResponse['config'],
      data: {
        message: 'The given data was invalid.',
        errors: {
          'items.0.variant_id': ['Biến thể không tồn tại hoặc đã bị xóa.'],
        },
      },
    }

    vi.mocked(adminStockReceiptService.createStockReceipt).mockRejectedValueOnce(
      err422,
    )

    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Nhà cung cấp *'), {
      target: { value: 'NCC Test' },
    })
    fireEvent.change(screen.getByLabelText('Số lượng ASM-TRG-M'), {
      target: { value: '4' },
    })
    fireEvent.change(screen.getByLabelText('Giá nhập ASM-TRG-M'), {
      target: { value: '100000' },
    })

    fireEvent.click(screen.getByRole('button', { name: /Xem lại & xác nhận/i }))
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tạo phiếu/i }))

    await waitFor(() => {
      expect(
        screen.getByText(
          /Áo sơ mi Linen \(ASM-TRG-M - Trắng \/ M\): Biến thể không tồn tại hoặc đã bị xóa\./,
        ),
      ).toBeInTheDocument()
    })

    // Lỗi mạng: không tự gửi lại
    const networkErr = new AxiosError('Network Error', 'ERR_NETWORK')
    vi.mocked(adminStockReceiptService.createStockReceipt).mockRejectedValueOnce(
      networkErr,
    )

    fireEvent.click(screen.getByRole('button', { name: /Xem lại & xác nhận/i }))
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tạo phiếu/i }))

    await waitFor(() => {
      expect(
        screen.getByText(/kiểm tra lại danh sách phiếu nhập trước khi thử lại/i),
      ).toBeInTheDocument()
    })
    expect(adminStockReceiptService.createStockReceipt).toHaveBeenCalledTimes(2)
  })

  it('hides variant row from form, excludes it from totals/payload, and restores with values preserved', async () => {
    vi.mocked(adminStockReceiptService.createStockReceipt).mockResolvedValueOnce({
      id: 100,
      receiptCode: 'PN-20261226-HIDE0001',
      supplierName: 'NCC Test',
      note: null,
      creator: null,
      itemsCount: 1,
      items: [],
      totalQuantity: 3,
      totalAmount: 300000,
      createdAt: null,
    })

    render(
      <CreateStockReceiptModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    await selectProductFromList('Áo sơ mi Linen')
    await waitFor(() => {
      expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toBeInTheDocument()
    })

    fireEvent.change(screen.getByLabelText('Nhà cung cấp *'), {
      target: { value: 'NCC Test' },
    })

    // Nhập cả 2 biến thể
    fireEvent.change(screen.getByLabelText('Số lượng ASM-TRG-M'), {
      target: { value: '2' },
    })
    fireEvent.change(screen.getByLabelText('Giá nhập ASM-TRG-M'), {
      target: { value: '150000' },
    })
    fireEvent.change(screen.getByLabelText('Số lượng ASM-DEN-L'), {
      target: { value: '3' },
    })
    fireEvent.change(screen.getByLabelText('Giá nhập ASM-DEN-L'), {
      target: { value: '100000' },
    })

    const summary = screen.getByTestId('receipt-summary')
    expect(within(summary).getByText('2/100')).toBeInTheDocument()
    expect(within(summary).getByText('5')).toBeInTheDocument()

    // Ẩn ASM-TRG-M
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Ẩn biến thể ASM-TRG-M khỏi phiếu này',
      }),
    )

    expect(screen.queryByText('ASM-TRG-M')).not.toBeInTheDocument()
    expect(within(summary).getByText('1/100')).toBeInTheDocument()
    expect(within(summary).getByText('3')).toBeInTheDocument()
    expect(within(summary).getByText(/300\.000/)).toBeInTheDocument()

    // Hiện link khôi phục
    const restoreBtn = screen.getByRole('button', {
      name: 'Hiện lại các dòng đã ẩn (1)',
    })
    expect(restoreBtn).toBeInTheDocument()

    // Hiện lại và kiểm tra giữ nguyên số lượng/giá đã nhập
    fireEvent.click(restoreBtn)
    expect(screen.getByLabelText('Số lượng ASM-TRG-M')).toHaveValue(2)
    expect(screen.getByLabelText('Giá nhập ASM-TRG-M')).toHaveValue(150000)
    expect(within(summary).getByText('2/100')).toBeInTheDocument()

    // Ẩn lại ASM-TRG-M và submit -> payload chỉ chứa ASM-DEN-L
    fireEvent.click(
      screen.getByRole('button', {
        name: 'Ẩn biến thể ASM-TRG-M khỏi phiếu này',
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: /Xem lại & xác nhận/i }))
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận tạo phiếu/i }))

    await waitFor(() => {
      expect(adminStockReceiptService.createStockReceipt).toHaveBeenCalledWith({
        supplier_name: 'NCC Test',
        note: null,
        items: [
          {
            variant_id: 11,
            quantity: 3,
            unit_cost: 100000,
          },
        ],
      })
    })
  })
})
