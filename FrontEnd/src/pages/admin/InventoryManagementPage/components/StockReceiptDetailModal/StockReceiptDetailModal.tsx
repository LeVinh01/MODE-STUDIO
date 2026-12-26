import { useEffect, useState } from 'react'
import axios from 'axios'
import { AlertCircle, FileText } from 'lucide-react'
import { adminStockReceiptService } from '@/services/api/adminStockReceiptService'
import type { AdminStockReceipt } from '@/types/adminStockReceipt'
import { Button } from '@/components/common'
import { EmptyState, Modal, Spinner } from '@/components/feedback'
import { formatCurrency, formatDateTime, getApiErrorMessage } from '@/utils'
import styles from './StockReceiptDetailModal.module.scss'

export interface StockReceiptDetailModalProps {
  isOpen: boolean
  onClose: () => void
  receiptId: number | null
  initialReceipt?: AdminStockReceipt | null
}

export const StockReceiptDetailModal = ({
  isOpen,
  onClose,
  receiptId,
  initialReceipt = null,
}: StockReceiptDetailModalProps) => {
  const [fetchedReceipt, setFetchedReceipt] =
    useState<AdminStockReceipt | null>(null)
  const [loadedReceiptId, setLoadedReceiptId] = useState<number | null>(null)
  const [errorState, setErrorState] = useState<{
    receiptId: number
    message: string
  } | null>(null)

  useEffect(() => {
    if (!isOpen || !receiptId) return

    const controller = new AbortController()
    let active = true

    adminStockReceiptService
      .getStockReceiptDetail(receiptId, controller.signal)
      .then((data) => {
        if (!active) return
        setFetchedReceipt(data)
        setLoadedReceiptId(receiptId)
        setErrorState(null)
      })
      .catch((err) => {
        if (!active || axios.isCancel(err)) return
        setErrorState({
          receiptId,
          message: getApiErrorMessage(
            err,
            'Không thể tải chi tiết phiếu nhập kho.',
          ),
        })
        setLoadedReceiptId(receiptId)
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [isOpen, receiptId])

  if (!isOpen) return null

  const displayReceipt =
    fetchedReceipt && fetchedReceipt.id === receiptId
      ? fetchedReceipt
      : initialReceipt && initialReceipt.id === receiptId
        ? initialReceipt
        : null
  const isLoading = Boolean(receiptId && loadedReceiptId !== receiptId)
  const errorMessage =
    errorState && errorState.receiptId === receiptId ? errorState.message : null

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        displayReceipt
          ? `Chi tiết phiếu nhập ${displayReceipt.receiptCode}`
          : 'Chi tiết phiếu nhập kho'
      }
      description="Dữ liệu snapshot tại thời điểm nhập kho (chỉ đọc)."
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Đóng
        </Button>
      }
    >
      <div className={styles.container}>
        {isLoading && !displayReceipt ? (
          <div className={styles.stateBox}>
            <Spinner size="md" />
            <span>Đang tải chi tiết phiếu nhập...</span>
          </div>
        ) : errorMessage && !displayReceipt ? (
          <div className={styles.errorAlert} role="alert">
            <AlertCircle size={18} />
            <span>{errorMessage}</span>
          </div>
        ) : !displayReceipt ? (
          <EmptyState
            icon={<FileText size={36} />}
            title="Không tìm thấy phiếu nhập"
            description="Phiếu nhập không tồn tại hoặc không thể hiển thị."
          />
        ) : (
          <>
            {errorMessage && (
              <div className={styles.errorAlert} role="alert">
                <AlertCircle size={18} />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className={styles.metaGrid}>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Mã phiếu</span>
                <span className={styles.codeBadge}>
                  {displayReceipt.receiptCode}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Nhà cung cấp</span>
                <span className={styles.metaValue}>
                  {displayReceipt.supplierName}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Ngày tạo</span>
                <span className={styles.metaValue}>
                  {displayReceipt.createdAt
                    ? formatDateTime(displayReceipt.createdAt)
                    : '—'}
                </span>
              </div>
              <div className={styles.metaItem}>
                <span className={styles.metaLabel}>Người tạo</span>
                <span className={styles.metaValue}>
                  {displayReceipt.creator?.fullName ||
                    displayReceipt.creator?.email ||
                    'Hệ thống'}
                </span>
              </div>
            </div>

            {displayReceipt.note && (
              <div className={styles.noteBox}>
                <span className={styles.metaLabel}>Ghi chú</span>
                <p className={styles.noteText}>{displayReceipt.note}</p>
              </div>
            )}

            <div className={styles.tableWrapper}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Sản phẩm</th>
                    <th>SKU</th>
                    <th>Màu</th>
                    <th>Size</th>
                    <th className={styles.numCol}>Số lượng</th>
                    <th className={styles.numCol}>Giá nhập</th>
                    <th className={styles.numCol}>Thành tiền</th>
                  </tr>
                </thead>
                <tbody>
                  {displayReceipt.items.map((item, idx) => (
                    <tr key={item.id}>
                      <td className={styles.indexCell}>{idx + 1}</td>
                      <td className={styles.productName}>{item.productName}</td>
                      <td>
                        <span className={styles.skuText}>{item.sku}</span>
                      </td>
                      <td>{item.colorName}</td>
                      <td>{item.sizeName}</td>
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

            <div className={styles.summaryFooter}>
              <div className={styles.summaryItem}>
                <span>Số dòng sản phẩm:</span>
                <strong>{displayReceipt.items.length}</strong>
              </div>
              <div className={styles.summaryItem}>
                <span>Tổng số lượng:</span>
                <strong>
                  {displayReceipt.totalQuantity.toLocaleString('vi-VN')}
                </strong>
              </div>
              <div className={styles.summaryItem}>
                <span>Tổng giá trị phiếu:</span>
                <strong className={styles.totalAmount}>
                  {formatCurrency(displayReceipt.totalAmount)}
                </strong>
              </div>
            </div>
          </>
        )}
      </div>
    </Modal>
  )
}

export default StockReceiptDetailModal
