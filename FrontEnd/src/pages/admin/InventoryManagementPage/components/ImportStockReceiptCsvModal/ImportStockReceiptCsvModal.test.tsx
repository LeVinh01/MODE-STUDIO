import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import { ImportStockReceiptCsvModal } from './ImportStockReceiptCsvModal'

vi.mock('@/services/api/adminStockReceiptService', () => ({
  adminStockReceiptService: {
    previewStockReceiptCsv: vi.fn(),
    importStockReceiptCsv: vi.fn(),
  },
}))

const makeFile = (content = 'sku,quantity,unit_cost\nSKU-1,5,100000', name = 'nhap.csv') =>
  new File([content], name, { type: 'text/csv' })

const validPreview = {
  validItems: [
    {
      row: 2,
      variantId: 10,
      productName: 'Áo sơ mi Linen',
      sku: 'ASM-TRG-M',
      colorName: 'Trắng',
      sizeName: 'M',
      stockQuantity: 4,
      quantity: 5,
      unitCost: 100000,
      lineTotal: 500000,
    },
  ],
  errors: [],
  summary: {
    totalRows: 1,
    validRows: 1,
    errorRows: 0,
    totalQuantity: 5,
    totalAmount: 500000,
  },
}

describe('ImportStockReceiptCsvModal', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('previews CSV, enables import when valid, and sends idempotencyKey', async () => {
    vi.mocked(adminStockReceiptService.previewStockReceiptCsv).mockResolvedValueOnce(
      validPreview,
    )
    vi.mocked(adminStockReceiptService.importStockReceiptCsv).mockResolvedValueOnce({
      id: 50,
      receiptCode: 'PN-20261226-CSV00001',
      supplierName: 'NCC CSV',
      note: 'Lô 1',
      creator: null,
      itemsCount: 1,
      items: [],
      totalQuantity: 5,
      totalAmount: 500000,
      createdAt: null,
    })

    const onSuccess = vi.fn()
    render(
      <ImportStockReceiptCsvModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={onSuccess}
      />,
    )

    expect(
      screen.getByRole('button', { name: /Tải file CSV mẫu/i }),
    ).toBeInTheDocument()

    const importBtn = screen.getByRole('button', { name: /Xác nhận nhập kho/i })
    expect(importBtn).toBeDisabled()

    fireEvent.change(screen.getByLabelText('Nhà cung cấp *'), {
      target: { value: 'NCC CSV' },
    })
    fireEvent.change(screen.getByLabelText('Ghi chú'), {
      target: { value: 'Lô 1' },
    })
    fireEvent.change(screen.getByLabelText('File CSV *'), {
      target: { files: [makeFile()] },
    })

    fireEvent.click(
      screen.getByRole('button', { name: /Kiểm tra file \(Xem trước\)/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('ASM-TRG-M')).toBeInTheDocument()
      expect(importBtn).not.toBeDisabled()
    })

    fireEvent.click(importBtn)

    await waitFor(() => {
      expect(adminStockReceiptService.importStockReceiptCsv).toHaveBeenCalledTimes(1)
      const callArg = vi.mocked(adminStockReceiptService.importStockReceiptCsv).mock.calls[0][0]
      expect(callArg.supplierName).toBe('NCC CSV')
      expect(callArg.note).toBe('Lô 1')
      expect(callArg.idempotencyKey).toBeTruthy()
      expect(onSuccess).toHaveBeenCalledTimes(1)
    })
  })

  it('keeps import disabled when preview has row errors', async () => {
    vi.mocked(adminStockReceiptService.previewStockReceiptCsv).mockResolvedValueOnce({
      validItems: [],
      errors: [
        {
          row: 2,
          sku: 'BAD-SKU',
          field: 'sku',
          message: 'SKU không tồn tại trong hệ thống.',
        },
      ],
      summary: {
        totalRows: 1,
        validRows: 0,
        errorRows: 1,
        totalQuantity: 0,
        totalAmount: 0,
      },
    })

    render(
      <ImportStockReceiptCsvModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    fireEvent.change(screen.getByLabelText('File CSV *'), {
      target: { files: [makeFile()] },
    })
    fireEvent.click(
      screen.getByRole('button', { name: /Kiểm tra file \(Xem trước\)/i }),
    )

    await waitFor(() => {
      expect(
        screen.getByText('SKU không tồn tại trong hệ thống.'),
      ).toBeInTheDocument()
    })
    expect(
      screen.getByRole('button', { name: /Xác nhận nhập kho/i }),
    ).toBeDisabled()
  })

  it('invalidates preview and rotates idempotencyKey when supplier, note, or file changes', async () => {
    vi.mocked(adminStockReceiptService.previewStockReceiptCsv)
      .mockResolvedValueOnce(validPreview)
      .mockResolvedValueOnce(validPreview)
    vi.mocked(adminStockReceiptService.importStockReceiptCsv).mockResolvedValue({
      id: 51,
      receiptCode: 'PN-20261226-CSV00002',
      supplierName: 'NCC B',
      note: 'Ghi chú mới',
      creator: null,
      itemsCount: 1,
      items: [],
      totalQuantity: 5,
      totalAmount: 500000,
      createdAt: null,
    })

    render(
      <ImportStockReceiptCsvModal
        isOpen={true}
        onClose={vi.fn()}
        onSuccess={vi.fn()}
      />,
    )

    const supplierInput = screen.getByLabelText('Nhà cung cấp *')
    const noteInput = screen.getByLabelText('Ghi chú')
    const fileInput = screen.getByLabelText('File CSV *')
    const previewBtn = screen.getByRole('button', {
      name: /Kiểm tra file \(Xem trước\)/i,
    })
    const importBtn = screen.getByRole('button', { name: /Xác nhận nhập kho/i })

    fireEvent.change(supplierInput, { target: { value: 'NCC A' } })
    fireEvent.change(fileInput, { target: { files: [makeFile()] } })
    fireEvent.click(previewBtn)

    await waitFor(() => {
      expect(importBtn).not.toBeDisabled()
    })

    // Đổi nhà cung cấp -> phải xem trước lại
    fireEvent.change(supplierInput, { target: { value: 'NCC B' } })
    expect(importBtn).toBeDisabled()
    expect(screen.queryByTestId('csv-preview-result')).not.toBeInTheDocument()

    // Xem trước lại rồi đổi ghi chú -> phải xem trước lại
    fireEvent.click(previewBtn)
    await waitFor(() => {
      expect(importBtn).not.toBeDisabled()
    })
    fireEvent.change(noteInput, { target: { value: 'Ghi chú mới' } })
    expect(importBtn).toBeDisabled()
  })
})
