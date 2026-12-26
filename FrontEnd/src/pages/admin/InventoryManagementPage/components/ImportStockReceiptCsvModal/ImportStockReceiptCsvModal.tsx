import { useCallback, useRef, useState } from 'react'
import axios from 'axios'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
} from 'lucide-react'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import type {
  AdminStockReceipt,
  AdminStockReceiptCsvError,
  AdminStockReceiptCsvPreviewResult,
} from '@/types/adminStockReceipt'
import { Button, Input, Textarea } from '@/components/common'
import { Modal } from '@/components/feedback'
import { formatCurrency, getApiErrorMessage } from '@/utils'
import styles from './ImportStockReceiptCsvModal.module.scss'

const MAX_FILE_SIZE_BYTES = 2 * 1024 * 1024

export interface ImportStockReceiptCsvModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess: (receipt: AdminStockReceipt) => void
}

const generateIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `csv-${Date.now()}-${Math.random().toString(36).slice(2, 12)}`
}

const isNetworkOrTimeoutError = (error: unknown): boolean => {
  if (!axios.isAxiosError(error)) return false
  return (
    error.code === 'ERR_NETWORK' ||
    error.code === 'ECONNABORTED' ||
    error.code === 'ETIMEDOUT' ||
    !error.response
  )
}

const SAMPLE_CSV_CONTENT = [
  'sku,quantity,unit_cost',
  'AO001-M-DEN,20,150000',
  'QUAN002-L-TRANG,10,220000',
].join('\n')

export const ImportStockReceiptCsvModal = ({
  isOpen,
  onClose,
  onSuccess,
}: ImportStockReceiptCsvModalProps) => {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const submittingRef = useRef(false)

  const [supplierName, setSupplierName] = useState('')
  const [note, setNote] = useState('')
  const [selectedFile, setSelectedFile] = useState<File | null>(null)
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() =>
    generateIdempotencyKey(),
  )

  const [previewResult, setPreviewResult] =
    useState<AdminStockReceiptCsvPreviewResult | null>(null)
  const [importErrors, setImportErrors] = useState<AdminStockReceiptCsvError[]>(
    [],
  )

  const [supplierError, setSupplierError] = useState<string | null>(null)
  const [fileError, setFileError] = useState<string | null>(null)
  const [generalError, setGeneralError] = useState<string | null>(null)
  const [isNetworkWarning, setIsNetworkWarning] = useState(false)

  const [isPreviewing, setIsPreviewing] = useState(false)
  const [isImporting, setIsImporting] = useState(false)

  const isBusy = isPreviewing || isImporting

  // Bất kỳ thay đổi nào trên file, nhà cung cấp hoặc ghi chú -> sinh key mới & bắt xem trước lại
  const invalidatePreviewAndRotateKey = useCallback(() => {
    setPreviewResult(null)
    setImportErrors([])
    setGeneralError(null)
    setIsNetworkWarning(false)
    setIdempotencyKey(generateIdempotencyKey())
  }, [])

  const resetModal = useCallback(() => {
    setSupplierName('')
    setNote('')
    setSelectedFile(null)
    setPreviewResult(null)
    setImportErrors([])
    setSupplierError(null)
    setFileError(null)
    setGeneralError(null)
    setIsNetworkWarning(false)
    setIsPreviewing(false)
    setIsImporting(false)
    setIdempotencyKey(generateIdempotencyKey())
    submittingRef.current = false
    if (fileInputRef.current) {
      fileInputRef.current.value = ''
    }
  }, [])

  const handleClose = () => {
    if (isBusy || submittingRef.current) return
    resetModal()
    onClose()
  }

  const handleDownloadSample = () => {
    const bom = '\uFEFF'
    const blob = new Blob([bom + SAMPLE_CSV_CONTENT], {
      type: 'text/csv;charset=utf-8;',
    })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'mau_nhap_kho_ombre.csv'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const handleSupplierChange = (value: string) => {
    setSupplierName(value)
    if (supplierError) setSupplierError(null)
    invalidatePreviewAndRotateKey()
  }

  const handleNoteChange = (value: string) => {
    setNote(value)
    invalidatePreviewAndRotateKey()
  }

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] ?? null
    setFileError(null)
    invalidatePreviewAndRotateKey()

    if (!file) {
      setSelectedFile(null)
      return
    }

    const lowerName = file.name.toLowerCase()
    if (!lowerName.endsWith('.csv') && !lowerName.endsWith('.txt')) {
      setSelectedFile(null)
      setFileError('Chỉ chấp nhận file định dạng .csv (hoặc .txt).')
      return
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setSelectedFile(null)
      setFileError('Dung lượng file CSV tối đa 2MB.')
      return
    }

    setSelectedFile(file)
  }

  const handlePreview = async () => {
    if (isBusy || submittingRef.current) return

    setSupplierError(null)
    setFileError(null)
    setGeneralError(null)
    setIsNetworkWarning(false)
    setImportErrors([])

    if (!selectedFile) {
      setFileError('Vui lòng chọn file CSV trước khi kiểm tra.')
      return
    }

    setIsPreviewing(true)
    try {
      const result = await adminStockReceiptService.previewStockReceiptCsv(
        selectedFile,
      )
      setPreviewResult(result)
      setIdempotencyKey(generateIdempotencyKey())
    } catch (err) {
      setPreviewResult(null)
      setGeneralError(
        getApiErrorMessage(err, 'Không thể kiểm tra file CSV. Vui lòng thử lại.'),
      )
    } finally {
      setIsPreviewing(false)
    }
  }

  const canImport =
    Boolean(selectedFile) &&
    Boolean(previewResult) &&
    previewResult !== null &&
    previewResult.validItems.length > 0 &&
    previewResult.errors.length === 0 &&
    !isBusy

  const handleImport = async () => {
    if (isBusy || submittingRef.current || !selectedFile || !previewResult) {
      return
    }

    setSupplierError(null)
    setGeneralError(null)
    setIsNetworkWarning(false)
    setImportErrors([])

    const trimmedSupplier = supplierName.trim()
    if (!trimmedSupplier) {
      setSupplierError('Vui lòng nhập tên nhà cung cấp.')
      return
    }
    if (trimmedSupplier.length > 150) {
      setSupplierError('Tên nhà cung cấp tối đa 150 ký tự.')
      return
    }

    if (previewResult.errors.length > 0 || previewResult.validItems.length === 0) {
      setGeneralError(
        'File CSV còn lỗi hoặc không có dòng hợp lệ. Vui lòng kiểm tra lại trước khi nhập.',
      )
      return
    }

    submittingRef.current = true
    setIsImporting(true)

    try {
      const created = await adminStockReceiptService.importStockReceiptCsv({
        file: selectedFile,
        supplierName: trimmedSupplier,
        note: note.trim() ? note.trim() : null,
        idempotencyKey,
      })
      resetModal()
      onSuccess(created)
    } catch (err) {
      if (isNetworkOrTimeoutError(err)) {
        setIsNetworkWarning(true)
        setGeneralError(
          'Mất kết nối hoặc quá thời gian phản hồi khi nhập CSV. Không tự động gửi lại — vui lòng kiểm tra danh sách phiếu nhập trước khi thử lại.',
        )
      } else if (axios.isAxiosError(err) && err.response?.status === 422) {
        const rawErrors = err.response.data?.errors
        if (Array.isArray(rawErrors)) {
          setImportErrors(rawErrors as AdminStockReceiptCsvError[])
        }
        setGeneralError(
          getApiErrorMessage(
            err,
            'File CSV có dữ liệu không hợp lệ. Đã từ chối toàn bộ phiếu nhập.',
          ),
        )
      } else {
        setGeneralError(
          getApiErrorMessage(err, 'Không thể nhập phiếu kho từ file CSV.'),
        )
      }
    } finally {
      submittingRef.current = false
      setIsImporting(false)
    }
  }

  const displayedErrors =
    importErrors.length > 0 ? importErrors : previewResult?.errors ?? []

  return (
    <Modal
      isOpen={isOpen}
      onClose={handleClose}
      title="Nhập phiếu kho bằng CSV"
      description="Hỗ trợ file CSV (phân cách bằng dấu phẩy , hoặc dấu chấm phẩy ;) tối đa 2MB và 100 dòng dữ liệu."
      size="lg"
      closeOnOverlayClick={!isBusy}
      closeOnEsc={!isBusy}
      showCloseButton={!isBusy}
      footer={
        <>
          <Button
            type="button"
            variant="secondary"
            onClick={handleClose}
            disabled={isBusy}
          >
            Hủy
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={handlePreview}
            isLoading={isPreviewing}
            disabled={isBusy || !selectedFile}
            leftIcon={<FileSpreadsheet size={16} />}
          >
            Kiểm tra file (Xem trước)
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={handleImport}
            isLoading={isImporting}
            disabled={!canImport}
            leftIcon={<Upload size={16} />}
          >
            {isImporting ? 'Đang nhập kho...' : 'Xác nhận nhập kho'}
          </Button>
        </>
      }
    >
      <div className={styles.container}>
        {generalError && (
          <div
            className={`${styles.alertBox} ${isNetworkWarning ? styles.warningBox : styles.errorBox}`}
            role="alert"
          >
            <AlertCircle size={18} className={styles.alertIcon} />
            <span>{generalError}</span>
          </div>
        )}

        <div className={styles.sampleBar}>
          <div className={styles.sampleInfo}>
            <span className={styles.sampleTitle}>
              Cấu trúc chuẩn: <code>sku,quantity,unit_cost</code>
            </span>
            <span className={styles.sampleHint}>
              Chấp nhận cả dấu phẩy (<code>,</code>) và dấu chấm phẩy (
              <code>;</code>) khi xuất từ Excel.
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            leftIcon={<Download size={14} />}
            onClick={handleDownloadSample}
            disabled={isBusy}
          >
            Tải file CSV mẫu
          </Button>
        </div>

        <div className={styles.fields}>
          <Input
            label="Nhà cung cấp *"
            placeholder="Ví dụ: Công ty May mặc Minh Anh"
            value={supplierName}
            maxLength={150}
            onChange={(e) => handleSupplierChange(e.target.value)}
            errorMessage={supplierError ?? undefined}
            disabled={isBusy}
            fullWidth
          />

          <Textarea
            label="Ghi chú"
            placeholder="Ghi chú lô hàng nhập từ CSV (không bắt buộc)"
            rows={2}
            value={note}
            onChange={(e) => handleNoteChange(e.target.value)}
            disabled={isBusy}
            fullWidth
          />

          <div className={styles.fileField}>
            <label htmlFor="stock-receipt-csv-input" className={styles.fileLabel}>
              File CSV *
            </label>
            <input
              ref={fileInputRef}
              id="stock-receipt-csv-input"
              type="file"
              accept=".csv,.txt,text/csv,text/plain"
              onChange={handleFileChange}
              disabled={isBusy}
              className={styles.fileInput}
            />
            {selectedFile && (
              <span className={styles.fileMeta}>
                Đã chọn: <strong>{selectedFile.name}</strong> (
                {(selectedFile.size / 1024).toFixed(1)} KB)
              </span>
            )}
            {fileError && (
              <span className={styles.fieldError} role="alert">
                {fileError}
              </span>
            )}
          </div>
        </div>

        {displayedErrors.length > 0 && (
          <div className={styles.sectionBlock}>
            <h4 className={styles.errorHeading}>
              Phát hiện {displayedErrors.length} lỗi — toàn bộ file sẽ bị từ chối
              cho đến khi sửa hết
            </h4>
            <div className={styles.tableWrapper}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th className={styles.rowCol}>Dòng</th>
                    <th>SKU</th>
                    <th>Trường</th>
                    <th>Nội dung lỗi</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedErrors.map((err, idx) => (
                    <tr key={`${err.row}-${err.field}-${idx}`}>
                      <td className={styles.rowCol}>Dòng {err.row}</td>
                      <td className={styles.mono}>{err.sku || '—'}</td>
                      <td className={styles.mono}>{err.field}</td>
                      <td className={styles.errMsgCell}>{err.message}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {previewResult && (
          <div className={styles.sectionBlock} data-testid="csv-preview-result">
            <div className={styles.summaryBar}>
              <div className={styles.summaryStatus}>
                {previewResult.errors.length === 0 &&
                previewResult.validItems.length > 0 ? (
                  <>
                    <CheckCircle2 size={16} className={styles.okIcon} />
                    <span>File hợp lệ, sẵn sàng nhập kho.</span>
                  </>
                ) : (
                  <>
                    <AlertCircle size={16} className={styles.badIcon} />
                    <span>File chưa hợp lệ, vui lòng sửa lỗi rồi kiểm tra lại.</span>
                  </>
                )}
              </div>
              <div className={styles.summaryMetrics}>
                <span>
                  Hợp lệ: <strong>{previewResult.summary.validRows}</strong>/
                  {previewResult.summary.totalRows}
                </span>
                <span>
                  Tổng SL:{' '}
                  <strong>
                    {previewResult.summary.totalQuantity.toLocaleString('vi-VN')}
                  </strong>
                </span>
                <span>
                  Tổng tiền:{' '}
                  <strong>
                    {formatCurrency(previewResult.summary.totalAmount)}
                  </strong>
                </span>
              </div>
            </div>

            {previewResult.validItems.length > 0 && (
              <div className={styles.tableWrapper}>
                <table className={styles.table}>
                  <thead>
                    <tr>
                      <th className={styles.rowCol}>Dòng</th>
                      <th>Sản phẩm</th>
                      <th>SKU</th>
                      <th>Màu / Size</th>
                      <th className={styles.numCol}>Tồn hiện tại</th>
                      <th className={styles.numCol}>SL nhập</th>
                      <th className={styles.numCol}>Giá nhập</th>
                      <th className={styles.numCol}>Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody>
                    {previewResult.validItems.map((item) => (
                      <tr key={item.variantId}>
                        <td className={styles.rowCol}>{item.row}</td>
                        <td>{item.productName}</td>
                        <td className={styles.mono}>{item.sku}</td>
                        <td>
                          {item.colorName} / {item.sizeName}
                        </td>
                        <td className={styles.numCol}>{item.stockQuantity}</td>
                        <td className={styles.numCol}>
                          {item.quantity.toLocaleString('vi-VN')}
                        </td>
                        <td className={styles.numCol}>
                          {formatCurrency(item.unitCost)}
                        </td>
                        <td className={styles.numColStrong}>
                          {formatCurrency(item.lineTotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  )
}

export default ImportStockReceiptCsvModal
